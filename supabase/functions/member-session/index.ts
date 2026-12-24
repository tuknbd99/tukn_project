// Supabase Edge Function: member-session
// Issues and verifies short-lived signed member sessions.
// Member financial reads/writes are performed server-side using the service role.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const allowedOrigins = new Set([
  "https://tuknarif.com.bd",
  "https://www.tuknarif.com.bd",
]);

function corsHeaders(origin: string | null) {
  const allowedOrigin = origin && allowedOrigins.has(origin)
    ? origin
    : "https://www.tuknarif.com.bd";
  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-member-session",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function base64UrlDecode(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function encodeJson(value: unknown): string {
  return base64UrlEncode(new TextEncoder().encode(JSON.stringify(value)));
}

async function getSigningKey(secret: string, usage: KeyUsage[]) {
  return await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    usage,
  );
}

async function issueToken(memberId: string, secret: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = encodeJson({ alg: "HS256", typ: "JWT" });
  const payload = encodeJson({
    sub: memberId,
    aud: "tuknbd-member",
    iat: now,
    exp: now + 12 * 60 * 60,
  });
  const unsigned = header + "." + payload;
  const key = await getSigningKey(secret, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(unsigned));
  return unsigned + "." + base64UrlEncode(new Uint8Array(signature));
}

async function verifyToken(token: string, secret: string): Promise<string | null> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(new TextDecoder().decode(base64UrlDecode(parts[0])));
    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(parts[1])));
    if (header.alg !== "HS256" || payload.aud !== "tuknbd-member" ||
        typeof payload.sub !== "string" || !payload.sub ||
        typeof payload.exp !== "number" || payload.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    const key = await getSigningKey(secret, ["verify"]);
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      base64UrlDecode(parts[2]),
      new TextEncoder().encode(parts[0] + "." + parts[1]),
    );
    return valid ? payload.sub : null;
  } catch {
    return null;
  }
}

function jsonResponse(body: unknown, status: number, headers: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
  });
}

const PAYMENT_COLUMNS =
  "id,member_id,member_name,mobile,member_type,month,year,amount,payment_method,sender_mobile,transaction_id,status,submitted_at,approved_at,approved_by,voucher_slip_no,reject_reason,note,bank_name,branch_name,account_number,account_name,bank_phone,receiver_id,receiver_name,receiver_mobile,is_first_payment";

