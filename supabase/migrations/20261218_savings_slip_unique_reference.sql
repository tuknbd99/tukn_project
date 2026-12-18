-- Keep savings voucher references unique per accounting month.
-- A single voucher may intentionally cover multiple months, so month/year are part of the key.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.payments
    WHERE voucher_slip_no IS NOT NULL
      AND btrim(voucher_slip_no) <> ''
    GROUP BY voucher_slip_no, year, month
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION
      'Duplicate savings voucher references already exist for the same year/month. Review payments before applying this migration.';
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_voucher_slip_month_year
ON public.payments (voucher_slip_no, year, month)
WHERE voucher_slip_no IS NOT NULL
  AND btrim(voucher_slip_no) <> '';
