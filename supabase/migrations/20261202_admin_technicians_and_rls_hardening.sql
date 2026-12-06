-- ==============================================================================
-- EZCOOL — Technicians Table & Row-Level Security Hardening Migration
-- Safe, additive, and idempotent migration:
-- 1. Creates public.technicians for managing field service specialists.
-- 2. Adds optional technician_id FK on public.bookings without altering existing rows.
-- 3. Tightens SQL GRANT privileges and drops overly permissive `to authenticated`
--    policies from previous migrations (20261106, 20261128) so non-owner
--    authenticated users cannot read or update bookings or notifications directly,
--    while public customer booking INSERT and server-side verified phone lookup
--    remain fully functional.
-- ==============================================================================

create extension if not exists "uuid-ossp";

-- 1. Create technicians table
create table if not exists public.technicians (
  id uuid primary key default uuid_generate_v4(),
  name text not null,
  phone text not null unique,
  email text,
  specialization text,
  is_active boolean not null default true,
  notes text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_technicians_is_active on public.technicians (is_active);
create index if not exists idx_technicians_name on public.technicians (name);

-- Timestamp trigger for technicians.updated_at
create or replace function public.update_technician_timestamp()
returns trigger as $$
begin
  new.updated_at := timezone('utc'::text, now());
  return new;
end;
$$ language plpgsql;

drop trigger if exists tr_update_technician_timestamp on public.technicians;
create trigger tr_update_technician_timestamp
  before update on public.technicians
  for each row
  execute function public.update_technician_timestamp();

-- 2. Optional technician_id reference on public.bookings (preserves existing rows)
alter table public.bookings
  add column if not exists technician_id uuid references public.technicians(id) on delete set null;

create index if not exists idx_bookings_technician_id on public.bookings (technician_id);

-- 3. Permissions & RLS for technicians (server-side service_role only)
grant usage on schema public to anon, authenticated, service_role;
revoke all on table public.technicians from anon, authenticated;
grant all on table public.technicians to service_role;

alter table public.technicians enable row level security;

drop policy if exists "Allow service role all on technicians" on public.technicians;
create policy "Allow service role all on technicians"
  on public.technicians
  for all
  to service_role
  using (true)
  with check (true);

-- 4. Harden privileges & RLS on public.bookings and public.booking_notifications (Option A)
-- Revoke ALL privileges from anon and authenticated so direct client queries cannot
-- insert, read, update, or delete bookings or notifications. Public booking creation
-- (POST /api/bookings) and phone-verified lookup (GET /api/bookings/[ref]) run
-- exclusively through server-side Next.js API routes authenticated as service_role.
revoke all on table public.bookings from anon, authenticated;
grant all on table public.bookings to service_role;

revoke all on table public.booking_notifications from anon, authenticated;
grant all on table public.booking_notifications to service_role;

-- Drop permissive policies from 20261106_create_bookings_table.sql &
-- 20261128_* migrations
drop policy if exists "Allow public creation of bookings" on public.bookings;
drop policy if exists "Allow authenticated staff to read bookings" on public.bookings;
drop policy if exists "Allow authenticated staff to update bookings" on public.bookings;
drop policy if exists "Allow authenticated staff to read notifications" on public.booking_notifications;

drop policy if exists "Allow service role all on bookings" on public.bookings;
create policy "Allow service role all on bookings"
  on public.bookings
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "Allow service role all on notifications" on public.booking_notifications;
create policy "Allow service role all on notifications"
  on public.booking_notifications
  for all
  to service_role
  using (true)
  with check (true);

-- 5. Notification crash-recovery & uncertain delivery state columns
alter table public.booking_notifications
  add column if not exists claimed_at timestamp with time zone,
  add column if not exists attempt_count integer not null default 0;

-- Drop legacy inline unnamed CHECK constraints before widening statuses to include 'uncertain'
do $$
declare
  c_name text;
begin
  select con.conname into c_name
  from pg_constraint con
  join pg_class rel on rel.oid = con.conrelid
  join pg_namespace nsp on nsp.oid = rel.relnamespace
  where nsp.nspname = 'public'
    and rel.relname = 'booking_notifications'
    and con.contype = 'c'
    and pg_get_constraintdef(con.oid) ilike '%notification_status%';

  if c_name is not null then
    execute format('alter table public.booking_notifications drop constraint %I', c_name);
  end if;
end $$;

alter table public.booking_notifications
  drop constraint if exists chk_booking_notifications_status,
  add constraint chk_booking_notifications_status
    check (notification_status in ('pending', 'sent', 'failed', 'uncertain'));

create index if not exists idx_booking_notifications_claimed_at
  on public.booking_notifications (claimed_at)
  where notification_status = 'pending';

do $$
declare
  c_name text;
begin
  select con.conname into c_name
  from pg_constraint con
  join pg_class rel on rel.oid = con.conrelid
  join pg_namespace nsp on nsp.oid = rel.relnamespace
  where nsp.nspname = 'public'
    and rel.relname = 'bookings'
    and con.contype = 'c'
    and pg_get_constraintdef(con.oid) ilike '%email_status%';

  if c_name is not null then
    execute format('alter table public.bookings drop constraint %I', c_name);
  end if;
end $$;

alter table public.bookings
  drop constraint if exists chk_bookings_email_status,
  add constraint chk_bookings_email_status
    check (email_status in ('pending', 'sent', 'failed', 'uncertain'));
