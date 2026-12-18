// TUKNBD Telegram notification endpoint for Supabase Database Webhooks.
// Required Supabase Edge Function secrets:
// TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, TELEGRAM_WEBHOOK_SECRET
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-telegram-webhook-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const ALLOWED_TABLES = new Set([
  "members",
  "payments",
  "loan_applications",
  "loan_payments",
  "complaints",
  "madrasa_registrations",
  "applications",
  "deposits",
  "withdrawals",
  "dividend_requests",
  "dividends",
  "profit_distributions",
]);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function firstValue(record: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (value !== null && value !== undefined && String(value).trim() !== "") {
      return String(value).trim();
    }
  }
  return "";
}

function eventLabel(type: string): string {
  if (type === "INSERT") return "নতুন আবেদন/এন্ট্রি";
  if (type === "UPDATE") return "তথ্য আপডেট / সিদ্ধান্ত";
  if (type === "DELETE") return "রেকর্ড মুছে ফেলা";
  return type || "ডেটাবেজ ইভেন্ট";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const token = Deno.env.get("TELEGRAM_BOT_TOKEN") || "";
  const chatId = Deno.env.get("TELEGRAM_CHAT_ID") || "";
  const webhookSecret = Deno.env.get("TELEGRAM_WEBHOOK_SECRET") || "";
  if (!token || !chatId || !webhookSecret) {
    return json({ error: "Telegram notification secrets are not configured" }, 500);
  }

  const suppliedSecret = req.headers.get("x-telegram-webhook-secret") || "";
  if (suppliedSecret !== webhookSecret) return json({ error: "Unauthorized" }, 401);

  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch {
    return json({ error: "Invalid JSON payload" }, 400);
  }

  const table = String(payload.table || "");
  const eventType = String(payload.type || payload.eventType || "").toUpperCase();
  if (!ALLOWED_TABLES.has(table)) return json({ ok: true, ignored: true, reason: "table_not_allowed" });

  const record = (payload.record && typeof payload.record === "object"
    ? payload.record
    : payload.new && typeof payload.new === "object"
      ? payload.new
      : {}) as Record<string, unknown>;
  const oldRecord = (payload.old_record && typeof payload.old_record === "object"
    ? payload.old_record
    : payload.old && typeof payload.old === "object"
      ? payload.old
      : {}) as Record<string, unknown>;

  const name = firstValue(record, ["member_name", "full_name", "applicant_name", "name"]) ||
    firstValue(oldRecord, ["member_name", "full_name", "applicant_name", "name"]);
  const reference = firstValue(record, ["member_id", "application_id", "order_id", "id"]) ||
    firstValue(oldRecord, ["member_id", "application_id", "order_id", "id"]);
  const amount = firstValue(record, ["amount", "requested_amount", "total_amount"]);
  const status = firstValue(record, ["status", "application_status"]);
  const month = firstValue(record, ["month"]);
  const year = firstValue(record, ["year"]);
  const method = firstValue(record, ["payment_method", "method"]);
  const subject = firstValue(record, ["subject", "title", "reason", "note"]);

  const lines = [
    "<b>🔔 TUKNBD প্রশাসনিক নোটিফিকেশন</b>",
    "<b>ইভেন্ট:</b> " + escapeHtml(eventLabel(eventType)),
    "<b>টেবিল:</b> " + escapeHtml(table),
  ];
  if (name) lines.push("<b>নাম:</b> " + escapeHtml(name));
  if (reference) lines.push("<b>রেফারেন্স:</b> " + escapeHtml(reference));
  if (amount) lines.push("<b>পরিমাণ:</b> ৳" + escapeHtml(amount));
  if (month || year) lines.push("<b>সময়কাল:</b> " + escapeHtml([month, year].filter(Boolean).join(" ")));
  if (method) lines.push("<b>মাধ্যম:</b> " + escapeHtml(method));
  if (status) lines.push("<b>স্ট্যাটাস:</b> " + escapeHtml(status));
  if (subject) lines.push("<b>বিবরণ:</b> " + escapeHtml(subject));
  lines.push("", "<i>স্বয়ংক্রিয় বার্তা — TUKNBD</i>");

  const telegramResponse = await fetch("https://api.telegram.org/bot" + token + "/sendMessage", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text: lines.join("\n"),
      parse_mode: "HTML",
      disable_web_page_preview: true,
    }),
  });

  const telegramResult = await telegramResponse.json().catch(() => ({}));
  if (!telegramResponse.ok || telegramResult.ok !== true) {
    console.error("Telegram sendMessage failed:", telegramResult);
    return json({ error: "Telegram delivery failed" }, 502);
  }

  return json({ ok: true, delivered: true });
});
