-- ============================================================================
-- University of Ilorin Debate Community (UILDC) — Attendance System Schema
-- Target: Supabase PostgreSQL
-- ============================================================================

-- 1. Executive Admin Profiles (maps Supabase Auth users to display names)
create table if not exists public.admins (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  created_at timestamptz default now() not null
);

-- 2. Members Roster
create table if not exists public.members (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  identifier text unique not null, -- Normalized phone number
  level text check (level in ('Novice', 'Varsity')) not null,
  bound_device_id text,            -- Strict 1-member-per-device lock (nullable when reset by executive)
  created_at timestamptz default now() not null
);
A
alter table public.members
  add column if not exists bound_device_id text;

-- Guardrail: One physical device can be bound to at most one member
create unique index if not exists one_member_per_device
on public.members (bound_device_id)
where (bound_device_id is not null);

-- 3. Training Sessions (anchored to the venue GPS of the admin who starts it)
create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  session_date date default current_date not null,
  session_type text check (session_type in ('Wednesday Theory', 'Friday PS', 'Saturday Spar')) not null,
  pin_code text not null,
  venue_lat double precision not null,
  venue_lng double precision not null,
  radius_meters integer default 100 not null,
  is_active boolean default true not null,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz default now() not null
);

-- Ensure existing databases allow Friday PS without touching existing rows
alter table public.sessions
  drop constraint if exists sessions_session_type_check;
alter table public.sessions
  add constraint sessions_session_type_check
  check (session_type in ('Wednesday Theory', 'Friday PS', 'Saturday Spar'));

-- Guardrail: Prevent two executives from starting overlapping active sessions
create unique index if not exists one_active_session_at_a_time
on public.sessions (is_active)
where (is_active = true);

-- 4. Attendance Logs
create table if not exists public.attendance (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references public.sessions(id) on delete cascade not null,
  member_id uuid references public.members(id) on delete cascade not null,
  device_id text not null,
  overridden_by uuid references auth.users(id), -- NULL = verified GPS check-in; UUID = admin manual override
  checked_in_at timestamptz default now() not null,
  unique (session_id, member_id), -- Prevents same member checking in twice
  unique (session_id, device_id)  -- Lock #3: One phone, one check-in per session
);

-- Helpful indexes for admin analytics & live roster queries
create index if not exists idx_attendance_session_id on public.attendance (session_id);
create index if not exists idx_attendance_member_id on public.attendance (member_id);
create index if not exists idx_sessions_date_desc on public.sessions (session_date desc, created_at desc);

-- ============================================================================
-- Row-Level Security (RLS)
-- Note: anon has zero direct table access. All public actions execute through
-- SECURITY DEFINER RPCs below.
-- ============================================================================

alter table public.admins enable row level security;
alter table public.members enable row level security;
alter table public.sessions enable row level security;
alter table public.attendance enable row level security;

-- Grant schema & table permissions to authenticated executives
-- (anon intentionally receives NO direct table grants; anon only executes the RPCs below)
grant usage on schema public to anon, authenticated;
grant select on table public.admins to authenticated;
grant select, insert, update, delete on table public.members, public.sessions, public.attendance to authenticated;

drop policy if exists "Admins read admin names" on public.admins;
create policy "Admins read admin names" on public.admins
  for select to authenticated using (true);

drop policy if exists "Admins manage members" on public.members;
create policy "Admins manage members" on public.members
  for all to authenticated using (true) with check (true);

drop policy if exists "Admins manage sessions" on public.sessions;
create policy "Admins manage sessions" on public.sessions
  for all to authenticated using (true) with check (true);

drop policy if exists "Admins manage attendance" on public.attendance;
create policy "Admins manage attendance" on public.attendance
  for all to authenticated using (true) with check (true);

-- ============================================================================
-- Enable Supabase Realtime for Live Admin Sync
-- ============================================================================

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'sessions'
  ) then
    alter publication supabase_realtime add table public.sessions;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'attendance'
  ) then
    alter publication supabase_realtime add table public.attendance;
  end if;
end $$;

-- ============================================================================
-- Server-Side RPC Functions (SECURITY DEFINER)
-- ============================================================================

