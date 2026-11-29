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
SET search_path = public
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
SET search_path = public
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
