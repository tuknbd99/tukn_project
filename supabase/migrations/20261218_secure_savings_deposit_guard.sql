-- Prevent more than one pending savings deposit per member across all member-facing channels.
-- Called only by the member-session Edge Function using the service-role key.
CREATE OR REPLACE FUNCTION public.submit_member_savings_payments(
  p_member_id text,
  p_rows jsonb
)
RETURNS SETOF public.payments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
  IF p_member_id IS NULL OR btrim(p_member_id) = '' THEN
    RAISE EXCEPTION 'INVALID_MEMBER_ID';
  END IF;

  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array'
     OR jsonb_array_length(p_rows) < 1 OR jsonb_array_length(p_rows) > 12 THEN
    RAISE EXCEPTION 'INVALID_PAYMENT_ROWS';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_member_id, 0));

  IF EXISTS (
    SELECT 1 FROM public.payments p
    WHERE p.member_id = p_member_id AND p.status = 'pending'
  ) THEN
    RAISE EXCEPTION 'PENDING_SAVINGS_EXISTS';
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_rows) AS item
    WHERE item->>'member_id' IS DISTINCT FROM p_member_id
  ) THEN
    RAISE EXCEPTION 'PAYMENT_MEMBER_MISMATCH';
  END IF;

  RETURN QUERY
  INSERT INTO public.payments (
    member_id, member_name, mobile, member_type, month, year, amount,
    payment_method, sender_mobile, transaction_id, status, submitted_at,
    voucher_slip_no, verification_code, receipt_hash, note, branch_id,
    member_branch_name, is_first_payment, bank_name, branch_name,
    account_number, account_name, bank_phone, receiver_id, receiver_name,
    receiver_mobile
  )
  SELECT
    r.member_id, r.member_name, r.mobile, r.member_type, r.month, r.year,
    r.amount, r.payment_method, r.sender_mobile, r.transaction_id, r.status,
    r.submitted_at, r.voucher_slip_no, r.verification_code, r.receipt_hash,
    r.note, r.branch_id, r.member_branch_name, r.is_first_payment,
    r.bank_name, r.branch_name, r.account_number, r.account_name,
    r.bank_phone, r.receiver_id, r.receiver_name, r.receiver_mobile
  FROM jsonb_populate_recordset(NULL::public.payments, p_rows) AS r
  RETURNING *;
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_member_savings_payments(text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.submit_member_savings_payments(text, jsonb) FROM anon;
REVOKE ALL ON FUNCTION public.submit_member_savings_payments(text, jsonb) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.submit_member_savings_payments(text, jsonb) TO service_role;