-- 1. Get Active Session Status (publicly safe: never exposes PIN or coordinates)
create or replace function public.get_active_session_status()
returns table (
  is_active boolean,
  session_id uuid,
  session_type text,
  session_date date
)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  select s.is_active, s.id as session_id, s.session_type, s.session_date
  from public.sessions s
  where s.is_active = true
  limit 1;
end;
$$;

-- 2. Register or Recover Member (with strict 1-member-per-device binding)
drop function if exists public.register_or_recover_member(text, text, text);

create or replace function public.register_or_recover_member(
  p_full_name text default null,
  p_identifier text default null,
  p_level text default null,
  p_device_id text default null
)
returns table (
  id uuid,
  full_name text,
  identifier text,
  level text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_norm_id text;
  v_device text;
  v_member public.members%rowtype;
  v_device_owner public.members%rowtype;
begin
  if p_identifier is null or length(trim(p_identifier)) = 0 then
    raise exception 'Please enter your phone number.';
  end if;

  -- Strip non-digits and normalize Nigerian +234/234 numbers to standard 0XXXXXXXXXX
  v_norm_id := regexp_replace(trim(p_identifier), '\D', '', 'g');
  if length(v_norm_id) = 13 and left(v_norm_id, 3) = '234' then
    v_norm_id := '0' || substring(v_norm_id from 4);
  end if;

  if length(v_norm_id) < 10 or length(v_norm_id) > 15 then
    raise exception 'Please enter a valid phone number.';
  end if;
  v_device := nullif(trim(coalesce(p_device_id, '')), '');

  select * into v_member
  from public.members m
  where m.identifier = v_norm_id;

  -- If this device is already bound to a member, block linking any other member to it
  if v_device is not null then
    select * into v_device_owner
    from public.members m
    where m.bound_device_id = v_device
    limit 1;

    if found and (v_member.id is null or v_device_owner.id <> v_member.id) then
      raise exception 'This device is already linked to another member. Ask an executive to unlink it if you changed phones.';
    end if;
  end if;

  if v_member.id is not null then
    -- Existing member recovery: enforce 1-device binding
    if v_device is not null then
      if v_member.bound_device_id is not null and v_member.bound_device_id <> v_device then
        raise exception 'This profile is already linked to another device. Ask an executive to reset your device link.';
      elsif v_member.bound_device_id is null then
        update public.members
        set bound_device_id = v_device
        where members.id = v_member.id
        returning * into v_member;
      end if;
    end if;

    return query
    select v_member.id, v_member.full_name, v_member.identifier, v_member.level;
  elsif p_full_name is not null and length(trim(p_full_name)) > 0 and p_level is not null then
    insert into public.members (full_name, identifier, level, bound_device_id)
    values (trim(p_full_name), v_norm_id, p_level, v_device)
    returning * into v_member;

    return query
    select v_member.id, v_member.full_name, v_member.identifier, v_member.level;
  else
    raise exception 'No profile found with that phone number. Please register first.';
  end if;
end;
$$;

-- 2b. Look up the member bound to a device (restores identity even if localStorage is cleared)
create or replace function public.get_device_bound_member(
  p_device_id text
)
returns table (
  id uuid,
  full_name text,
  identifier text,
  level text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_device text;
begin
  v_device := nullif(trim(coalesce(p_device_id, '')), '');
  if v_device is null then
    return;
  end if;

  return query
  select m.id, m.full_name, m.identifier, m.level
  from public.members m
  where m.bound_device_id = v_device
  limit 1;
end;
$$;

-- 3. Check In Member (PIN + Haversine GPS Distance + Capped Accuracy Buffer + Device Lock)
drop function if exists public.check_in_member(uuid, text, double precision, double precision, text);

create or replace function public.check_in_member(
  p_member_id uuid,
  p_pin text,
  p_lat double precision,
  p_lng double precision,
  p_device_id text,
  p_accuracy double precision default 0
)
returns table (
  success boolean,
  session_id uuid,
  session_type text,
  session_date date,
  checked_in_at timestamptz,
  distance_meters double precision
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.sessions%rowtype;
  v_member public.members%rowtype;
  v_device text;
  v_distance double precision;
  v_accuracy_buffer double precision;
  v_earth_radius double precision := 6371000; -- meters
  v_dlat double precision;
  v_dlng double precision;
  v_a double precision;
  v_c double precision;
  v_attendance public.attendance%rowtype;
begin
  -- Validate active session
  select * into v_session
  from public.sessions
  where is_active = true
  limit 1;

  if not found then
    raise exception 'No active training session found.';
  end if;

  -- Validate member exists
  select * into v_member
  from public.members
  where id = p_member_id;

  if not found then
    raise exception 'Member profile not found. Please recover or re-register your profile.';
  end if;

  -- Validate device ID
  v_device := nullif(trim(coalesce(p_device_id, '')), '');
  if v_device is null then
    raise exception 'Device identifier missing. Please refresh the page and try again.';
  end if;

  -- Enforce permanent 1-member-per-device binding
  if exists (
    select 1 from public.members m
    where m.bound_device_id = v_device
      and m.id <> p_member_id
  ) then
    raise exception 'This device is linked to another member. Ask an executive to reset the device link.';
  end if;

  if v_member.bound_device_id is not null and v_member.bound_device_id <> v_device then
    raise exception 'Your profile is linked to a different device. Ask an executive to reset your device link.';
  elsif v_member.bound_device_id is null then
    update public.members
    set bound_device_id = v_device
    where id = p_member_id;
  end if;

  -- Validate PIN
  if v_session.pin_code <> trim(coalesce(p_pin, '')) then
    raise exception 'Invalid 4-digit PIN code.';
  end if;

  -- Calculate Haversine distance in meters
  v_dlat := radians(p_lat - v_session.venue_lat);
  v_dlng := radians(p_lng - v_session.venue_lng);
  v_a := least(
    1.0,
    greatest(
      0.0,
      sin(v_dlat / 2)^2 +
      cos(radians(v_session.venue_lat)) * cos(radians(p_lat)) * sin(v_dlng / 2)^2
    )
  );
  v_c := 2 * atan2(sqrt(v_a), sqrt(1 - v_a));
  v_distance := v_earth_radius * v_c;

  -- Server-capped indoor GPS uncertainty buffer (max 75m so hostel check-ins remain blocked)
  v_accuracy_buffer := least(greatest(coalesce(p_accuracy, 0), 0), 75);

  -- Enforce distance fence
  if (v_distance - v_accuracy_buffer) > v_session.radius_meters then
    raise exception 'You are %m away (allowed: %m). Move closer to the venue or tap Refresh GPS.',
      round(v_distance::numeric, 1),
      v_session.radius_meters;
  end if;

  -- Insert attendance record (enforces both member and device uniqueness per session)
  begin
    insert into public.attendance (session_id, member_id, device_id)
    values (v_session.id, p_member_id, trim(p_device_id))
    returning * into v_attendance;
  exception when unique_violation then
    raise exception 'You or this device has already checked in for this session.';
  end;

  return query
  select true, v_session.id, v_session.session_type, v_session.session_date, v_attendance.checked_in_at, v_distance;
end;
$$;

-- 4. Check if a member is already checked in for the active session
--    (e.g., manual executive override or returning after clearing browser cache)
create or replace function public.get_member_active_attendance(
  p_member_id uuid
)
returns table (
  session_id uuid,
  session_type text,
  session_date date,
  checked_in_at timestamptz,
  is_manual_override boolean
)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  select
    s.id as session_id,
    s.session_type,
    s.session_date,
    a.checked_in_at,
    (a.overridden_by is not null) as is_manual_override
  from public.attendance a
  inner join public.sessions s on s.id = a.session_id
  where s.is_active = true
    and a.member_id = p_member_id
  limit 1;
end;
$$;

-- Grant RPC execution to anon and authenticated roles
grant execute on function public.get_active_session_status() to anon, authenticated;
grant execute on function public.register_or_recover_member(text, text, text, text) to anon, authenticated;
grant execute on function public.get_device_bound_member(text) to anon, authenticated;
grant execute on function public.check_in_member(uuid, text, double precision, double precision, text, double precision) to anon, authenticated;
grant execute on function public.get_member_active_attendance(uuid) to anon, authenticated;

