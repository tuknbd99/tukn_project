-- TUKNBD member password security migration
-- Apply ONLY after reviewing the matching application changes in this branch.
-- Existing plaintext passwords are migrated lazily at successful login; no bulk reset occurs.

ALTER TABLE public.members
  ADD COLUMN IF NOT EXISTS password_changed_at timestamptz NOT NULL DEFAULT now();

CREATE OR REPLACE FUNCTION public.login_member(input_username text, input_password text)
RETURNS TABLE(
  id bigint,
  member_id text,
  full_name text,
  mobile text,
  email text,
  member_type text,
  member_term integer,
  monthly_savings numeric,
  refer_code text,
  user_uuid uuid,
  status text,
  join_date timestamptz,
  profile_image text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $function$
DECLARE
  v_member public.members%ROWTYPE;
BEGIN
  IF COALESCE(trim(input_username), '') = '' OR COALESCE(input_password, '') = '' THEN
    RETURN;
  END IF;

  SELECT m.* INTO v_member
  FROM public.members AS m
  WHERE m.mobile = trim(input_username)
     OR m.member_id = trim(input_username)
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND OR v_member.password IS NULL THEN
    RETURN;
  END IF;

  -- Verify bcrypt hashes; transparently upgrade legacy plaintext only after a
  -- successful comparison. No password/hash is included in the return value.
  IF left(v_member.password, 4) IN ('$2a$', '$2b$', '$2y$') THEN
    IF crypt(input_password, v_member.password) <> v_member.password THEN
      RETURN;
    END IF;
  ELSE
    IF v_member.password <> input_password THEN
      RETURN;
    END IF;

    UPDATE public.members
       SET password = crypt(input_password, gen_salt('bf', 12))
     WHERE id = v_member.id;
  END IF;

  RETURN QUERY
  SELECT m.id, m.member_id, m.full_name, m.mobile, m.email,
         m.member_type, m.member_term, m.monthly_savings,
         m.refer_code, m.user_uuid, m.status, m.join_date, m.profile_image
  FROM public.members AS m
  WHERE m.id = v_member.id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.change_member_password(
  input_member_id text,
  input_old_password text,
  input_new_password text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $function$
DECLARE
  v_member public.members%ROWTYPE;
BEGIN
  IF COALESCE(trim(input_member_id), '') = ''
     OR COALESCE(input_old_password, '') = ''
     OR length(COALESCE(input_new_password, '')) < 8 THEN
    RETURN false;
  END IF;

  SELECT m.* INTO v_member
  FROM public.members AS m
  WHERE m.member_id = trim(input_member_id)
  FOR UPDATE;

  IF NOT FOUND OR v_member.password IS NULL THEN
    RETURN false;
  END IF;

  IF left(v_member.password, 4) IN ('$2a$', '$2b$', '$2y$') THEN
    IF crypt(input_old_password, v_member.password) <> v_member.password THEN
      RETURN false;
    END IF;
  ELSIF v_member.password <> input_old_password THEN
    RETURN false;
  END IF;

  UPDATE public.members
     SET password = crypt(input_new_password, gen_salt('bf', 12)),
         password_changed_at = now()
   WHERE id = v_member.id;

  RETURN true;
END;
$function$;

-- Only the server-side Edge Function may change a password.
REVOKE ALL ON FUNCTION public.change_member_password(text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.change_member_password(text, text, text)
  TO service_role;

COMMENT ON COLUMN public.members.password_changed_at IS
  'Timestamp used to invalidate member-session tokens after password changes.';


-- Secure public registration: the browser submits profile fields and a password,
-- while this function hashes the password and enforces server-owned account defaults.
CREATE OR REPLACE FUNCTION public.register_member(
  input_member jsonb,
  input_password text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $function$
DECLARE
  v_mobile text;
  v_member_id text;
  v_referral_code text;
  v_referrer public.members%ROWTYPE;
  v_branch_id integer;
BEGIN
  v_mobile := trim(COALESCE(input_member->>'mobile', ''));
  v_member_id := trim(COALESCE(input_member->>'member_id', ''));
  v_referral_code := trim(COALESCE(input_member->>'referred_by', ''));
  v_branch_id := NULLIF(input_member->>'branch_id', '')::integer;

  IF v_mobile !~ '^01[3-9][0-9]{8}$' THEN
    RAISE EXCEPTION 'সঠিক মোবাইল নম্বর দিন';
  END IF;
  IF length(COALESCE(input_password, '')) < 8 THEN
    RAISE EXCEPTION 'পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে';
  END IF;
  IF v_member_id = '' OR trim(COALESCE(input_member->>'full_name', '')) = '' THEN
    RAISE EXCEPTION 'সদস্যের নাম ও আইডি আবশ্যক';
  END IF;
  IF v_branch_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.branches AS b WHERE b.id = v_branch_id
  ) THEN
    RAISE EXCEPTION 'বৈধ শাখা নির্বাচন করুন';
  END IF;

  IF v_referral_code <> '' THEN
    SELECT m.* INTO v_referrer
      FROM public.members AS m
     WHERE m.refer_code = v_referral_code
       AND m.status IN ('active', 'approved')
     LIMIT 1;
  END IF;

  INSERT INTO public.members (
    member_id, full_name, father_name, mother_name, mobile, telegram, email,
    dob, id_type, id_number, password, member_type, member_term, monthly_savings,
    profession, education, refer_code, refer_by, refer_by_name, referred_by, member_position,
    position_details, student_class, student_madrasa, student_address,
    teacher_madrasa, khadim_mosque, other_description, profile_image,
    present_village, present_post_office, present_thana, present_division,
    present_district, present_details, permanent_village, permanent_post_office,
    permanent_thana, permanent_division, permanent_district, permanent_details,
    nominee_name, nominee_relation, nominee_nid, branch_id, status, created_at,
    join_date, role, balance, savings_balance, loan_balance, net_balance,
    total_savings, total_commission, withdrawal_balance, referral_bonus,
    referral_level, referral_count, per_referral_bonus, profit_bonus,
    capital_balance, profit, welfare_fund, profit_balance_savings,
    profit_balance_investment, profit_balance_referral, special_bonus_fund,
    lockin_agreed, lockin_agreed_at, lockin_end_date, terms_agreed,
    terms_agreed_at, current_initial_deposit, monthly_due,
    referral_source_url, referral_captured_at, password_changed_at,
    created_by, balance_audited_at, balance_audit_note, last_auto_fix_at, updated_at
  ) VALUES (
    v_member_id,
    trim(input_member->>'full_name'),
    NULLIF(input_member->>'father_name', ''),
    NULLIF(input_member->>'mother_name', ''),
    v_mobile,
    NULLIF(input_member->>'telegram', ''),
    NULLIF(input_member->>'email', ''),
    NULLIF(input_member->>'dob', '')::date,
    COALESCE(NULLIF(input_member->>'id_type', ''), 'জন্মনিবন্ধন'),
    NULLIF(input_member->>'id_number', ''),
    crypt(input_password, gen_salt('bf', 12)),
    COALESCE(NULLIF(input_member->>'member_type', ''), 'regular'),
    COALESCE(NULLIF(input_member->>'member_term', '')::integer, 12),
    COALESCE(NULLIF(input_member->>'monthly_savings', '')::numeric, 500),
    NULLIF(input_member->>'profession', ''),
    NULLIF(input_member->>'education', ''),
    NULLIF(input_member->>'refer_code', ''),
    CASE WHEN v_referrer.id IS NOT NULL THEN v_referrer.refer_code ELSE NULL END,
    CASE WHEN v_referrer.id IS NOT NULL THEN v_referrer.full_name ELSE NULL END,
    CASE WHEN v_referrer.id IS NOT NULL THEN v_referrer.refer_code ELSE NULL END,
    NULLIF(input_member->>'member_position', ''),
    COALESCE(input_member->>'position_details', ''),
    NULLIF(input_member->>'student_class', ''),
    NULLIF(input_member->>'student_madrasa', ''),
    NULLIF(input_member->>'student_address', ''),
    NULLIF(input_member->>'teacher_madrasa', ''),
    NULLIF(input_member->>'khadim_mosque', ''),
    NULLIF(input_member->>'other_description', ''),
    '',
    NULLIF(input_member->>'present_village', ''),
    NULLIF(input_member->>'present_post_office', ''),
    NULLIF(input_member->>'present_thana', ''),
    NULLIF(input_member->>'present_division', ''),
    NULLIF(input_member->>'present_district', ''),
    NULLIF(input_member->>'present_details', ''),
    NULLIF(input_member->>'permanent_village', ''),
    NULLIF(input_member->>'permanent_post_office', ''),
    NULLIF(input_member->>'permanent_thana', ''),
    NULLIF(input_member->>'permanent_division', ''),
    NULLIF(input_member->>'permanent_district', ''),
    NULLIF(input_member->>'permanent_details', ''),
    NULLIF(input_member->>'nominee_name', ''),
    NULLIF(input_member->>'nominee_relation', ''),
    NULLIF(input_member->>'nominee_nid', ''),
    v_branch_id,
    'pending',
    now(),
    now(),
    'member',
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    COALESCE(NULLIF(input_member->>'lockin_agreed', '')::boolean, false),
    CASE WHEN COALESCE((input_member->>'lockin_agreed')::boolean, false) THEN now() ELSE NULL END,
    NULLIF(input_member->>'lockin_end_date', '')::timestamptz,
    true,
    now(),
    CASE WHEN input_member->>'member_type' = 'current'
         THEN COALESCE(NULLIF(input_member->>'current_initial_deposit', '')::numeric, 0) ELSE 0 END,
    CASE WHEN input_member->>'member_type' = 'regular'
         THEN COALESCE(NULLIF(input_member->>'monthly_due', '')::numeric, 0) ELSE 0 END,
    NULLIF(input_member->>'referral_source_url', ''),
    now(),
    now(),
    NULL,
    NULL,
    NULL,
    NULL,
    now()
  );

  INSERT INTO public.branch_members (branch_id, member_id, joined_at, status)
  VALUES (v_branch_id, v_member_id, now(), 'pending');

  RETURN jsonb_build_object(
    'member_id', v_member_id,
    'refer_code', NULLIF(input_member->>'refer_code', ''),
    'referred_by_name', CASE WHEN v_referrer.id IS NOT NULL THEN v_referrer.full_name ELSE NULL END
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.register_member(jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_member(jsonb, text) TO anon, authenticated;


-- Prevent clients from reading password hashes or writing password values directly.
-- Application-facing roles retain SELECT access to every other member column.
DO $permissions$
DECLARE
  safe_columns text;
BEGIN
  SELECT string_agg(format('%I', column_name), ', ' ORDER BY ordinal_position)
    INTO safe_columns
    FROM information_schema.columns
   WHERE table_schema = 'public'
     AND table_name = 'members'
     AND column_name <> 'password';

  EXECUTE 'REVOKE SELECT ON TABLE public.members FROM PUBLIC, anon, authenticated';
  EXECUTE format('GRANT SELECT (%s) ON TABLE public.members TO anon, authenticated', safe_columns);
END;
$permissions$;

CREATE OR REPLACE FUNCTION public.guard_member_password_column()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, extensions, pg_temp
AS $guard$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.password IS NULL OR NEW.password !~ '^\$2[aby]\$' THEN
      RAISE EXCEPTION 'Member passwords must be stored as bcrypt hashes';
    END IF;
  ELSIF NEW.password IS DISTINCT FROM OLD.password THEN
    -- Password writes are permitted only inside the SECURITY DEFINER
    -- registration/login/change-password functions owned by postgres.
    IF current_user <> 'postgres' THEN
      RAISE EXCEPTION 'Direct member password changes are not permitted';
    END IF;
  END IF;
  RETURN NEW;
END;
$guard$;

DROP TRIGGER IF EXISTS members_password_guard ON public.members;
CREATE TRIGGER members_password_guard
BEFORE INSERT OR UPDATE ON public.members
FOR EACH ROW EXECUTE FUNCTION public.guard_member_password_column();
 THEN
      RAISE EXCEPTION 'Member passwords must be stored as bcrypt hashes';
    END IF;
  ELSIF NEW.password IS DISTINCT FROM OLD.password THEN
    -- Password writes are permitted only inside the SECURITY DEFINER
    -- registration/login/change-password functions owned by postgres.
    IF current_user <> 'postgres' THEN
      RAISE EXCEPTION 'Direct member password changes are not permitted';
    END IF;
  END IF;
  RETURN NEW;
END;
$guard$;

DROP TRIGGER IF EXISTS members_password_guard ON public.members;
CREATE TRIGGER members_password_guard
BEFORE INSERT OR UPDATE ON public.members
FOR EACH ROW EXECUTE FUNCTION public.guard_member_password_column();
