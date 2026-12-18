-- Public-safe delivery timeline for TUKNBD book orders.
create table if not exists public.book_order_fulfillment_events (
  id bigint generated always as identity primary key,
  order_id text not null references public.book_order_fulfillment(order_id) on delete cascade,
  fulfillment_status text not null check (fulfillment_status in (
    'not_started','packing','packed','shipped','in_transit','delivered','delivery_failed','returned'
  )),
  carrier_name text,
  created_at timestamptz not null default now()
);
create index if not exists book_order_fulfillment_events_order_created_idx
  on public.book_order_fulfillment_events(order_id, created_at asc);
alter table public.book_order_fulfillment_events enable row level security;
-- No anon/authenticated policies: read/write only through the Edge Function service-role client.
