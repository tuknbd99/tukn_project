-- TUKNBD homepage contact links
-- Run this migration in Supabase SQL Editor.
-- Only an authenticated admin record linked to auth.uid() may manage this list.
create or replace function public.can_manage_site_contact_links()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $contact_links$
  select exists (
    select 1
    from public.admins a
    where (
      a.auth_user_id::text = auth.uid()::text
      or a.admin_uuid::text = auth.uid()::text
    )
    and lower(coalesce(a.status, 'active')) = 'active'
    and (
      lower(coalesce(a.role, '')) in ('super_admin', 'super admin', 'সুপার অ্যাডমিন')
      or coalesce(a.permissions, '{}'::jsonb) @> jsonb_build_object('contactLinks', true)
    )
  );
$contact_links$;

revoke all on function public.can_manage_site_contact_links() from public;
grant execute on function public.can_manage_site_contact_links() to authenticated;

create table if not exists public.site_contact_links (
  id uuid primary key default gen_random_uuid(),
  label text not null,
  url text not null,
  icon text not null default 'fas fa-link',
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint site_contact_links_label_nonempty check (length(trim(label)) > 0),
  constraint site_contact_links_url_nonempty check (length(trim(url)) > 0)
);

create index if not exists site_contact_links_active_sort_idx
  on public.site_contact_links (is_active, sort_order, created_at desc);

alter table public.site_contact_links enable row level security;

drop policy if exists "Public can read active site contact links" on public.site_contact_links;
create policy "Public can read active site contact links"
  on public.site_contact_links
  for select
  to anon, authenticated
  using (is_active = true);

drop policy if exists "Admins with contactLinks permission can read all contact links" on public.site_contact_links;
create policy "Admins with contactLinks permission can read all contact links"
  on public.site_contact_links
  for select
  to authenticated
  using (public.can_manage_site_contact_links());

drop policy if exists "Admins with contactLinks permission can insert contact links" on public.site_contact_links;
create policy "Admins with contactLinks permission can insert contact links"
  on public.site_contact_links
  for insert
  to authenticated
  with check (public.has_permission('contactLinks'));

drop policy if exists "Admins with contactLinks permission can update contact links" on public.site_contact_links;
create policy "Admins with contactLinks permission can update contact links"
  on public.site_contact_links
  for update
  to authenticated
  using (public.has_permission('contactLinks'))
  with check (public.has_permission('contactLinks'));

drop policy if exists "Admins with contactLinks permission can delete contact links" on public.site_contact_links;
create policy "Admins with contactLinks permission can delete contact links"
  on public.site_contact_links
  for delete
  to authenticated
  using (public.has_permission('contactLinks'));

grant select on public.site_contact_links to anon, authenticated;
grant insert, update, delete on public.site_contact_links to authenticated;

insert into public.site_contact_links (label, url, icon, sort_order, is_active)
select v.label, v.url, v.icon, v.sort_order, true
from (values
  ('Facebook', 'https://www.facebook.com/Tuknbd', 'fab fa-facebook-f', 10),
  ('WhatsApp', 'https://wa.me/8801518912499', 'fab fa-whatsapp', 20),
  ('ফোন', 'tel:01518912499', 'fas fa-phone', 30),
  ('ইমেইল', 'mailto:tuknbd99@gmail.com', 'fas fa-envelope', 40)
) as v(label, url, icon, sort_order)
where not exists (
  select 1 from public.site_contact_links existing where existing.url = v.url
);
