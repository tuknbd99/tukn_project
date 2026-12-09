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

  // Every action below requires a valid server-signed member token.
  const token = req.headers.get("x-member-session") || "";
  const memberId = await verifyToken(token, signingSecret);
  if (!memberId) return jsonResponse({ error: "Member session is invalid or expired" }, 401, cors);

  const { data: member, error: memberError } = await adminClient
    .from("members")
    .select("member_id,full_name,mobile,status,member_type,member_term,monthly_savings,current_initial_deposit")
    .eq("member_id", memberId)
    .maybeSingle();

  if (memberError) {
    console.error("Member lookup failed:", memberError.message);
    return jsonResponse({ error: "Could not verify member" }, 500, cors);
  }
  if (!member || (member.status !== "active" && member.status !== "approved")) {
    return jsonResponse({ error: "Member is not active" }, 403, cors);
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
    if (fields.date_of_birth && !/^\\d{4}-\\d{2}-\\d{2}$/.test(fields.date_of_birth)) {
      return jsonResponse({ error: "জন্মতারিখের ফরম্যাট সঠিক নয়" }, 400, cors);
    }
    if (fields.email && !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(fields.email)) {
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

    const allowedMethods = new Set(["bKash", "Nagad", "Rocket", "bank", "cash"]);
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

      const slip = `TUK${Date.now().toString().slice(-6)}${crypto.randomUUID().replace(/-/g, "").slice(0, 3).toUpperCase()}`;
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
        voucher_slip_no: slip,
        is_first_payment: isFirstPayment,
      };

      for (const key of ["bank_name", "branch_name", "account_number", "account_name", "bank_phone",
        "receiver_id", "receiver_name", "receiver_mobile"]) {
        if (typeof item[key] === "string" && item[key].trim()) row[key] = item[key].trim();
      }
      rows.push(row);
    }

    const { data, error } = await adminClient
      .from("payments")
      .insert(rows)
      .select(PAYMENT_COLUMNS);

    if (error) {
      console.error("Member payment insert failed:", error.message);
      return jsonResponse({ error: error.message || "পেমেন্ট জমা দিতে ব্যর্থ হয়েছে" }, 400, cors);
    }
    return jsonResponse({ success: true, payments: data || [] }, 201, cors);
  }

  return jsonResponse({ error: "Unsupported action" }, 400, cors);
});
