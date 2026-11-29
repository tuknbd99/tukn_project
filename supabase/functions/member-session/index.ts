// Supabase Edge Function: member-session
// Issues a short-lived signed member token after validating credentials via login_member.
// Uses the service role only inside this server-side function; never expose it to the browser.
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

async function issueToken(memberId: string, passwordChangedAt: string, secret: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = encodeJson({ alg: "HS256", typ: "JWT" });
  const payload = encodeJson({
    sub: memberId,
    aud: "tuknbd-member",
    pca: passwordChangedAt,
    iat: now,
    exp: now + 12 * 60 * 60,
  });
  const unsigned = header + "." + payload;
  const key = await getSigningKey(secret, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(unsigned));
  return unsigned + "." + base64UrlEncode(new Uint8Array(signature));
}

async function verifyToken(token: string, secret: string): Promise<{ memberId: string; passwordChangedAt: string } | null> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(new TextDecoder().decode(base64UrlDecode(parts[0])));
    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(parts[1])));
    if (header.alg !== "HS256" || payload.aud !== "tuknbd-member" ||
        typeof payload.sub !== "string" || !payload.sub ||
        typeof payload.pca !== "string" ||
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
    return valid ? { memberId: payload.sub, passwordChangedAt: payload.pca } : null;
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

    const { data: passwordState, error: passwordStateError } = await adminClient
      .from("members")
      .select("password_changed_at")
      .eq("member_id", member.member_id)
      .maybeSingle();
    if (passwordStateError || !passwordState?.password_changed_at) {
      console.error("Member password state lookup failed:", passwordStateError?.message);
      return jsonResponse({ error: "Could not establish secure member session" }, 500, cors);
    }
    const token = await issueToken(String(member.member_id), String(passwordState.password_changed_at), signingSecret);
    return jsonResponse({ token, expires_in: 43200 }, 200, cors);
  }

  if (body.action === "first-approved-deposit" || body.action === "change-password") {
    const token = req.headers.get("x-member-session") || "";
    const session = await verifyToken(token, signingSecret);
    if (!session) return jsonResponse({ error: "Member session is invalid or expired" }, 401, cors);

    const { data: passwordState, error: stateError } = await adminClient
      .from("members")
      .select("password_changed_at")
      .eq("member_id", session.memberId)
      .maybeSingle();
    if (stateError || !passwordState || String(passwordState.password_changed_at) !== session.passwordChangedAt) {
      return jsonResponse({ error: "Member session was revoked; please sign in again" }, 401, cors);
    }

    if (body.action === "change-password") {
      const oldPassword = typeof body.old_password === "string" ? body.old_password : "";
      const newPassword = typeof body.new_password === "string" ? body.new_password : "";
      if (newPassword.length < 8) return jsonResponse({ error: "নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে" }, 400, cors);
      const { data: changed, error: changeError } = await adminClient.rpc("change_member_password", {
        input_member_id: session.memberId,
        input_old_password: oldPassword,
        input_new_password: newPassword,
      });
      if (changeError) {
        console.error("Member password change failed:", changeError.message);
        return jsonResponse({ error: "পাসওয়ার্ড পরিবর্তন করা যায়নি" }, 500, cors);
      }
      if (changed !== true) return jsonResponse({ error: "বর্তমান পাসওয়ার্ড সঠিক নয়" }, 400, cors);
      return jsonResponse({ success: true, sessions_revoked: true }, 200, cors);
    }

    const { data, error } = await adminClient
      .from("payments")
      .select("approved_at")
      .eq("member_id", session.memberId)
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

  return jsonResponse({ error: "Unsupported action" }, 400, cors);
});