Deno.serve(async (req) => {
  const cors = corsHeaders(req.headers.get("Origin"));
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405, cors);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const signingSecret = Deno.env.get("MEMBER_SESSION_SECRET");
  if (!supabaseUrl || !serviceRoleKey || !signingSecret || signingSecret.length < 32) {
    return jsonResponse({ error: "Server configuration is incomplete" }, 500, cors);
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400, cors);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Public, privacy-limited order tracking by the existing unique order ID.
  // No member, address, contact, book-list or payment data is returned.
  if (body.action === "track-book-order") {
    const orderCode = typeof body.tracking_code === "string"
      ? body.tracking_code.trim().toUpperCase()
      : "";
    if (!/^ORD-[A-Z0-9-]{4,40}$/.test(orderCode)) {
      return jsonResponse({ error: "অর্ডার/ট্র্যাকিং নম্বর সঠিক নয়" }, 400, cors);
    }
    const { data: order, error: orderError } = await adminClient
      .from("book_orders").select("order_id").eq("order_id", orderCode).maybeSingle();
    if (orderError || !order) return jsonResponse({ error: "এই অর্ডার নম্বরে কোনো অর্ডার পাওয়া যায়নি" }, 404, cors);

    const { data: fulfillment, error: fulfillmentError } = await adminClient
      .from("book_order_fulfillment")
      .select("fulfillment_status,carrier_name,shipped_at,delivered_at,updated_at")
      .eq("order_id", orderCode).maybeSingle();
    if (fulfillmentError) return jsonResponse({ error: "ডেলিভারি তথ্য লোড করা যায়নি" }, 500, cors);

    let events: any[] = [];
    if (fulfillment) {
      const { data: eventRows, error: eventsError } = await adminClient
        .from("book_order_fulfillment_events")
        .select("fulfillment_status,carrier_name,created_at")
        .eq("order_id", orderCode).order("created_at", { ascending: true });
      if (eventsError) return jsonResponse({ error: "ট্র্যাকিং ইতিহাস লোড করা যায়নি। Timeline migration যাচাই করুন।" }, 500, cors);
      events = eventRows || [];
    }
    return jsonResponse({
      tracking: {
        tracking_code: orderCode,
        fulfillment_status: fulfillment?.fulfillment_status || "not_started",
        carrier_name: fulfillment?.carrier_name || null,
        shipped_at: fulfillment?.shipped_at || null,
        delivered_at: fulfillment?.delivered_at || null,
        updated_at: fulfillment?.updated_at || null,
        events
      }
    }, 200, cors);
  }

  // Public savings-form verification: mobile + password OR member-ID last four digits.
  // Only a minimal member profile and a signed session token are returned.
  if (body.action === "verify-savings-member") {
    const rawMobile = typeof body.mobile === "string" ? body.mobile.trim() : "";
    const mobile = rawMobile
      .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
      .replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d)))
      .replace(/[\s()+-]/g, "")
      .replace(/^\+?880(?=1[3-9]\d{8}$)/, "0");
    const method = body.verification_method === "last4" ? "last4" : "password";
    const rawValue = typeof body.verification_value === "string" ? body.verification_value : "";
    const value = method === "last4" ? rawValue.trim() : rawValue;
    if (!/^01[3-9]\d{8}$/.test(mobile) || !value ||
        (method === "last4" && !/^\d{4}$/.test(value)) ||
        (method === "password" && value.length > 128)) {
      return jsonResponse({ error: "মোবাইল নম্বর অথবা যাচাইয়ের তথ্য সঠিক নয়" }, 400, cors);
    }

    let verifiedMemberId = "";
    if (method === "password") {
      const { data: loginData, error: loginError } = await adminClient.rpc("login_member", {
        input_username: mobile,
        input_password: value,
      });
      if (loginError) {
        console.error("Savings-form password verification failed:", loginError.message);
        return jsonResponse({ error: "মোবাইল নম্বর বা পাসওয়ার্ড সঠিক নয়" }, 401, cors);
      }
      const loginMember = Array.isArray(loginData) ? loginData[0] : loginData;
      if (!loginMember?.member_id) {
        return jsonResponse({ error: "মোবাইল নম্বর বা পাসওয়ার্ড সঠিক নয়" }, 401, cors);
      }
      verifiedMemberId = String(loginMember.member_id);
    }

    let memberQuery = adminClient.from("members").select("*").eq("mobile", mobile);
    if (verifiedMemberId) memberQuery = memberQuery.eq("member_id", verifiedMemberId);
    const { data: verifiedMember, error: verifyError } = await memberQuery.maybeSingle();
    if (verifyError) {
      console.error("Savings-form member lookup failed:", verifyError.message);
      return jsonResponse({ error: "সদস্য পরিচয় যাচাই করা যায়নি" }, 500, cors);
    }
    const memberStatus = String(verifiedMember?.status || "").toLowerCase();
    if (!verifiedMember || !["active", "approved"].includes(memberStatus)) {
      return jsonResponse({ error: "মোবাইল নম্বর বা যাচাইয়ের তথ্য সঠিক নয়" }, 401, cors);
    }

    if (method === "last4") {
      const idDigits = String(verifiedMember.member_id || "").replace(/\D/g, "");
      if (idDigits.slice(-4) !== value) {
        return jsonResponse({ error: "মোবাইল নম্বর বা যাচাইয়ের তথ্য সঠিক নয়" }, 401, cors);
      }
    }

    const token = await issueToken(String(verifiedMember.member_id), signingSecret);
    return jsonResponse({
      success: true,
      token,
      expires_in: 43200,
      member: {
        member_id: verifiedMember.member_id,
        full_name: verifiedMember.full_name,
        mobile: verifiedMember.mobile,
        status: verifiedMember.status,
        member_type: verifiedMember.member_type,
        member_term: verifiedMember.member_term,
        monthly_savings: verifiedMember.monthly_savings,
        current_initial_deposit: verifiedMember.current_initial_deposit,
        branch_id: verifiedMember.branch_id,
        join_date: verifiedMember.join_date,
        approved_at: verifiedMember.approved_at,
        refer_code: verifiedMember.refer_code,
        profile_image: verifiedMember.profile_image,
      },
    }, 200, cors);
  }

  if (body.action === "issue") {
    const username = typeof body.username === "string" ? body.username.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!username || !password) return jsonResponse({ error: "Credentials required" }, 400, cors);

    const { data, error } = await adminClient.rpc("login_member", {
      input_username: username,
      input_password: password,
    });
    if (error) {
      console.error("Member credential verification RPC failed:", error.message);
      return jsonResponse({ error: "Login verification failed" }, 401, cors);
    }
    const member = Array.isArray(data) ? data[0] : data;
    if (!member || !member.member_id ||
        (member.status !== "active" && member.status !== "approved")) {
      return jsonResponse({ error: "Invalid credentials or inactive member" }, 401, cors);
    }

    // Fetch the trusted member UUID from the database rather than relying on
    // the login RPC payload, which may omit user_uuid in older deployments.
    const { data: verifiedMember, error: verifiedMemberError } = await adminClient
      .from("members")
      .select("member_id,user_uuid,status")
      .eq("member_id", String(member.member_id))
      .maybeSingle();

    if (verifiedMemberError || !verifiedMember?.user_uuid ||
        (verifiedMember.status !== "active" && verifiedMember.status !== "approved")) {
      console.error("Secure member identity lookup failed:", verifiedMemberError?.message || "UUID missing");
      return jsonResponse({ error: "নিরাপদ সদস্য পরিচয় যাচাই করা যায়নি" }, 403, cors);
    }

    const token = await issueToken(String(member.member_id), signingSecret);
    return jsonResponse({
      token,
      user_uuid: verifiedMember.user_uuid,
      expires_in: 43200,
    }, 200, cors);
  }


  // Admin-only book-payment actions use the authenticated Supabase user.
  // The service-role client is used only after checking the user's admin row and permission.
  if (typeof body.action === "string" && body.action.startsWith("admin-book-")) {
    const authorization = req.headers.get("Authorization") || "";
    const accessToken = authorization.replace(/^Bearer\s+/i, "").trim();
    if (!accessToken) return jsonResponse({ error: "এডমিন সেশন পাওয়া যায়নি" }, 401, cors);
    const { data: authResult, error: authError } = await adminClient.auth.getUser(accessToken);
    const authUser = authResult?.user;
    if (authError || !authUser) return jsonResponse({ error: "এডমিন পরিচয় যাচাই করা যায়নি" }, 401, cors);

    const { data: admin, error: adminError } = await adminClient
      .from("admins")
      .select("auth_user_id,full_name,username,role,status,permissions")
      .eq("auth_user_id", authUser.id)
      .maybeSingle();
    if (adminError || !admin || admin.status !== "active") {
      return jsonResponse({ error: "সক্রিয় এডমিন অ্যাকাউন্ট প্রয়োজন" }, 403, cors);
    }
    const role = String(admin.role || "").toLowerCase();
    const isSuperAdmin = ["super_admin", "superadmin", "সুপার অ্যাডমিন", "সুপার এডমিন"].includes(role);
    const permissions = admin.permissions && typeof admin.permissions === "object" ? admin.permissions : {};
    const isFulfillmentAction = body.action === "admin-book-fulfillment-get" ||
      body.action === "admin-book-fulfillment-update";
    const canManageBooks = permissions.bookManagement === true ||
      permissions.book_management === true || permissions.bookOrders === true ||
      permissions.book_orders === true || permissions.view_book_orders === true;
    if (!isSuperAdmin && !(isFulfillmentAction ? (canManageBooks || permissions.bookPayments === true) : permissions.bookPayments === true)) {
      return jsonResponse({ error: isFulfillmentAction ? "কিতাব ব্যবস্থাপনার অনুমতি প্রয়োজন" : "কিতাবের পেমেন্ট আদায়/অনুমোদনের অনুমতি নেই" }, 403, cors);
    }
    const adminName = String(admin.full_name || admin.username || "এডমিন");
    if (body.action === "admin-book-fulfillment-get") {
      const orderId = typeof body.order_id === "string" ? body.order_id.trim() : "";
      if (!orderId || orderId.length > 100) return jsonResponse({ error: "অর্ডার নম্বর সঠিক নয়" }, 400, cors);
      const { data: order, error: orderError } = await adminClient
        .from("book_orders").select("order_id,books,student_name,student_phone,delivery_method,delivery_info")
        .eq("order_id", orderId).maybeSingle();
      if (orderError || !order) return jsonResponse({ error: "অর্ডার পাওয়া যায়নি" }, 404, cors);
      let { data: fulfillment, error } = await adminClient
        .from("book_order_fulfillment").select("*").eq("order_id", orderId).maybeSingle();
      if (error) return jsonResponse({ error: "ডেলিভারি তথ্য লোড করা যায়নি। Migration প্রয়োগ হয়েছে কি না যাচাই করুন।" }, 500, cors);
      // Generate a tracking code the first time an admin opens fulfillment for this order.
      if (!fulfillment) {
        const { data: created, error: createError } = await adminClient
          .from("book_order_fulfillment").insert({ order_id: orderId }).select("*").single();
        if (createError) {
          // Handle two admins opening the same order at nearly the same time.
          const retry = await adminClient.from("book_order_fulfillment").select("*").eq("order_id", orderId).maybeSingle();
          if (retry.error || !retry.data) return jsonResponse({ error: "ট্র্যাকিং নম্বর তৈরি করা যায়নি" }, 500, cors);
          fulfillment = retry.data;
        } else {
          fulfillment = created;
        }
      }
      return jsonResponse({ order, fulfillment }, 200, cors);
    }

    if (body.action === "admin-book-fulfillment-update") {
      const orderId = typeof body.order_id === "string" ? body.order_id.trim() : "";
      const allowedStatuses = ["not_started", "packing", "packed", "shipped", "in_transit", "delivered", "delivery_failed", "returned"];
      const status = typeof body.fulfillment_status === "string" ? body.fulfillment_status : "";
      if (!orderId || orderId.length > 100 || !allowedStatuses.includes(status)) {
        return jsonResponse({ error: "অর্ডার নম্বর অথবা ডেলিভারি স্ট্যাটাস সঠিক নয়" }, 400, cors);
      }
      const { data: order, error: orderError } = await adminClient
        .from("book_orders").select("order_id").eq("order_id", orderId).maybeSingle();
      if (orderError || !order) return jsonResponse({ error: "অর্ডার পাওয়া যায়নি" }, 404, cors);
      const rawItems = Array.isArray(body.packing_items) ? body.packing_items : [];
      if (rawItems.length > 150) return jsonResponse({ error: "প্যাকিং তালিকায় অতিরিক্ত আইটেম রয়েছে" }, 400, cors);
      const packingItems = rawItems.map((item: any) => ({
        title: String(item?.title || "").trim().slice(0, 250),
        quantity: Math.max(1, Math.min(999, Number(item?.quantity) || 1)),
        checked: item?.checked === true
      })).filter((item: any) => item.title);
      const carrierName = typeof body.carrier_name === "string" ? body.carrier_name.trim().slice(0, 120) : null;
      const carrierReference = typeof body.carrier_tracking_reference === "string"
        ? body.carrier_tracking_reference.trim().slice(0, 120) : null;
      if (["packed", "shipped", "in_transit", "delivered"].includes(status) &&
          packingItems.some((item: any) => !item.checked)) {
        return jsonResponse({ error: "সব কিতাব প্যাকিং চেকলিস্টে নিশ্চিত না করে পরবর্তী ধাপে যাওয়া যাবে না" }, 400, cors);
      }
      const { data: previousFulfillment, error: previousError } = await adminClient
        .from("book_order_fulfillment").select("fulfillment_status,carrier_name")
        .eq("order_id", orderId).maybeSingle();
      if (previousError) return jsonResponse({ error: "আগের ডেলিভারি অবস্থা পড়া যায়নি" }, 500, cors);
      const now = new Date().toISOString();
      const payload: Record<string, unknown> = {
        order_id: orderId,
        fulfillment_status: status,
        packing_items: packingItems,
        packing_note: typeof body.packing_note === "string" ? body.packing_note.trim().slice(0, 1000) : null,
        carrier_name: carrierName,
        carrier_tracking_reference: carrierReference,
        last_updated_by: authUser.id
      };
      if (status === "shipped" && !body.shipped_at) payload.shipped_at = now;
      if (status === "delivered" && !body.delivered_at) payload.delivered_at = now;
      const { data, error } = await adminClient
        .from("book_order_fulfillment")
        .upsert(payload, { onConflict: "order_id" })
        .select("*").single();
      if (error) return jsonResponse({ error: "ডেলিভারি তথ্য সংরক্ষণ করা যায়নি। Migration প্রয়োগ হয়েছে কি না যাচাই করুন।" }, 500, cors);
      const statusChanged = !previousFulfillment ||
        previousFulfillment.fulfillment_status !== status ||
        (previousFulfillment.carrier_name || null) !== (carrierName || null);
      if (statusChanged) {
        const { error: eventError } = await adminClient.from("book_order_fulfillment_events").insert({
          order_id: orderId, fulfillment_status: status, carrier_name: carrierName
        });
        if (eventError) return jsonResponse({ error: "ডেলিভারি অবস্থা সংরক্ষিত হয়েছে, তবে Timeline আপডেট হয়নি। Timeline migration প্রয়োগ হয়েছে কি না যাচাই করুন।" }, 500, cors);
      }
      return jsonResponse({ fulfillment: data }, 200, cors);
    }


    const refreshOrderTotals = async (orderId: string) => {
      const { data: approved, error: approvedError } = await adminClient
        .from("book_payments")
        .select("amount,payment_type")
        .eq("order_id", orderId)
        .eq("status", "approved");
      if (approvedError) throw approvedError;
      const totalPaid = (approved || []).reduce((sum, row) => sum + Number(row.amount || 0), 0);
      const downPaid = (approved || [])
        .filter((row) => row.payment_type === "down_payment")
        .reduce((sum, row) => sum + Number(row.amount || 0), 0);
      const { data: order, error: orderError } = await adminClient
        .from("book_orders")
        .select("total_price,down_payment")
        .eq("order_id", orderId)
        .maybeSingle();
      if (orderError || !order) throw orderError || new Error("অর্ডার পাওয়া যায়নি");
      const totalPrice = Number(order.total_price || 0);
      const remaining = Math.max(0, Math.round((totalPrice - totalPaid) * 100) / 100);
      const { error: updateError } = await adminClient
        .from("book_orders")
        .update({
          total_paid: Math.round(totalPaid * 100) / 100,
          remaining,
          payment_status: remaining <= 0.009 ? "paid" : totalPaid > 0 ? "partial" : "unpaid",
          down_payment_paid: downPaid + 0.009 >= Number(order.down_payment || 0),
          updated_at: new Date().toISOString()
        })
        .eq("order_id", orderId);
      if (updateError) throw updateError;
      return { total_paid: totalPaid, remaining };
    };

    if (body.action === "admin-book-get-payment") {
      const paymentId = Number(body.payment_id);
      if (!Number.isInteger(paymentId) || paymentId <= 0) return jsonResponse({ error: "পেমেন্ট আইডি সঠিক নয়" }, 400, cors);
      const { data, error } = await adminClient.from("book_payments").select("*").eq("id", paymentId).maybeSingle();
      if (error || !data) return jsonResponse({ error: "পেমেন্ট পাওয়া যায়নি" }, 404, cors);
      return jsonResponse({ payment: data }, 200, cors);
    }

    if (body.action === "admin-book-list-payments") {
      const status = typeof body.status === "string" ? body.status : "all";
      let query = adminClient.from("book_payments").select("*").order("payment_date", { ascending: false }).limit(500);
      if (["pending", "approved", "rejected"].includes(status)) query = query.eq("status", status);
      const { data, error } = await query;
      if (error) return jsonResponse({ error: "পেমেন্ট তালিকা লোড করা যায়নি" }, 500, cors);
      return jsonResponse({ payments: data || [] }, 200, cors);
    }

    if (body.action === "admin-book-search-receiver") {
      const rawMobile = typeof body.mobile === "string" ? body.mobile.trim() : "";
      const normalized = rawMobile.replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d))).replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
      const digits = normalized.replace(/\D/g, "");
      if (digits.length < 10 || digits.length > 14) return jsonResponse({ error: "সঠিক মোবাইল নম্বর লিখুন" }, 400, cors);
      const last10 = digits.slice(-10);
      const candidates = new Set([digits, last10, "0" + last10, "88" + last10, "880" + last10]);
      let matches: any[] = [];
      for (const candidate of candidates) {
        const { data, error } = await adminClient.from("public_members_savings")
          .select("member_id,full_name,mobile").eq("mobile", candidate).limit(5);
        if (error) return jsonResponse({ error: "সদস্যের তথ্য খুঁজতে সমস্যা হয়েছে" }, 500, cors);
        matches = [...matches, ...(data || [])];
      }
      if (!matches.length) {
        const { data, error } = await adminClient.from("public_members_savings")
          .select("member_id,full_name,mobile").ilike("mobile", "%" + last10).limit(10);
        if (error) return jsonResponse({ error: "সদস্যের তথ্য খুঁজতে সমস্যা হয়েছে" }, 500, cors);
        matches = data || [];
      }
      const member = matches.find((row) => String(row.mobile || "").replace(/\D/g, "").endsWith(last10));
      if (!member) return jsonResponse({ error: "এই মোবাইল নম্বরে কোনো সক্রিয় সদস্য পাওয়া যায়নি" }, 404, cors);
      return jsonResponse({ member }, 200, cors);
    }

    if (body.action === "admin-book-search-orders") {
      const term = typeof body.search === "string" ? body.search.trim() : "";
      const normalizedTerm = term.replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d))).replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
      const digits = normalizedTerm.replace(/\D/g, "");
      if (!term || term.length > 80) return jsonResponse({ error: "সঠিক অনুসন্ধান লিখুন" }, 400, cors);
      const found = new Map<string, any>();
      const addRows = (rows: any[] | null) => (rows || []).forEach((row) => found.set(String(row.order_id || row.id), row));
      const exactOrder = await adminClient.from("book_orders").select("*").eq("order_id", normalizedTerm).limit(10);
      if (!exactOrder.error) addRows(exactOrder.data);
      if (normalizedTerm !== term) {
        const exactOriginalOrder = await adminClient.from("book_orders").select("*").eq("order_id", term).limit(10);
        if (!exactOriginalOrder.error) addRows(exactOriginalOrder.data);
      }
      if (/^\d+$/.test(normalizedTerm)) {
        const numericId = await adminClient.from("book_orders").select("*").eq("id", Number(normalizedTerm)).limit(10);
        if (!numericId.error) addRows(numericId.data);
      }
      if (digits.length >= 8) {
        // Older and newer order forms use different phone column names and formats.
        const phoneCandidates = new Set([digits, normalizedTerm, digits.startsWith("880") ? "0" + digits.slice(3) : digits.startsWith("0") ? "88" + digits.slice(1) : digits]);
        const phoneColumns = ["student_phone", "mobile", "phone"];
        for (const column of phoneColumns) {
          for (const phone of phoneCandidates) {
            const byPhone = await adminClient.from("book_orders").select("*").eq(column, phone).limit(20);
            if (!byPhone.error) addRows(byPhone.data);
          }
          // Also match stored values containing punctuation or a country prefix.
          const byPhoneLike = await adminClient.from("book_orders").select("*").ilike(column, "%" + digits.slice(-10) + "%").limit(20);
          if (!byPhoneLike.error) addRows(byPhoneLike.data);
        }
      }
      if (digits.length === 4) {
        // Last-four search supports order number, member ID, and phone fields.
        const byOrderSuffix = await adminClient.from("book_orders").select("*").ilike("order_id", "%" + digits).limit(20);
        if (!byOrderSuffix.error) addRows(byOrderSuffix.data);
        const byNumericOrderSuffix = await adminClient.from("book_orders").select("*").ilike("id", "%" + digits).limit(20);
        if (!byNumericOrderSuffix.error) addRows(byNumericOrderSuffix.data);
        const byMemberSuffix = await adminClient.from("book_orders").select("*").ilike("member_id", "%" + digits).limit(20);
        if (!byMemberSuffix.error) addRows(byMemberSuffix.data);
        for (const column of ["student_phone", "mobile", "phone", "student_mobile", "mobile_number"]) {
          const byPhoneSuffix = await adminClient.from("book_orders").select("*").ilike(column, "%" + digits).limit(20);
          if (!byPhoneSuffix.error) addRows(byPhoneSuffix.data);
        }
      }
      return jsonResponse({ orders: Array.from(found.values()).slice(0, 20) }, 200, cors);
    }

    if (body.action === "admin-book-get-order-due") {
      const orderId = typeof body.order_id === "string" ? body.order_id.trim() : "";
      if (!orderId) return jsonResponse({ error: "অর্ডার নম্বর প্রয়োজন" }, 400, cors);
      const { data: order, error: orderError } = await adminClient.from("book_orders")
        .select("order_id,member_id,student_name,mobile,total_price,down_payment,total_paid,remaining")
        .eq("order_id", orderId).maybeSingle();
      if (orderError || !order) return jsonResponse({ error: "অর্ডার পাওয়া যায়নি" }, 404, cors);
      const [{ data: installments, error: installmentError }, { data: payments, error: paymentsError }] = await Promise.all([
        adminClient.from("book_installments").select("installment_no,amount,paid").eq("order_id", orderId).order("installment_no", { ascending: true }),
        adminClient.from("book_payments").select("amount,payment_type,installment_no,status").eq("order_id", orderId).in("status", ["approved","pending"])
      ]);
      if (installmentError || paymentsError) return jsonResponse({ error: "কিস্তি/পেমেন্টের হিসাব পড়া যায়নি" }, 500, cors);
      const rows = payments || [];
      const paidFor = (type: string, no?: number) => rows.filter((p) => p.payment_type === type && p.status === "approved" && (type !== "installment" || Number(p.installment_no) === Number(no))).reduce((sum,p)=>sum+Number(p.amount||0),0);
      const pendingFor = (type: string, no?: number) => rows.some((p) => p.payment_type === type && p.status === "pending" && (type !== "installment" || Number(p.installment_no) === Number(no)));
      return jsonResponse({
        order,
        down_payment: { amount: Number(order.down_payment || 0), paid_amount: paidFor("down_payment"), has_pending: pendingFor("down_payment") },
        installments: (installments || []).map((inst) => ({ ...inst, paid_amount: paidFor("installment", Number(inst.installment_no)), has_pending: pendingFor("installment", Number(inst.installment_no)) }))
      }, 200, cors);
    }

    if (body.action === "admin-book-collect") {
      const orderId = typeof body.order_id === "string" ? body.order_id.trim() : "";
      const amount = Number(body.amount);
      const method = typeof body.payment_method === "string" ? body.payment_method : "";
      const paymentType = body.payment_type === "down_payment" ? "down_payment" :
        body.payment_type === "installment" ? "installment" : "";
      const installmentNo = Number(body.installment_no);
      const allowedMethods = new Set(["cash", "bKash", "Nagad", "Rocket", "CellFin", "bank"]);
      if (!orderId || !Number.isFinite(amount) || amount <= 0 || !allowedMethods.has(method) || !paymentType) {
        return jsonResponse({ error: "আদায়ের তথ্য সঠিক নয়" }, 400, cors);
      }
      const { data: order, error: orderError } = await adminClient
        .from("book_orders")
        .select("order_id,member_id,total_price,down_payment")
        .eq("order_id", orderId)
        .maybeSingle();
      if (orderError || !order) return jsonResponse({ error: "অর্ডার পাওয়া যায়নি" }, 404, cors);
      if (paymentType === "installment" && (!Number.isInteger(installmentNo) || installmentNo < 1)) {
        return jsonResponse({ error: "কিস্তি নম্বর নির্বাচন করুন" }, 400, cors);
      }
      let targetAmount = Number(order.down_payment || 0);
      if (paymentType === "installment") {
        const { data: inst, error: instError } = await adminClient
          .from("book_installments")
          .select("amount,paid")
          .eq("order_id", orderId)
          .eq("installment_no", installmentNo)
          .maybeSingle();
        if (instError || !inst) return jsonResponse({ error: "কিস্তির তথ্য পাওয়া যায়নি" }, 404, cors);
        if (inst.paid) return jsonResponse({ error: "কিস্তিটি ইতিমধ্যে পরিশোধিত" }, 409, cors);
        targetAmount = Number(inst.amount || 0);
      }
      let targetQuery = adminClient.from("book_payments").select("amount")
        .eq("order_id", orderId).eq("payment_type", paymentType).eq("status", "approved");
      if (paymentType === "installment") targetQuery = targetQuery.eq("installment_no", installmentNo);
      const { data: targetRows, error: targetError } = await targetQuery;
      if (targetError) return jsonResponse({ error: "এই কিস্তির পূর্বের আদায় যাচাই করা যায়নি" }, 500, cors);
      const targetPaid = (targetRows || []).reduce((sum, row) => sum + Number(row.amount || 0), 0);
      if (targetPaid + amount > targetAmount + 0.009) {
        return jsonResponse({ error: "এই ডাউন পেমেন্ট/কিস্তির বাকি পরিমাণের চেয়ে বেশি আদায় করা যাবে না" }, 400, cors);
      }
      let pendingQuery = adminClient.from("book_payments").select("id")
        .eq("order_id", orderId).eq("payment_type", paymentType).eq("status", "pending");
      if (paymentType === "installment") pendingQuery = pendingQuery.eq("installment_no", installmentNo);
      const { data: pendingRows, error: pendingError } = await pendingQuery.limit(1);
      if (pendingError) return jsonResponse({ error: "অপেক্ষমাণ পেমেন্ট যাচাই করা যায়নি" }, 500, cors);
      if (pendingRows?.length) return jsonResponse({ error: "এই কিস্তির একটি সদস্য-পেমেন্ট অনুমোদনের অপেক্ষায় আছে। আগে সেটি যাচাই/বাতিল করুন।" }, 409, cors);

      const { data: approved, error: paidError } = await adminClient
        .from("book_payments").select("amount").eq("order_id", orderId).eq("status", "approved");
      if (paidError) return jsonResponse({ error: "আগের আদায়ের হিসাব যাচাই করা যায়নি" }, 500, cors);
      const paid = (approved || []).reduce((sum, row) => sum + Number(row.amount || 0), 0);
      const remaining = Math.max(0, Number(order.total_price || 0) - paid);
      if (amount > remaining + 0.009) return jsonResponse({ error: "আদায়ের পরিমাণ অর্ডারের বকেয়ার চেয়ে বেশি" }, 400, cors);

      const paymentDate = new Date().toISOString();
      const slipNumber = `BK-ADM-${Date.now()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
      const { data: payment, error: insertError } = await adminClient
        .from("book_payments")
        .insert({
          order_id: orderId, member_id: order.member_id, amount: Math.round(amount * 100) / 100,
          payment_method: method, payment_type: paymentType,
          installment_no: paymentType === "installment" ? installmentNo : null,
          slip_number: slipNumber, payment_date: paymentDate, status: "approved",
          approved_at: paymentDate, approved_by: adminName,
          sender_mobile: typeof body.sender_mobile === "string" ? body.sender_mobile.trim().slice(0, 30) : null,
          transaction_id: typeof body.transaction_id === "string" ? body.transaction_id.trim().slice(0, 100) : null,
          bank_name: typeof body.bank_name === "string" ? body.bank_name.trim().slice(0, 100) : null,
          branch_name: typeof body.branch_name === "string" ? body.branch_name.trim().slice(0, 100) : null,
          account_number: typeof body.account_number === "string" ? body.account_number.trim().slice(0, 60) : null,
          account_name: typeof body.account_name === "string" ? body.account_name.trim().slice(0, 100) : null,
          receiver_name: typeof body.receiver_name === "string" && body.receiver_name.trim() ? body.receiver_name.trim().slice(0, 100) : null,
          receiver_mobile: typeof body.receiver_mobile === "string" ? body.receiver_mobile.trim().slice(0, 30) : null,
          receiver_id: authUser.id, note: typeof body.note === "string" ? body.note.trim().slice(0, 500) : "এডমিন কর্তৃক সরাসরি আদায়"
        })
        .select("*").single();
      if (insertError) return jsonResponse({ error: "আদায়ের রেকর্ড সংরক্ষণ করা যায়নি" }, 400, cors);

      if (paymentType === "installment") {
        const { data: installment, error: readInstError } = await adminClient
          .from("book_installments").select("amount").eq("order_id", orderId).eq("installment_no", installmentNo).maybeSingle();
        if (readInstError) return jsonResponse({ error: "কিস্তির হিসাব পড়া যায়নি" }, 500, cors);
        const { data: installmentPayments, error: ipError } = await adminClient
          .from("book_payments").select("amount").eq("order_id", orderId).eq("installment_no", installmentNo)
          .eq("payment_type", "installment").eq("status", "approved");
        if (ipError) return jsonResponse({ error: "কিস্তির পেমেন্ট হিসাব করা যায়নি" }, 500, cors);
        const installmentPaid = (installmentPayments || []).reduce((sum, row) => sum + Number(row.amount || 0), 0);
        if (installmentPaid + 0.009 >= Number(installment?.amount || 0)) {
          const { error: markError } = await adminClient.from("book_installments")
            .update({ paid: true, paid_at: paymentDate, payment_id: payment.id })
            .eq("order_id", orderId).eq("installment_no", installmentNo);
          if (markError) return jsonResponse({ error: "কিস্তি পরিশোধিত হিসেবে চিহ্নিত করা যায়নি" }, 500, cors);
        }
      }
      const totals = await refreshOrderTotals(orderId);
      return jsonResponse({ success: true, payment, totals }, 201, cors);
    }

    if (body.action === "admin-book-approve" || body.action === "admin-book-reject") {
      const paymentId = Number(body.payment_id);
      if (!Number.isInteger(paymentId) || paymentId <= 0) return jsonResponse({ error: "পেমেন্ট আইডি সঠিক নয়" }, 400, cors);
      const { data: payment, error: paymentError } = await adminClient
        .from("book_payments").select("*").eq("id", paymentId).maybeSingle();
      if (paymentError || !payment) return jsonResponse({ error: "পেমেন্ট পাওয়া যায়নি" }, 404, cors);
      if (payment.status !== "pending") return jsonResponse({ error: "শুধু অপেক্ষমাণ পেমেন্ট অনুমোদন বা বাতিল করা যাবে" }, 409, cors);
      if (body.action === "admin-book-approve" && payment.order_id) {
        const { data: orderForApproval, error: orderReadError } = await adminClient
          .from("book_orders").select("down_payment").eq("order_id", payment.order_id).maybeSingle();
        if (orderReadError || !orderForApproval) return jsonResponse({ error: "অর্ডার যাচাই করা যায়নি" }, 404, cors);
        let dueAmount = Number(orderForApproval.down_payment || 0);
        let sumQuery = adminClient.from("book_payments").select("amount")
          .eq("order_id", payment.order_id).eq("payment_type", payment.payment_type).eq("status", "approved");
        if (payment.payment_type === "installment" && payment.installment_no) {
          const { data: instForApproval, error: instReadError } = await adminClient.from("book_installments")
            .select("amount").eq("order_id", payment.order_id).eq("installment_no", payment.installment_no).maybeSingle();
          if (instReadError || !instForApproval) return jsonResponse({ error: "কিস্তির তথ্য যাচাই করা যায়নি" }, 404, cors);
          dueAmount = Number(instForApproval.amount || 0);
          sumQuery = sumQuery.eq("installment_no", payment.installment_no);
        }
        const { data: alreadyApproved, error: alreadyError } = await sumQuery;
        if (alreadyError) return jsonResponse({ error: "আগের অনুমোদিত পেমেন্ট যাচাই করা যায়নি" }, 500, cors);
        const alreadyAmount = (alreadyApproved || []).reduce((sum, row) => sum + Number(row.amount || 0), 0);
        if (alreadyAmount + Number(payment.amount || 0) > dueAmount + 0.009) {
          return jsonResponse({ error: "এই কিস্তি/ডাউন পেমেন্টের অনুমোদিত অঙ্ক নির্ধারিত টাকার চেয়ে বেশি হয়ে যাবে। আগে অতিরিক্ত বা ডুপ্লিকেট পেমেন্ট যাচাই করুন।" }, 409, cors);
        }
      }
      const now = new Date().toISOString();
      const patch = body.action === "admin-book-approve"
        ? { status: "approved", approved_at: now, approved_by: adminName }
        : { status: "rejected", rejected_at: now, rejected_by: adminName,
            reject_reason: typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "এডমিন কর্তৃক বাতিল" };
      const { error: updateError } = await adminClient.from("book_payments").update(patch).eq("id", paymentId).eq("status", "pending");
      if (updateError) return jsonResponse({ error: "পেমেন্টের অবস্থা পরিবর্তন করা যায়নি" }, 400, cors);
      if (body.action === "admin-book-approve" && payment.order_id) {
        if (payment.payment_type === "installment" && payment.installment_no) {
          const { data: inst, error: instError } = await adminClient.from("book_installments")
            .select("amount").eq("order_id", payment.order_id).eq("installment_no", payment.installment_no).maybeSingle();
          if (instError) return jsonResponse({ error: "কিস্তির তথ্য যাচাই করা যায়নি" }, 500, cors);
          const { data: instPayments, error: instPaymentsError } = await adminClient.from("book_payments")
            .select("amount").eq("order_id", payment.order_id).eq("installment_no", payment.installment_no)
            .eq("payment_type", "installment").eq("status", "approved");
          if (instPaymentsError) return jsonResponse({ error: "কিস্তির পেমেন্ট হিসাব করা যায়নি" }, 500, cors);
          const instPaid = (instPayments || []).reduce((sum, row) => sum + Number(row.amount || 0), 0);
          if (inst && instPaid + 0.009 >= Number(inst.amount || 0)) {
            const { error: markError } = await adminClient.from("book_installments")
              .update({ paid: true, paid_at: now, payment_id: paymentId })
              .eq("order_id", payment.order_id).eq("installment_no", payment.installment_no);
            if (markError) return jsonResponse({ error: "কিস্তি পরিশোধিত হিসেবে চিহ্নিত করা যায়নি" }, 500, cors);
          }
        }
        const totals = await refreshOrderTotals(payment.order_id);
        return jsonResponse({ success: true, totals }, 200, cors);
      }
      if (payment.order_id && body.action === "admin-book-reject") {
        return jsonResponse({ success: true }, 200, cors);
      }
      return jsonResponse({ success: true }, 200, cors);
    }
    return jsonResponse({ error: "Unsupported admin book-payment action" }, 400, cors);
  }


  // Admin-only member-chat moderation. Access is checked against the active admin row.
  if (typeof body.action === "string" && body.action.startsWith("admin-member-chat-")) {
    const authorization = req.headers.get("Authorization") || "";
    const accessToken = authorization.replace(/^Bearer\\s+/i, "").trim();
    if (!accessToken) return jsonResponse({ error: "এডমিন সেশন পাওয়া যায়নি" }, 401, cors);
    const { data: authResult, error: authError } = await adminClient.auth.getUser(accessToken);
    const authUser = authResult?.user;
    if (authError || !authUser) return jsonResponse({ error: "এডমিন পরিচয় যাচাই করা যায়নি" }, 401, cors);
    const { data: admin, error: adminError } = await adminClient.from("admins")
      .select("auth_user_id,full_name,username,role,status,permissions")
      .eq("auth_user_id", authUser.id).maybeSingle();
    if (adminError || !admin || admin.status !== "active") return jsonResponse({ error: "সক্রিয় এডমিন অ্যাকাউন্ট প্রয়োজন" }, 403, cors);
    const role = String(admin.role || "").toLowerCase();
    const isSuperAdmin = ["super_admin", "superadmin", "সুপার অ্যাডমিন", "সুপার এডমিন"].includes(role);
    const permissions = admin.permissions && typeof admin.permissions === "object" ? admin.permissions : {};
    if (!isSuperAdmin && permissions.members !== true) return jsonResponse({ error: "সদস্য ব্যবস্থাপনার অনুমতি প্রয়োজন" }, 403, cors);
    const adminName = String(admin.full_name || admin.username || "এডমিন");

    if (body.action === "admin-member-chat-restriction-set") {
      const targetId = typeof body.member_id === "string" ? body.member_id.trim() : "";
      const type = body.restriction_type === "permanent" ? "permanent" : "temporary";
      const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 1000) : "";
      const endsAt = type === "temporary" && typeof body.ends_at === "string" ? body.ends_at : null;
      if (!targetId || reason.length < 3 || (type === "temporary" && (!endsAt || !Number.isFinite(Date.parse(endsAt)) || Date.parse(endsAt) <= Date.now()))) {
        return jsonResponse({ error: "সদস্য, লকের কারণ ও সঠিক মেয়াদ দিন" }, 400, cors);
      }
      const { data: target, error: targetError } = await adminClient.from("members")
        .select("member_id,status").eq("member_id", targetId).maybeSingle();
      if (targetError || !target || !["active", "approved"].includes(target.status)) return jsonResponse({ error: "সক্রিয় সদস্য পাওয়া যায়নি" }, 404, cors);
      const now = new Date().toISOString();
      await adminClient.from("member_chat_restrictions").update({
        active: false, lifted_by: adminName, lifted_at: now, lift_reason: "নতুন নিষেধাজ্ঞা দ্বারা প্রতিস্থাপিত"
      }).eq("member_id", targetId).eq("active", true);
      const { data: restriction, error } = await adminClient.from("member_chat_restrictions").insert({
        member_id: targetId, restriction_type: type, reason, starts_at: now,
        ends_at: type === "temporary" ? endsAt : null, active: true, created_by: adminName
      }).select("*").single();
      if (error) {
        console.error("Chat restriction create failed:", error.message);
        return jsonResponse({ error: "চ্যাট লক সংরক্ষণ করা যায়নি" }, 500, cors);
      }
      return jsonResponse({ success: true, restriction }, 200, cors);
    }

    if (body.action === "admin-member-chat-restriction-lift") {
      const restrictionId = Number(body.restriction_id);
      const liftReason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "এডমিন কর্তৃক আনলক";
      if (!Number.isInteger(restrictionId) || restrictionId <= 0) return jsonResponse({ error: "লক আইডি সঠিক নয়" }, 400, cors);
      const { data, error } = await adminClient.from("member_chat_restrictions")
        .update({ active: false, lifted_by: adminName, lifted_at: new Date().toISOString(), lift_reason: liftReason })
        .eq("id", restrictionId).eq("active", true).select("id");
      if (error) return jsonResponse({ error: "চ্যাট আনলক করা যায়নি" }, 500, cors);
      if (!data?.length) return jsonResponse({ error: "সক্রিয় লকটি পাওয়া যায়নি" }, 404, cors);
      return jsonResponse({ success: true }, 200, cors);
    }

    if (body.action === "admin-member-chat-restrictions-list") {
      const { data, error } = await adminClient.from("member_chat_restrictions")
        .select("*").eq("active", true).order("created_at", { ascending: false }).limit(300);
      if (error) return jsonResponse({ error: "লক তালিকা লোড করা যায়নি" }, 500, cors);
      const ids = [...new Set((data || []).map((row: any) => row.member_id))];
      const { data: members } = ids.length ? await adminClient.from("members").select("member_id,full_name").in("member_id", ids) : { data: [] };
      const names = new Map((members || []).map((m: any) => [m.member_id, m.full_name]));
      return jsonResponse({ restrictions: (data || []).map((row: any) => ({ ...row, member_name: names.get(row.member_id) || "" })) }, 200, cors);
    }

    if (body.action === "admin-member-chat-reports-list") {
      const { data, error } = await adminClient.from("member_chat_reports")
        .select("*").order("created_at", { ascending: false }).limit(200);
      if (error) return jsonResponse({ error: "রিপোর্ট তালিকা লোড করা যায়নি" }, 500, cors);
      return jsonResponse({ reports: data || [] }, 200, cors);
    }
    return jsonResponse({ error: "Unsupported admin member-chat action" }, 400, cors);
  }

  // Every action below requires a valid server-signed member token.
  const token = req.headers.get("x-member-session") || "";
  const memberId = await verifyToken(token, signingSecret);
  if (!memberId) return jsonResponse({ error: "Member session is invalid or expired" }, 401, cors);

  const { data: member, error: memberError } = await adminClient
    .from("members")
    .select("member_id,full_name,mobile,status,member_type,member_term,monthly_savings,current_initial_deposit,branch_id")
    .eq("member_id", memberId)
    .maybeSingle();

  if (memberError) {
    console.error("Member lookup failed:", memberError.message);
    return jsonResponse({ error: "Could not verify member" }, 500, cors);
  }
  if (!member || (member.status !== "active" && member.status !== "approved")) {
    return jsonResponse({ error: "Member is not active" }, 403, cors);
  }


  // Member-to-member private chat. All reads/writes stay server-side behind the signed member session.
  const getChatRestriction = async () => {
    const { data: rows, error } = await adminClient.from("member_chat_restrictions")
      .select("*").eq("member_id", memberId).eq("active", true).order("created_at", { ascending: false }).limit(10);
    if (error) throw error;
    const now = Date.now();
    const active = (rows || []).find((row: any) => row.restriction_type === "permanent" ||
      (row.ends_at && Date.parse(row.ends_at) > now));
    for (const row of (rows || [])) {
      if (row.restriction_type === "temporary" && row.ends_at && Date.parse(row.ends_at) <= now) {
        await adminClient.from("member_chat_restrictions").update({
          active: false, lifted_at: new Date().toISOString(), lift_reason: "নির্ধারিত মেয়াদ শেষ"
        }).eq("id", row.id).eq("active", true);
      }
    }
    return active || null;
  };

  if (body.action === "member-chat-status") {
    try {
      const restriction = await getChatRestriction();
      return jsonResponse({ restriction }, 200, cors);
    } catch (error) {
      return jsonResponse({ error: "চ্যাটের অবস্থা যাচাই করা যায়নি" }, 500, cors);
    }
  }

  // Private saved contacts. All access is scoped to the signed member session.
  if (body.action === "member-contact-list") {
    const { data: contacts, error } = await adminClient.from("member_contacts")
      .select("id,contact_member_id,is_favorite,group_label,created_at,updated_at")
      .eq("owner_member_id", memberId)
      .order("is_favorite", { ascending: false }).order("updated_at", { ascending: false }).limit(200);
    if (error) return jsonResponse({ error: "যোগাযোগ তালিকা লোড করা যায়নি" }, 500, cors);
    const ids = (contacts || []).map((row: any) => row.contact_member_id);
    const { data: members, error: membersError } = ids.length
      ? await adminClient.from("members").select("member_id,full_name,status").in("member_id", ids)
      : { data: [], error: null };
    if (membersError) return jsonResponse({ error: "সদস্যের তথ্য লোড করা যায়নি" }, 500, cors);
    const memberMap = new Map((members || []).map((row: any) => [row.member_id, row]));
    return jsonResponse({ contacts: (contacts || []).filter((row: any) => memberMap.has(row.contact_member_id))
      .map((row: any) => ({ ...row, full_name: memberMap.get(row.contact_member_id).full_name })) }, 200, cors);
  }

  if (body.action === "member-contact-add") {
    const contactId = typeof body.member_id === "string" ? body.member_id.trim() : "";
    if (!contactId || contactId === memberId || contactId.length > 60) return jsonResponse({ error: "সঠিক সদস্য নির্বাচন করুন" }, 400, cors);
    const { data: target, error: targetError } = await adminClient.from("members")
      .select("member_id,status").eq("member_id", contactId).in("status", ["active", "approved"]).maybeSingle();
    if (targetError || !target) return jsonResponse({ error: "সক্রিয় সদস্য পাওয়া যায়নি" }, 404, cors);
    const { data: existing, error: existingError } = await adminClient.from("member_contacts")
      .select("id,is_favorite,group_label").eq("owner_member_id", memberId).eq("contact_member_id", contactId).maybeSingle();
    if (existingError) return jsonResponse({ error: "যোগাযোগ যাচাই করা যায়নি" }, 500, cors);
    if (existing) return jsonResponse({ success: true, already_exists: true, contact: existing }, 200, cors);
    const { data: saved, error } = await adminClient.from("member_contacts")
      .insert({ owner_member_id: memberId, contact_member_id: contactId })
      .select("id,contact_member_id,is_favorite,group_label,created_at,updated_at").single();
    if (error) return jsonResponse({ error: "যোগাযোগ তালিকায় যুক্ত করা যায়নি" }, 500, cors);
    return jsonResponse({ success: true, contact: saved }, 201, cors);
  }

  if (body.action === "member-contact-update") {
    const contactId = typeof body.member_id === "string" ? body.member_id.trim() : "";
    if (!contactId || contactId === memberId) return jsonResponse({ error: "সঠিক সদস্য নির্বাচন করুন" }, 400, cors);
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof body.is_favorite === "boolean") patch.is_favorite = body.is_favorite;
    if (typeof body.group_label === "string") {
      const group = body.group_label.trim();
      if (group.length > 40) return jsonResponse({ error: "বিভাগের নাম ৪০ অক্ষরের মধ্যে রাখুন" }, 400, cors);
      patch.group_label = group || null;
    }
    if (Object.keys(patch).length === 1) return jsonResponse({ error: "কোনো পরিবর্তন দেওয়া হয়নি" }, 400, cors);
    const { data, error } = await adminClient.from("member_contacts").update(patch)
      .eq("owner_member_id", memberId).eq("contact_member_id", contactId)
      .select("id,contact_member_id,is_favorite,group_label,created_at,updated_at").maybeSingle();
    if (error) return jsonResponse({ error: "যোগাযোগ আপডেট করা যায়নি" }, 500, cors);
    if (!data) return jsonResponse({ error: "যোগাযোগ তালিকায় সদস্যটি পাওয়া যায়নি" }, 404, cors);
    return jsonResponse({ success: true, contact: data }, 200, cors);
  }

  if (body.action === "member-contact-remove") {
    const contactId = typeof body.member_id === "string" ? body.member_id.trim() : "";
    if (!contactId || contactId === memberId) return jsonResponse({ error: "সঠিক সদস্য নির্বাচন করুন" }, 400, cors);
    const { data, error } = await adminClient.from("member_contacts").delete()
      .eq("owner_member_id", memberId).eq("contact_member_id", contactId)
      .select("id").maybeSingle();
    if (error) return jsonResponse({ error: "যোগাযোগ তালিকা থেকে সরানো যায়নি" }, 500, cors);
    if (!data) return jsonResponse({ error: "যোগাযোগ তালিকায় সদস্যটি পাওয়া যায়নি" }, 404, cors);
    return jsonResponse({ success: true }, 200, cors);
  }

  if (body.action === "member-chat-search") {
    const term = typeof body.query === "string" ? body.query.trim() : "";
    if (!term || term.length > 100) return jsonResponse({ error: "সদস্য আইডি বা মোবাইল নম্বর লিখুন" }, 400, cors);
    let query = adminClient.from("members").select("member_id,full_name,status").in("status", ["active", "approved"]).limit(5);
    const digits = term.replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d))).replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/\D/g, "");
    if (/^[A-Za-z0-9_-]{3,60}$/.test(term) && !/^\d+$/.test(term)) query = query.eq("member_id", term);
    else if (digits.length >= 10 && digits.length <= 14) query = query.ilike("mobile", "%" + digits.slice(-10));
    else return jsonResponse({ error: "সঠিক সদস্য আইডি অথবা পূর্ণ মোবাইল নম্বর দিন" }, 400, cors);
    const { data, error } = await query;
    if (error) return jsonResponse({ error: "সদস্য খুঁজে পাওয়া যায়নি" }, 500, cors);
    const results = (data || []).filter((row: any) => row.member_id !== memberId).map((row: any) => ({ member_id: row.member_id, full_name: row.full_name }));
    return jsonResponse({ members: results }, 200, cors);
  }

  if (body.action === "member-chat-open") {
    const otherId = typeof body.member_id === "string" ? body.member_id.trim() : "";
    if (!otherId || otherId === memberId) return jsonResponse({ error: "অন্য সদস্যের সঠিক আইডি দিন" }, 400, cors);
    const { data: other, error: otherError } = await adminClient.from("members")
      .select("member_id,full_name,status").eq("member_id", otherId).in("status", ["active", "approved"]).maybeSingle();
    if (otherError || !other) return jsonResponse({ error: "সক্রিয় সদস্য পাওয়া যায়নি" }, 404, cors);
    const pair = [memberId, otherId].sort();
    const { data: conversation, error } = await adminClient.from("member_chat_conversations")
      .upsert({ member_one_id: pair[0], member_two_id: pair[1], updated_at: new Date().toISOString(), is_active: true },
        { onConflict: "member_one_id,member_two_id" }).select("*").single();
    if (error) return jsonResponse({ error: "চ্যাট খোলা যায়নি" }, 500, cors);
    return jsonResponse({ conversation, other_member: { member_id: other.member_id, full_name: other.full_name } }, 200, cors);
  }

  if (body.action === "member-chat-list") {
    const { data: conversations, error } = await adminClient.from("member_chat_conversations")
      .select("*").or("member_one_id.eq." + memberId + ",member_two_id.eq." + memberId)
      .order("updated_at", { ascending: false }).limit(50);
    if (error) return jsonResponse({ error: "চ্যাট তালিকা লোড করা যায়নি" }, 500, cors);
    const ids = (conversations || []).map((row: any) => row.id);
    const otherIds = [...new Set((conversations || []).map((row: any) => row.member_one_id === memberId ? row.member_two_id : row.member_one_id))];
    const [{ data: others }, { data: messages }, unreadResults] = await Promise.all([
      otherIds.length ? adminClient.from("members").select("member_id,full_name").in("member_id", otherIds) : Promise.resolve({ data: [] }),
      ids.length ? adminClient.from("member_chat_messages").select("conversation_id,message,sender_member_id,created_at").in("conversation_id", ids).order("created_at", { ascending: false }).limit(200) : Promise.resolve({ data: [] }),
      Promise.all((conversations || []).map((row: any) => adminClient.from("member_chat_messages")
        .select("id", { count: "exact", head: true }).eq("conversation_id", row.id)
        .neq("sender_member_id", memberId).is("read_at", null)))
    ]);
    const names = new Map((others || []).map((m: any) => [m.member_id, m.full_name]));
    const last = new Map();
    for (const msg of (messages || [])) if (!last.has(msg.conversation_id)) last.set(msg.conversation_id, msg);
    const unreadCounts = new Map();
    (conversations || []).forEach((row: any, index: number) => unreadCounts.set(row.id, unreadResults[index]?.count || 0));
    return jsonResponse({ conversations: (conversations || []).map((row: any) => {
      const otherId = row.member_one_id === memberId ? row.member_two_id : row.member_one_id;
      return { ...row, other_member_id: otherId, other_member_name: names.get(otherId) || "", last_message: last.get(row.id) || null, unread_count: unreadCounts.get(row.id) || 0 };
    }) }, 200, cors);
  }

  if (body.action === "member-chat-messages") {
    const conversationId = Number(body.conversation_id);
    if (!Number.isInteger(conversationId) || conversationId <= 0) return jsonResponse({ error: "চ্যাট আইডি সঠিক নয়" }, 400, cors);
    const { data: conversation, error: convError } = await adminClient.from("member_chat_conversations")
      .select("*").eq("id", conversationId).or("member_one_id.eq." + memberId + ",member_two_id.eq." + memberId).maybeSingle();
    if (convError || !conversation) return jsonResponse({ error: "চ্যাট পাওয়া যায়নি" }, 404, cors);
    const { data, error } = await adminClient.from("member_chat_messages")
      .select("id,sender_member_id,message,created_at,read_at").eq("conversation_id", conversationId)
      .order("created_at", { ascending: true }).limit(300);
    if (error) return jsonResponse({ error: "বার্তা লোড করা যায়নি" }, 500, cors);
    await adminClient.from("member_chat_messages").update({ read_at: new Date().toISOString() })
      .eq("conversation_id", conversationId).neq("sender_member_id", memberId).is("read_at", null);
    return jsonResponse({ messages: data || [] }, 200, cors);
  }

  if (body.action === "member-chat-send") {
    const restriction = await getChatRestriction();
    if (restriction) return jsonResponse({ error: "আপনার চ্যাট সাময়িকভাবে বন্ধ রয়েছে", restriction }, 423, cors);
    const conversationId = Number(body.conversation_id);
    const message = typeof body.message === "string" ? body.message.trim().slice(0, 3000) : "";
    if (!Number.isInteger(conversationId) || conversationId <= 0 || !message) return jsonResponse({ error: "বার্তা লিখুন" }, 400, cors);
    const { data: conversation, error: convError } = await adminClient.from("member_chat_conversations")
      .select("id,member_one_id,member_two_id").eq("id", conversationId)
      .or("member_one_id.eq." + memberId + ",member_two_id.eq." + memberId).maybeSingle();
    if (convError || !conversation) return jsonResponse({ error: "চ্যাট পাওয়া যায়নি" }, 404, cors);
    const { count, error: rateError } = await adminClient.from("member_chat_messages")
      .select("id", { count: "exact", head: true }).eq("sender_member_id", memberId)
      .gte("created_at", new Date(Date.now() - 60000).toISOString());
    if (rateError) return jsonResponse({ error: "বার্তা পাঠানোর সীমা যাচাই করা যায়নি" }, 500, cors);
    if ((count || 0) >= 15) return jsonResponse({ error: "এক মিনিটে সর্বোচ্চ ১৫টি বার্তা পাঠানো যাবে" }, 429, cors);
    const { data: sent, error } = await adminClient.from("member_chat_messages")
      .insert({ conversation_id: conversationId, sender_member_id: memberId, message })
      .select("id,sender_member_id,message,created_at").single();
    if (error) return jsonResponse({ error: "বার্তা পাঠানো যায়নি" }, 500, cors);
    await adminClient.from("member_chat_conversations").update({ updated_at: new Date().toISOString() }).eq("id", conversationId);
    return jsonResponse({ success: true, message: sent }, 201, cors);
  }

  if (body.action === "member-chat-report") {
    const conversationId = Number(body.conversation_id);
    const reportedId = typeof body.reported_member_id === "string" ? body.reported_member_id.trim() : "";
    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 1000) : "";
    if (!Number.isInteger(conversationId) || !reportedId || reason.length < 3) return jsonResponse({ error: "রিপোর্টের কারণ লিখুন" }, 400, cors);
    const { data: conversation } = await adminClient.from("member_chat_conversations").select("id,member_one_id,member_two_id")
      .eq("id", conversationId).or("member_one_id.eq." + memberId + ",member_two_id.eq." + memberId).maybeSingle();
    if (!conversation || ![conversation.member_one_id, conversation.member_two_id].includes(reportedId) || reportedId === memberId) return jsonResponse({ error: "রিপোর্টের তথ্য সঠিক নয়" }, 403, cors);
    const { error } = await adminClient.from("member_chat_reports").insert({
      conversation_id: conversationId, reporter_member_id: memberId, reported_member_id: reportedId, reason
    });
    if (error) return jsonResponse({ error: "রিপোর্ট জমা দেওয়া যায়নি" }, 500, cors);
    return jsonResponse({ success: true }, 201, cors);
  }

  if (body.action === "support-ticket-create") {
    const category = typeof body.category === "string" ? body.category.trim() : "query";
    const subject = typeof body.subject === "string" ? body.subject.trim().slice(0, 120) : "";
    const message = typeof body.message === "string" ? body.message.trim().slice(0, 3000) : "";
    if (!["complaint", "suggestion", "query", "other"].includes(category) ||
        subject.length < 3 || message.length < 10) {
      return jsonResponse({ error: "বিষয় ও বিস্তারিত বার্তা সঠিকভাবে লিখুন (বার্তা কমপক্ষে ১০ অক্ষরের হতে হবে)" }, 400, cors);
    }
    const { data: ticket, error } = await adminClient
      .from("member_support_tickets")
      .insert({
        member_id: memberId,
        member_name: member.full_name,
        mobile: member.mobile,
        category,
        subject,
        message,
        status: "pending",
      })
      .select("id,category,subject,message,status,created_at")
      .single();
    if (error) {
      console.error("Support ticket submission failed:", error.message);
      return jsonResponse({ error: "সহায়তা আবেদন জমা দেওয়া যায়নি" }, 500, cors);
    }
    return jsonResponse({ success: true, ticket }, 201, cors);
  }

  if (body.action === "support-ticket-list") {
    const { data, error } = await adminClient
      .from("member_support_tickets")
      .select("id,category,subject,message,status,admin_reply,created_at,replied_at,updated_at")
      .eq("member_id", memberId)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) {
      console.error("Support ticket lookup failed:", error.message);
      return jsonResponse({ error: "সহায়তা আবেদনের ইতিহাস লোড করা যায়নি" }, 500, cors);
    }
    return jsonResponse({ tickets: data || [] }, 200, cors);
  }

  if (body.action === "member-notifications") {
    const [noticesResult, paymentsResult, withdrawalsResult, ticketsResult] = await Promise.all([
      adminClient.from("notices")
        .select("id,title,message,type,created_at,expires_at,target_audience")
        .eq("status", "active")
        .order("created_at", { ascending: false })
        .limit(20),
      adminClient.from("payments")
        .select("id,amount,month,year,approved_at,submitted_at,voucher_slip_no")
        .eq("member_id", memberId)
        .eq("status", "approved")
        .order("approved_at", { ascending: false })
        .limit(10),
      adminClient.from("withdrawals")
        .select("id,amount,type,fund_type,approved_at,requested_at")
        .eq("member_id", memberId)
        .eq("status", "approved")
        .order("approved_at", { ascending: false })
        .limit(10),
      adminClient.from("member_support_tickets")
        .select("id,subject,status,admin_reply,created_at,replied_at,updated_at")
        .eq("member_id", memberId)
        .not("admin_reply", "is", null)
        .order("updated_at", { ascending: false })
        .limit(10),
    ]);
    const failed = [noticesResult, paymentsResult, withdrawalsResult, ticketsResult].find(result => result.error);
    if (failed?.error) {
      console.error("Member notification lookup failed:", failed.error.message);
      return jsonResponse({ error: "নোটিফিকেশন লোড করা যায়নি" }, 500, cors);
    }
    const now = Date.now();
    const notices = (noticesResult.data || []).filter(notice => {
      if (notice.expires_at && new Date(notice.expires_at).getTime() < now) return false;
      if (!notice.target_audience || notice.target_audience === "all") return true;
      if (notice.target_audience === "active" && (member.status === "active" || member.status === "approved")) return true;
      if (notice.target_audience === "pending" && member.status === "pending") return true;
      return false;
    });
    return jsonResponse({
      notices,
      payments: paymentsResult.data || [],
      withdrawals: withdrawalsResult.data || [],
      support_updates: ticketsResult.data || [],
    }, 200, cors);
  }

  if (body.action === "transfer-recipient-lookup") {
    const rawQuery = typeof body.query === "string" ? body.query.trim() : "";
    const query = rawQuery
      .replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d)))
      .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
    if (!query || query.length > 100) {
      return jsonResponse({ error: "গ্রহীতার আইডি বা মোবাইল নম্বর সঠিকভাবে দিন" }, 400, cors);
    }

    const digits = query.replace(/\D/g, "");
    let receiver: any = null;
    const isPhone = /^[+\d\s()-]+$/.test(query) && digits.length >= 10 && digits.length <= 14;
    if (isPhone) {
      let national = digits;
      if (national.startsWith("00880")) national = "0" + national.slice(5);
      else if (national.startsWith("880")) national = "0" + national.slice(3);
      else if (national.length === 10 && national.startsWith("1")) national = "0" + national;
      if (!/^01[3-9]\d{8}$/.test(national)) {
        return jsonResponse({ error: "বাংলাদেশের সঠিক মোবাইল নম্বর দিন" }, 400, cors);
      }
      const lastTen = national.slice(-10);
      const variants = [...new Set([
        national, national.slice(1), "88" + national, "880" + national.slice(1),
        "+88" + national, "+880" + national.slice(1)
      ])];
      for (const candidate of variants) {
        const { data, error } = await adminClient
          .from("members")
          .select("member_id,full_name,mobile,member_term,monthly_savings,status,refer_code,join_date,approved_at")
          .eq("mobile", candidate)
          .in("status", ["active", "approved"])
          .limit(1)
          .maybeSingle();
        if (error) {
          console.error("Transfer recipient phone lookup failed:", error.message);
          return jsonResponse({ error: "গ্রহীতা খুঁজতে ডেটাবেজে সমস্যা হয়েছে" }, 500, cors);
        }
        if (data) { receiver = data; break; }
      }
      if (!receiver) {
        const { data, error } = await adminClient
          .from("members")
          .select("member_id,full_name,mobile,member_term,monthly_savings,status,refer_code,join_date,approved_at")
          .ilike("mobile", "%" + lastTen)
          .in("status", ["active", "approved"])
          .limit(10);
        if (error) {
          console.error("Transfer recipient fallback lookup failed:", error.message);
          return jsonResponse({ error: "গ্রহীতা খুঁজতে ডেটাবেজে সমস্যা হয়েছে" }, 500, cors);
        }
        receiver = (data || []).find((row: any) =>
          String(row.mobile || "").replace(/\D/g, "").endsWith(lastTen)
        ) || null;
      }
    } else {
      const { data, error } = await adminClient
        .from("members")
        .select("member_id,full_name,mobile,member_term,monthly_savings,status,refer_code,join_date,approved_at")
        .eq("member_id", query)
        .in("status", ["active", "approved"])
        .maybeSingle();
      if (error) {
        console.error("Transfer recipient ID lookup failed:", error.message);
        return jsonResponse({ error: "গ্রহীতা খুঁজতে ডেটাবেজে সমস্যা হয়েছে" }, 500, cors);
      }
      receiver = data;
    }

    if (!receiver) return jsonResponse({ error: "এই সদস্য পাওয়া যায়নি" }, 404, cors);
    if (receiver.member_id === memberId) {
      return jsonResponse({ error: "আপনি নিজেকে ট্রান্সফার করতে পারবেন না" }, 400, cors);
    }
    return jsonResponse({ receiver }, 200, cors);
  }

  if (body.action === "update-profile") {
    const requested = body.fields;
    if (!requested || typeof requested !== "object" || Array.isArray(requested)) {
      return jsonResponse({ error: "প্রোফাইল তথ্য সঠিক নয়" }, 400, cors);
    }

    const allowedFields = new Set([
      "date_of_birth", "birth_certificate_no", "voter_id_no", "education",
      "occupation", "email", "bkash_number", "nagad_number", "present_address",
      "permanent_address", "nominee_name", "nominee_relation", "nominee_mobile",
      "nominee_id_no", "nominee_address"
    ]);
    const entries = Object.entries(requested);
    if (entries.length < 1 || entries.length > allowedFields.size ||
        entries.some(([key, value]) => !allowedFields.has(key) ||
          typeof value !== "string" || !value.trim() || value.trim().length > 500)) {
      return jsonResponse({ error: "এক বা একাধিক প্রোফাইল ফিল্ড অবৈধ বা খালি" }, 400, cors);
    }

    const fields: Record<string, string> = {};
    for (const [key, rawValue] of entries) fields[key] = (rawValue as string).trim();
    if (fields.date_of_birth && !/^\d{4}-\d{2}-\d{2}$/.test(fields.date_of_birth)) {
      return jsonResponse({ error: "জন্মতারিখের ফরম্যাট সঠিক নয়" }, 400, cors);
    }
    if (fields.email && !/^[^\s@]+@[^\s@]+\\.[^\s@]+$/.test(fields.email)) {
      return jsonResponse({ error: "ইমেইল ঠিকানাটি সঠিক নয়" }, 400, cors);
    }

    const { data: currentProfile, error: profileReadError } = await adminClient
      .from("members")
      .select("*")
      .eq("member_id", memberId)
      .maybeSingle();

    if (profileReadError || !currentProfile) {
      console.error("Profile lookup failed:", profileReadError?.message || "Member missing");
      return jsonResponse({ error: "সদস্যের প্রোফাইল পাওয়া যায়নি" }, 404, cors);
    }

    const locked = Array.isArray(currentProfile.profile_locked_fields)
      ? currentProfile.profile_locked_fields : [];
    const rejected: string[] = [];
    for (const [field, value] of Object.entries(fields)) {
      const oldValue = currentProfile[field];
      if (locked.includes(field) || (oldValue !== null && oldValue !== undefined && String(oldValue).trim() !== "")) {
        rejected.push(field);
      }
    }
    if (rejected.length) {
      return jsonResponse({
        error: "কিছু তথ্য আগে থেকেই পূরণ বা লক করা আছে; সেগুলো পরিবর্তন করা যাবে না",
        blocked_fields: rejected
      }, 409, cors);
    }

    const { data: updatedProfile, error: profileUpdateError } = await adminClient
      .from("members")
      .update(fields)
      .eq("member_id", memberId)
      .select("member_id,full_name,date_of_birth,birth_certificate_no,voter_id_no,education,occupation,email,bkash_number,nagad_number,present_address,permanent_address,nominee_name,nominee_relation,nominee_mobile,nominee_id_no,nominee_address,profile_locked_fields,profile_updated,profile_updated_at")
      .maybeSingle();

    if (profileUpdateError) {
      console.error("Profile update failed:", profileUpdateError.message);
      return jsonResponse({ error: profileUpdateError.message || "প্রোফাইল সংরক্ষণ করা যায়নি" }, 400, cors);
    }
    if (!updatedProfile) return jsonResponse({ error: "কোনো তথ্য সংরক্ষণ হয়নি" }, 409, cors);

    const notSaved = Object.entries(fields).filter(([field, value]) =>
      String(updatedProfile[field] ?? "").trim() !== value
    );
    if (notSaved.length) {
      return jsonResponse({ error: "ডেটাবেজে সব তথ্য সংরক্ষণ নিশ্চিত করা যায়নি" }, 409, cors);
    }

    return jsonResponse({ success: true, profile: updatedProfile }, 200, cors);
  }

  if (body.action === "first-approved-deposit") {
    const { data, error } = await adminClient
      .from("payments")
      .select("approved_at")
      .eq("member_id", memberId)
      .eq("status", "approved")
      .eq("is_first_payment", true)
      .not("approved_at", "is", null)
      .order("approved_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (error) {
      console.error("First approved deposit lookup failed:", error.message);
      return jsonResponse({ error: "Could not verify first approved deposit" }, 500, cors);
    }
    if (!data?.approved_at) return jsonResponse({ error: "First approved deposit not found" }, 404, cors);
    return jsonResponse({ approved_at: data.approved_at }, 200, cors);
  }

  if (body.action === "payment-precheck") {
    const { data: pending, error: pendingError } = await adminClient
      .from("payments")
      .select("id,amount,submitted_at,month,year")
      .eq("member_id", memberId)
      .eq("status", "pending")
      .order("submitted_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const { count: approvedCount, error: approvedError } = await adminClient
      .from("payments")
      .select("id", { count: "exact", head: true })
      .eq("member_id", memberId)
      .eq("status", "approved");

    if (pendingError || approvedError) {
      console.error("Payment precheck failed:", pendingError?.message, approvedError?.message);
      return jsonResponse({ error: "Could not check payment status" }, 500, cors);
    }
    return jsonResponse({
      pending,
      approved_count: approvedCount || 0,
      current_initial_deposit: Number(member.current_initial_deposit) || 100,
      monthly_savings: Number(member.monthly_savings) || 500,
      member_type: member.member_type || null,
      member_term: Number(member.member_term) || 0,
    }, 200, cors);
  }

  if (body.action === "list-payments") {
    let query = adminClient
      .from("payments")
      .select(PAYMENT_COLUMNS)
      .eq("member_id", memberId)
      .order("submitted_at", { ascending: false });

    if (body.status === "approved") query = query.eq("status", "approved");
    if (typeof body.from === "string" && body.from) query = query.gte("submitted_at", body.from);
    if (typeof body.to === "string" && body.to) query = query.lte("submitted_at", body.to);
    if (typeof body.year === "string" || typeof body.year === "number") {
      query = query.eq("year", String(body.year));
    }

    const { data, error } = await query;
    if (error) {
      console.error("Member payment history lookup failed:", error.message);
      return jsonResponse({ error: "Could not load payment history" }, 500, cors);
    }
    return jsonResponse({ payments: data || [] }, 200, cors);
  }

  if (body.action === "get-payment-slip") {
    const paymentId = typeof body.payment_id === "string" ? body.payment_id : "";
    if (!paymentId) return jsonResponse({ error: "Payment ID required" }, 400, cors);

    const { data, error } = await adminClient
      .from("payments")
      .select(PAYMENT_COLUMNS)
      .eq("id", paymentId)
      .eq("member_id", memberId)
      .maybeSingle();

    if (error) {
      console.error("Payment slip lookup failed:", error.message);
      return jsonResponse({ error: "Could not load payment slip" }, 500, cors);
    }
    if (!data) return jsonResponse({ error: "Payment slip not found" }, 404, cors);
    return jsonResponse({ payment: data }, 200, cors);
  }

  if (body.action === "submit-payments") {
    const requested = Array.isArray(body.payments) ? body.payments : [];
    if (requested.length < 1 || requested.length > 12) {
      return jsonResponse({ error: "একবারে ১ থেকে ১২টি পেমেন্ট জমা দিন" }, 400, cors);
    }

    const { data: pending, error: pendingError } = await adminClient
      .from("payments")
      .select("id,amount,submitted_at,month,year")
      .eq("member_id", memberId)
      .eq("status", "pending")
      .order("submitted_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (pendingError) {
      console.error("Pending payment check failed:", pendingError.message);
      return jsonResponse({ error: "Could not check pending payment" }, 500, cors);
    }
    if (pending) {
      return jsonResponse({
        error: "আপনার একটি পেমেন্ট ইতিমধ্যে অনুমোদনের অপেক্ষায় আছে",
        pending,
      }, 409, cors);
    }

    const { count: approvedCount, error: approvedError } = await adminClient
      .from("payments")
      .select("id", { count: "exact", head: true })
      .eq("member_id", memberId)
      .eq("status", "approved");

    if (approvedError) {
      console.error("Approved payment check failed:", approvedError.message);
      return jsonResponse({ error: "Could not verify previous payments" }, 500, cors);
    }

    const allowedMethods = new Set(["bKash", "Nagad", "Rocket", "CellFin", "bank", "cash"]);
    const generatedBatchSlip = `TUK${String(crypto.getRandomValues(new Uint32Array(1))[0] % 100000000).padStart(8, "0")}`;
    const rows: Record<string, unknown>[] = [];
    for (const item of requested) {
      if (!item || typeof item !== "object") return jsonResponse({ error: "Invalid payment details" }, 400, cors);
      const amount = Number(item.amount);
      const method = typeof item.payment_method === "string" ? item.payment_method : "";
      if (!Number.isFinite(amount) || amount <= 0 || !allowedMethods.has(method)) {
        return jsonResponse({ error: "পেমেন্টের পরিমাণ বা মাধ্যম সঠিক নয়" }, 400, cors);
      }
      if (!item.year || !String(item.year).trim()) {
        return jsonResponse({ error: "পেমেন্টের সাল নির্বাচন করুন" }, 400, cors);
      }
      if (["bKash", "Nagad", "Rocket"].includes(method) &&
          (!String(item.sender_mobile || "").trim() || !String(item.transaction_id || "").trim())) {
        return jsonResponse({ error: "সেন্ডার নম্বর ও ট্রানজেকশন আইডি প্রয়োজন" }, 400, cors);
      }

      const isCurrentMember = String(member.member_type || "").toLowerCase() === "current" ||
        Number(member.member_term) === 0;
      const isFirstPayment = isCurrentMember && (approvedCount || 0) === 0 && rows.length === 0;
      if (isCurrentMember && isFirstPayment &&
          amount < (Number(member.current_initial_deposit) || 100)) {
        return jsonResponse({
          error: `প্রথম জমায় কমপক্ষে ৳${Number(member.current_initial_deposit) || 100} দিতে হবে`,
        }, 400, cors);
      }
      if (isCurrentMember && !isFirstPayment && amount < 100) {
        return jsonResponse({ error: "পরবর্তী জমার পরিমাণ কমপক্ষে ৳১০০ হতে হবে" }, 400, cors);
      }

      const requestedSlip = typeof item.voucher_slip_no === "string" ? item.voucher_slip_no.trim() : "";
      if (requestedSlip && !/^TUK\d{8}$/.test(requestedSlip)) {
        return jsonResponse({ error: "স্লিপ নম্বরের ফরম্যাট সঠিক নয়" }, 400, cors);
      }
      const row: Record<string, unknown> = {
        member_id: memberId,
        member_name: member.full_name,
        mobile: member.mobile,
        member_type: member.member_type || (Number(member.member_term) === 0 ? "current" : "term"),
        month: String(item.month || (isFirstPayment ? "প্রথম জমা" : "কারেন্ট জমা")),
        year: String(item.year),
        amount,
        payment_method: method,
        sender_mobile: item.sender_mobile ? String(item.sender_mobile).trim() : null,
        transaction_id: item.transaction_id ? String(item.transaction_id).trim() : null,
        status: "pending",
        submitted_at: new Date().toISOString(),
        voucher_slip_no: requestedSlip || generatedBatchSlip,
        verification_code: typeof item.verification_code === "string" ? item.verification_code : null,
        receipt_hash: typeof item.receipt_hash === "string" ? item.receipt_hash : null,
        note: typeof item.note === "string" && item.note.trim() ? item.note.trim() : null,
        branch_id: member.branch_id || null,
        member_branch_name: null,
        is_first_payment: isFirstPayment,
      };

      for (const key of ["bank_name", "branch_name", "account_number", "account_name", "bank_phone",
        "receiver_id", "receiver_name", "receiver_mobile"]) {
        if (typeof item[key] === "string" && item[key].trim()) row[key] = item[key].trim();
      }
      rows.push(row);
    }

    if (member.branch_id) {
      const { data: branchData } = await adminClient.from("branches")
        .select("branch_name,branch_code").eq("id", member.branch_id).maybeSingle();
      if (branchData) {
        const branchName = String(branchData.branch_name || "") +
          (branchData.branch_code ? " (" + branchData.branch_code + ")" : "");
        rows.forEach((row) => { row.member_branch_name = branchName; });
      }
    }

    // Atomic database guard across dashboard and public savings-form submissions.
    const { data, error } = await adminClient.rpc("submit_member_savings_payments", {
      p_member_id: memberId,
      p_rows: rows,
    });

    if (error) {
      console.error("Member payment insert/guard failed:", error.message);
      const message = error.message?.includes("PENDING_SAVINGS_EXISTS")
        ? "আপনার একটি সঞ্চয় জমার অনুরোধ ইতোমধ্যে অনুমোদনের অপেক্ষায় রয়েছে"
        : error.code === "23505"
          ? "এই স্লিপ নম্বরটি আগে ব্যবহৃত হয়েছে। পেজ রিফ্রেশ করে আবার চেষ্টা করুন"
          : (error.message || "পেমেন্ট জমা দিতে ব্যর্থ হয়েছে");
      return jsonResponse({ error: message }, 409, cors);
    }
    const safePayments = (data || []).map((row: Record<string, unknown>) => {
      const safe: Record<string, unknown> = {};
      for (const column of PAYMENT_COLUMNS.split(",")) safe[column] = row[column];
      return safe;
    });
    return jsonResponse({ success: true, payments: safePayments }, 201, cors);
  }


  // Book orders: all reads are scoped to the signed-in member on the server.
  if (body.action === "list-book-orders") {
    const requestedOrderId = typeof body.order_id === "string" ? body.order_id.trim() : "";
    let query = adminClient
      .from("book_orders")
      .select("id,order_id,member_id,student_name,class,books,total_price,down_payment,down_payment_paid,installment_months,monthly_payment,submitted_at,total_paid,remaining,payment_status,delivery_method,delivery_charge,delivery_info")
      .eq("member_id", memberId)
      .order("submitted_at", { ascending: false });
    if (requestedOrderId) query = query.eq("order_id", requestedOrderId);
    const { data, error } = await query;
    if (error) {
      console.error("Member book-order lookup failed:", error.message);
      return jsonResponse({ error: "অর্ডার তথ্য লোড করা যায়নি" }, 500, cors);
    }
    return jsonResponse({ orders: data || [] }, 200, cors);
  }

  if (body.action === "list-book-installments") {
    const orderId = typeof body.order_id === "string" ? body.order_id.trim() : "";
    if (!orderId) return jsonResponse({ error: "অর্ডার আইডি প্রয়োজন" }, 400, cors);
    const { data: ownedOrder, error: ownedOrderError } = await adminClient
      .from("book_orders")
      .select("order_id")
      .eq("order_id", orderId)
      .eq("member_id", memberId)
      .maybeSingle();
    if (ownedOrderError) {
      console.error("Book-order ownership check failed:", ownedOrderError.message);
      return jsonResponse({ error: "অর্ডার যাচাই করা যায়নি" }, 500, cors);
    }
    if (!ownedOrder) return jsonResponse({ error: "এই অর্ডারটি আপনার অ্যাকাউন্টের নয়" }, 403, cors);
    const { data, error } = await adminClient
      .from("book_installments")
      .select("id,order_id,installment_no,amount,due_date,paid,paid_at,late_fee_amount,late_fee_applied,payment_id")
      .eq("order_id", orderId)
      .order("installment_no", { ascending: true });
    if (error) {
      console.error("Book-installment lookup failed:", error.message);
      return jsonResponse({ error: "কিস্তির তথ্য লোড করা যায়নি" }, 500, cors);
    }
    const { data: approvedPayments, error: approvedPaymentsError } = await adminClient
      .from("book_payments")
      .select("amount,payment_type,installment_no,late_fee,is_late,status")
      .eq("order_id", orderId)
      .eq("status", "approved");
    if (approvedPaymentsError) {
      console.error("Approved book-payment lookup failed:", approvedPaymentsError.message);
      return jsonResponse({ error: "অনুমোদিত পেমেন্টের হিসাব লোড করা যায়নি" }, 500, cors);
    }
    return jsonResponse({ installments: data || [], approved_payments: approvedPayments || [] }, 200, cors);
  }

  if (body.action === "submit-book-payment") {
    const orderId = typeof body.order_id === "string" ? body.order_id.trim() : "";
    const paymentType = body.payment_type === "down_payment" ? "down_payment" :
      body.payment_type === "installment" ? "installment" : "";
    const method = typeof body.payment_method === "string" ? body.payment_method : "";
    const installmentNo = Number(body.installment_no);
    const details = body.payment_details && typeof body.payment_details === "object" &&
      !Array.isArray(body.payment_details) ? body.payment_details as Record<string, unknown> : {};
    const allowedMethods = new Set(["bKash", "Nagad", "Rocket", "bank", "cash"]);
    if (!orderId || !paymentType || !allowedMethods.has(method)) {
      return jsonResponse({ error: "পেমেন্টের তথ্য সঠিক নয়" }, 400, cors);
    }

    const { data: order, error: orderError } = await adminClient
      .from("book_orders")
      .select("order_id,member_id,total_price,down_payment,down_payment_paid,monthly_payment,installment_months")
      .eq("order_id", orderId)
      .eq("member_id", memberId)
      .maybeSingle();
    if (orderError) {
      console.error("Book-payment order lookup failed:", orderError.message);
      return jsonResponse({ error: "অর্ডার যাচাই করা যায়নি" }, 500, cors);
    }
    if (!order) return jsonResponse({ error: "এই অর্ডারটি আপনার অ্যাকাউন্টের নয়" }, 403, cors);

    if (["bKash", "Nagad", "Rocket"].includes(method) &&
        (!String(details.sender_mobile || "").trim() || !String(details.transaction_id || "").trim())) {
      return jsonResponse({ error: "সেন্ডার নম্বর ও ট্রানজেকশন আইডি প্রয়োজন" }, 400, cors);
    }
    if (method === "bank" && ["bank_name", "branch_name", "account_number", "account_name"]
      .some((key) => !String(details[key] || "").trim())) {
      return jsonResponse({ error: "ব্যাংকের সকল তথ্য পূরণ করুন" }, 400, cors);
    }
    if (method === "cash" && ["receiver_name", "receiver_id", "receiver_mobile"]
      .some((key) => !String(details[key] || "").trim())) {
      return jsonResponse({ error: "ক্যাশ পেমেন্টের গ্রহীতার সকল তথ্য দিন" }, 400, cors);
    }

    let expectedAmount = 0;
    let lateFee = 0;
    let isLate = false;
    if (paymentType === "down_payment") {
      const downPaymentRequired = Number(order.down_payment || Math.round(Number(order.total_price || 0) / 3));
      const { data: downPayments, error: downPaymentError } = await adminClient
        .from("book_payments").select("amount").eq("order_id", orderId)
        .eq("payment_type", "down_payment").eq("status", "approved");
      if (downPaymentError) return jsonResponse({ error: "ডাউন পেমেন্টের আগের হিসাব যাচাই করা যায়নি" }, 500, cors);
      const alreadyPaid = (downPayments || []).reduce((sum, row) => sum + Number(row.amount || 0), 0);
      expectedAmount = Math.max(0, Math.round((downPaymentRequired - alreadyPaid) * 100) / 100);
      if (expectedAmount <= 0.009) return jsonResponse({ error: "ডাউন পেমেন্ট ইতিমধ্যে সম্পূর্ণ পরিশোধিত" }, 409, cors);
    } else {
      if (!Number.isInteger(installmentNo) || installmentNo < 1 ||
          installmentNo > Number(order.installment_months || 0)) {
        return jsonResponse({ error: "কিস্তি নম্বর সঠিক নয়" }, 400, cors);
      }
      const { data: installment, error: installmentError } = await adminClient
        .from("book_installments")
        .select("installment_no,amount,due_date,paid")
        .eq("order_id", orderId)
        .eq("installment_no", installmentNo)
        .maybeSingle();
      if (installmentError) {
        console.error("Installment validation failed:", installmentError.message);
        return jsonResponse({ error: "কিস্তি যাচাই করা যায়নি" }, 500, cors);
      }
      if (!installment || installment.paid) {
        return jsonResponse({ error: "কিস্তিটি পাওয়া যায়নি অথবা ইতিমধ্যে পরিশোধিত" }, 409, cors);
      }
      const { data: installmentPayments, error: installmentPaymentsError } = await adminClient
        .from("book_payments").select("amount").eq("order_id", orderId)
        .eq("payment_type", "installment").eq("installment_no", installmentNo).eq("status", "approved");
      if (installmentPaymentsError) return jsonResponse({ error: "কিস্তির পূর্বের আদায় যাচাই করা যায়নি" }, 500, cors);
      const alreadyPaid = (installmentPayments || []).reduce((sum, row) => sum + Number(row.amount || 0), 0);
      const installmentBalance = Math.max(0, Math.round((Number(installment.amount || order.monthly_payment || 0) - alreadyPaid) * 100) / 100);
      if (installmentBalance <= 0.009) return jsonResponse({ error: "এই কিস্তি ইতিমধ্যে সম্পূর্ণ পরিশোধিত" }, 409, cors);
      expectedAmount = installmentBalance;
      if (installment.due_date) {
        const due = new Date(String(installment.due_date) + "T00:00:00Z").getTime();
        const now = Date.now();
        if (now > due) {
          const overdueMonths = Math.floor((now - due) / (30 * 24 * 60 * 60 * 1000));
          if (overdueMonths > 0) {
            lateFee = Math.round(installmentBalance * 0.02 * overdueMonths);
            isLate = true;
          }
        }
      }
      expectedAmount += lateFee;
    }

    if (!Number.isFinite(expectedAmount) || expectedAmount <= 0) {
      return jsonResponse({ error: "পরিশোধযোগ্য পরিমাণ নির্ধারণ করা যায়নি" }, 400, cors);
    }
    const submittedAmount = Number(body.amount);
    if (!Number.isFinite(submittedAmount) || Math.abs(submittedAmount - expectedAmount) > 0.01) {
      return jsonResponse({ error: "সার্ভার নির্ধারিত পরিশোধযোগ্য পরিমাণের সঙ্গে মিল নেই। পেজটি রিফ্রেশ করে আবার চেষ্টা করুন।" }, 409, cors);
    }

    let duplicateQuery = adminClient
      .from("book_payments")
      .select("id,status")
      .eq("order_id", orderId)
      .eq("payment_type", paymentType)
      .eq("status", "pending");
    if (paymentType === "installment") duplicateQuery = duplicateQuery.eq("installment_no", installmentNo);
    const { data: duplicates, error: duplicateError } = await duplicateQuery.limit(1);
    if (duplicateError) {
      console.error("Duplicate book-payment check failed:", duplicateError.message);
      return jsonResponse({ error: "আগের পেমেন্ট যাচাই করা যায়নি" }, 500, cors);
    }
    if (duplicates?.length) {
      return jsonResponse({ error: "এই পেমেন্টটি ইতিমধ্যে জমা হয়েছে বা অনুমোদনের অপেক্ষায় আছে" }, 409, cors);
    }

    const slipNumber = `BK${Date.now()}${crypto.randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase()}`;
    const row: Record<string, unknown> = {
      order_id: orderId,
      member_id: memberId,
      amount: expectedAmount,
      payment_method: method,
      payment_type: paymentType,
      slip_number: slipNumber,
      payment_date: new Date().toISOString(),
      status: "pending",
      installment_no: paymentType === "installment" ? installmentNo : null,
      is_late: isLate,
      late_fee: lateFee,
      note: typeof body.note === "string" ? body.note.trim().slice(0, 500) : null,
    };
    const optionalFields = ["sender_mobile", "transaction_id", "bank_name", "branch_name",
      "account_number", "account_name", "receiver_name", "receiver_id", "receiver_mobile"];
    for (const key of optionalFields) {
      if (typeof details[key] === "string" && String(details[key]).trim()) {
        row[key] = String(details[key]).trim().slice(0, 200);
      }
    }
    const { data: payment, error: insertError } = await adminClient
      .from("book_payments")
      .insert(row)
      .select("id,order_id,member_id,amount,payment_method,payment_type,slip_number,payment_date,status,installment_no,is_late,late_fee")
      .single();
    if (insertError) {
      console.error("Book-payment submission failed:", insertError.message);
      return jsonResponse({ error: "পেমেন্ট জমা দেওয়া যায়নি" }, 400, cors);
    }
    return jsonResponse({ success: true, payment }, 201, cors);
  }

  return jsonResponse({ error: "Unsupported action" }, 400, cors);
});
