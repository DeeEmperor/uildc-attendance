# **Product Requirements Document (PRD): University of Ilorin Debate Community — Attendance System**

**Version:** 1.0  
**Target Organization:** University of Ilorin Debate Community  
**Deployment Target:** Cloudflare Pages (Frontend) \+ Supabase (Backend/PostgreSQL/Auth)  
Design Philosophy: Apple HIG \+ Swiss Utility (Light-mode first, high-legibility, zero decorative bloat)

# **1\. Product Overview & Objectives**

The University of Ilorin Debate Community requires a zero-cost, low-friction, tamper-resistant web application to track member attendance across **Wednesday Theory & Judging** and **Saturday Coaching & Spar** training sessions.

The system eliminates manual roll calls, messy name duplicates, and remote/proxy check-ins ("hostel check-ins") by combining a **100-meter dynamic GPS fence**, a **session-specific 4-digit PIN**, and a one-phone-one-check-in device lock, all enforced server-side in PostgreSQL.

## **Core Success Criteria**

* Returning members check in within 3–5 seconds on mobile data.  
* Absent members outside a 100-meter radius of the training venue are blocked server-side.  
* One physical device cannot check in multiple members for the same session.  
* Up to 6 executives share synchronized admin access without session-creation collisions.  
* Attendance data cleanly separates Wednesday vs. Saturday sessions and exports to CSV in one click.

# **2\. Tech Stack & Infrastructure**

* **Frontend:** React \+ Vite \+ TypeScript \+ Tailwind CSS  
* **Icons:** lucide-react  
* **QR Generation (Optional Admin View):** qrcode.react  
* **Hosting:** Cloudflare Pages (unlimited free-tier bandwidth, automatic HTTPS required for `navigator.geolocation`, native SPA routing fallback, and low-latency local edge routing in Nigeria)  
* **Backend / Database / Auth:** Supabase (Free Tier — PostgreSQL, Row-Level Security, RPC Functions, Email/Password Auth)  
* **Keep-Alive Automation:** A lightweight GitHub Actions cron workflow scheduled every 5 days to ping a read-only health endpoint/table, preventing Supabase's 7-day free-tier inactivity pause during semester breaks.

# **3\. User Roles & Permissions**

| Role | Authentication | Capabilities |
| :---- | :---- | :---- |
| **Member (Debater)** | Unauthenticated (localStorage profile persistence \+ unique identifier recovery) | Self-register once, recover existing profile via phone/matric number, view live session status, submit GPS \+ PIN check-in, view post-check-in Digital Attendance Pass. |
| **Executive Admin (6 Users)** | Supabase Email & Password Auth (public sign-ups disabled; accounts provisioned manually in Supabase Dashboard) | Start/close training sessions, view live 4-digit PIN and real-time headcount, perform 1-click manual check-in overrides, filter/search roster, view Wednesday/Saturday analytics, export CSV reports. |

# **4\. Database Schema, Security & Server-Side Logic (Supabase)**

All anti-cheating checks (PIN validation, Haversine GPS distance, duplicate/buddy check-in locks) must execute server-side via PostgreSQL RPC functions and constraints, never solely in client JavaScript.

## **4.1 Tables & Constraints**

```
-- 1. Executive Admin Profiles (maps Supabase Auth users to display names)
create table admins (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  created_at timestamptz default now()
);

-- 2. Members Roster
create table members (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  identifier text unique not null, -- Normalized phone number or matric number
  level text check (level in ('Novice', 'Varsity')) not null,
  created_at timestamptz default now()
);

-- 3. Training Sessions (anchored to the venue GPS of the admin who starts it)
create table sessions (
  id uuid primary key default gen_random_uuid(),
  session_date date default current_date not null,
  session_type text check (session_type in ('Wednesday Theory', 'Saturday Spar')) not null,
  pin_code text not null,
  venue_lat double precision not null,
  venue_lng double precision not null,
  radius_meters integer default 100 not null,
  is_active boolean default true not null,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz default now()
);

-- Guardrail: Prevent two executives from starting overlapping active sessions
create unique index one_active_session_at_a_time
on sessions (is_active)
where (is_active = true);

-- 4. Attendance Logs
create table attendance (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references sessions(id) on delete cascade not null,
  member_id uuid references members(id) on delete cascade not null,
  device_id text not null,
  overridden_by uuid references auth.users(id), -- NULL = verified GPS check-in; UUID = admin manual override
  checked_in_at timestamptz default now(),
  unique (session_id, member_id), -- Prevents same member checking in twice
  unique (session_id, device_id)  -- Lock #3: One phone, one check-in per session
);
```

## **4.2 Row-Level Security (RLS)**

```
alter table admins enable row level security;
alter table members enable row level security;
alter table sessions enable row level security;
alter table attendance enable row level security;

-- Authenticated executives have full administrative access
create policy "Admins read admin names" on admins
  for select to authenticated using (true);

create policy "Admins manage members" on members
  for all to authenticated using (true) with check (true);

create policy "Admins manage sessions" on sessions
  for all to authenticated using (true) with check (true);

create policy "Admins manage attendance" on attendance
  for all to authenticated using (true) with check (true);
```

*Note: `anon` (unauthenticated members) has zero direct table access. All public actions run strictly through `SECURITY DEFINER` RPCs below so members cannot scrape the roster, read active PINs, or inspect venue coordinates.*

## **4.3 Required PostgreSQL RPC Functions**

```
-- 1. Get Active Session Status
create or replace function get_active_session_status()
returns table (
  is_active boolean,
  session_id uuid,
  session_type text,
  session_date date
)
language plpgsql
security definer
as $$
begin
  return query
  select s.is_active, s.id as session_id, s.session_type, s.session_date
  from sessions s
  where s.is_active = true
  limit 1;
end;
$$;

-- 2. Register or Recover Member
create or replace function register_or_recover_member(
  p_full_name text default null,
  p_identifier text default null,
  p_level text default null
)
returns table (
  id uuid,
  full_name text,
  identifier text,
  level text
)
language plpgsql
security definer
as $$
declare
  v_norm_id text;
  v_member members%rowtype;
begin
  v_norm_id := lower(trim(p_identifier));

  select * into v_member from members where members.identifier = v_norm_id;

  if found then
    return query select v_member.id, v_member.full_name, v_member.identifier, v_member.level;
  elsif p_full_name is not null and p_level is not null then
    insert into members (full_name, identifier, level)
    values (trim(p_full_name), v_norm_id, p_level)
    returning * into v_member;
    
    return query select v_member.id, v_member.full_name, v_member.identifier, v_member.level;
  else
    raise exception 'Member not found and incomplete registration details provided.';
  end if;
end;
$$;

-- 3. Check In Member (PIN + Haversine GPS Distance + Device Lock)
create or replace function check_in_member(
  p_member_id uuid,
  p_pin text,
  p_lat double precision,
  p_lng double precision,
  p_device_id text
)
returns table (
  success boolean,
  session_type text,
  session_date date,
  checked_in_at timestamptz,
  distance_meters double precision
)
language plpgsql
security definer
as $$
declare
  v_session sessions%rowtype;
  v_distance double precision;
  v_earth_radius double precision := 6371000; -- meters
  v_dlat double precision;
  v_dlng double precision;
  v_a double precision;
  v_c double precision;
  v_attendance attendance%rowtype;
begin
  -- Validate active session
  select * into v_session from sessions where is_active = true limit 1;
  if not found then
    raise exception 'No active training session found.';
  end if;

  -- Validate PIN
  if v_session.pin_code <> p_pin then
    raise exception 'Invalid 4-digit PIN code.';
  end if;

  -- Calculate Haversine distance in meters
  v_dlat := radians(p_lat - v_session.venue_lat);
  v_dlng := radians(p_lng - v_session.venue_lng);
  v_a := sin(v_dlat / 2)^2 + cos(radians(v_session.venue_lat)) * cos(radians(p_lat)) * sin(v_dlng / 2)^2;
  v_c := 2 * atan2(sqrt(v_a), sqrt(1 - v_a));
  v_distance := v_earth_radius * v_c;

  -- Enforce distance fence
  if v_distance > v_session.radius_meters then
    raise exception 'You are %m away. Move closer to the venue to check in.', round(v_distance::numeric, 1);
  end if;

  -- Insert attendance record (catches unique constraints)
  begin
    insert into attendance (session_id, member_id, device_id)
    values (v_session.id, p_member_id, p_device_id)
    returning * into v_attendance;
  exception when unique_violation then
    raise exception 'You or this device has already checked in for this session.';
  end;

  return query select true, v_session.session_type, v_session.session_date, v_attendance.checked_in_at, v_distance;
end;
$$;
```

## **4.4 Admin Manual Override Logic**

Executed direct via authenticated Supabase client:

* Inserts into `attendance` with `device_id = 'admin-override-' + crypto.randomUUID()` and `overridden_by = auth.uid()`.  
* Bypasses client-side GPS check while ensuring manual overrides never trip the physical `device_id` uniqueness lock for other devices.

# **5\. Design System & Visual Direction**

**Anti-AI-Slop Mandate:** Do not use dark-mode neon themes, purple/cyan gradients, glassmorphic blobs, heavy drop shadows, or decorative dashboard charts. Build a crisp, bright-room utility modeled after Apple Wallet, iOS Passcode, and Linear.

## **5.1 Color Tokens (Strict 90 / 8 / 2 Brand Ratio)**

| Token | Hex | Strict Usage |
| :---- | :---- | :---- |
| `--bg-canvas` | `#F5F5F7` | Main viewport background (Apple off-white). |
| `--bg-surface` | `#FFFFFF` | Elevated cards, Digital Pass, Admin panels. |
| `--border-hairline` | `#E5E5EA` | 1px solid card borders and dividers. |
| `--ink-primary` | `#1D1D1F` | Headings, PIN digits, member names. |
| `--ink-secondary` | `#6E6E73` | Timestamps, distance readouts, secondary labels. |
| `--brand-blue` | `#1A5E9A` | Primary CTAs (Check In, Start Session), active tabs, PIN box focus rings. |
| `--brand-blue-hover` | `#144B7C` | Hover and pressed states for primary CTAs. |
| `--brand-orange` | `#F5820D` | Live pulsing status dot, Varsity badge, Manual Override tag, subtle Digital Pass accent. |
| `--tint-blue` | `#EDF4FA` | Selected segmented control state, GPS verified status pill. |
| `--tint-orange` | `#FFF4E8` | Subtle surface tint for active session badges or warnings. |
| `--status-success` | `#34C759` | Check-in verified icon. |
| `--status-error` | `#FF3B30` | Invalid PIN, GPS out-of-range, or device lock errors. |

## **5.2 Typography & Interaction Rules**

* **Font Stack:** `-apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", system-ui, sans-serif`  
* **Numeric Alignment:** Apply `font-variant-numeric: tabular-nums` on all 4-digit PINs, headcounts, timestamps, percentages, and meter readouts.  
* **Tactile Feedback:** Buttons use subtle press compression (`active:scale-[0.98] transition-transform`). Cards use hairline borders rather than blurry shadows.

# **6\. Screen Specifications & User Flows**

## **6.1 Screen 1: Member Check-In (`/`)**

Single centered column (`max-w-md mx-auto px-4`), no marketing hero or top nav links.

1. **Top Status Header:**  
   * Left: University of Ilorin Debate Community logo/wordmark.  
   * Right: Minimal status pill — pulsing `#F5820D` dot \+ "Wednesday Theory • Live" (or muted gray "No Active Session").  
2. **State A — First-Time Registration / Recovery** (when `debate_member_profile` is absent in `localStorage`):  
   * Clean iOS-style grouped input card: Full Name, Phone or Matric Number, and a segmented toggle (`Novice` \| `Varsity`).  
   * Secondary link: *"Already registered on another device? Recover profile"* (prompts for Phone/Matric only and restores their existing `member_id`).  
3. **State B — Returning 3-Second Check-In** (when profile exists in `localStorage`):  
   * Quiet greeting: *"Welcome back, \[First Name\]"* \+ subtle *Switch account* link.  
   * iOS-Style 4-Digit PIN Input: 4 individual square numeric boxes (`inputMode="numeric"`, `maxLength=1`) supporting auto-advance, backspace navigation, and paste handling. Focus ring in `#1A5E9A`.  
   * Inline GPS Status Bar: Calm, non-technical feedback (*"Verifying venue proximity…"* to *"At venue (18m away)"* or clear permission prompt if denied).  
   * Primary CTA: Solid `#1A5E9A` **Check In** button (also auto-triggers or enables cleanly once 4 digits are entered).  
   * If no session is active: Disable PIN input and display a calm empty state explaining when training check-ins open.  
4. **State C — Digital Attendance Pass** (post-check-in state; also persisted per `session_id` in `localStorage` so refreshing shows the pass):  
   * Pure white card with a 4px `#1A5E9A` top border accent.  
   * Crisp `#34C759` checkmark icon \+ "Checked In".  
   * Displays: Member Name, Level Pill (Varsity in `#FFF4E8`/`#F5820D`, Novice in `#EDF4FA`/`#1A5E9A`), Session Type (Wednesday Theory or Saturday Spar), Date, and exact check-in timestamp (`tabular-nums`).

## **6.2 Screen 2: Executive Admin Dashboard (`/admin`)**

Protected by a minimal Supabase Email/Password login screen (`/admin/login` or inline gate). No "Sign Up" button.

1. **Top Session Control Panel:**  
   * **When No Session is Active:** Segmented toggle (`Wednesday Theory` \| `Saturday Spar`), venue radius note (100m GPS fence anchored to your current location), and a high-contrast `#1A5E9A` **Start Session** button. Clicking it fetches high-accuracy GPS, generates a random 4-digit PIN, and inserts the active session.  
   * **When a Session is Active (Synced Across All 6 Admins):**  
     * Massive, high-contrast 4-digit PIN in `#1D1D1F` legible from across a lecture hall.  
     * Live headcount (e.g., "42 checked in"), metadata ("Started by \[Admin Name\] • 4:02 PM"), optional button to toggle a full-screen QR/PIN projection modal, and a **Close Session** button.  
2. **Live Roster & 1-Click Manual Override:**  
   * Search bar filtering all registered members by name or phone/matric.  
   * Shows real-time check-in status for the active session with subtle badges: GPS (blue tint) or Manual (orange tint).  
   * Unchecked members display a quiet inline **Mark Present** button (single click, no confirmation modal) for dead phones or GPS failures.  
3. **Attendance Analytics & Export:**  
   * Clean, sortable table with columns: Name, Level, Wed (Theory), Sat (Spar), Total, Attendance %.  
   * Filter pills: `All` \| `Novice` \| `Varsity`.  
   * **Export CSV** button in the top-right corner generating a downloadable `.csv` file with the full semester breakdown for tournament selection.

# **7\. Client-Side Utilities & Edge Cases**

* **Device ID Generation (`src/lib/device.ts`):** Generate `crypto.randomUUID()` once and store under `localStorage.getItem('uidc_device_id')`.  
* **Geolocation Helper (`src/lib/location.ts`):** Call `navigator.geolocation.getCurrentPosition` with `{ enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }`. Map error codes (`PERMISSION_DENIED`, `POSITION_UNAVAILABLE`, `TIMEOUT`) to clear, actionable plain-English instructions (e.g., *"Location access is blocked. Enable location for this browser and try again, or ask an executive for a manual check-in."*).  
* **Real-Time Updates:** Subscribe to Supabase Realtime (`postgres_changes` on `attendance` and `sessions`) on `/admin` so headcounts and active session state update live across all 6 executive devices without manual page refreshes.  
* **Duplicate Prevention on Profile Switch:** Switching accounts on the same phone during an active session will still be blocked by the server-side `UNIQUE (session_id, device_id)` constraint, preventing buddy check-ins.

# **8\. Suggested Project Structure & Agentic Build Order**

```
src/
├── lib/
│   ├── supabase.ts        # Typed Supabase client
│   ├── device.ts          # Persistent device_id helper
│   ├── location.ts        # High-accuracy Geolocation promise wrapper
│   └── csv.ts             # Client-side CSV export utility
├── types/
│   └── database.ts        # TypeScript interfaces for tables & RPC responses
├── components/
│   ├── BrandHeader.tsx    # Logo + live session status pill
│   ├── PinInput.tsx       # 4-box iOS-style numeric PIN input
│   ├── AttendancePass.tsx # Apple Wallet-style check-in confirmation card
│   ├── RegistrationForm.tsx
│   └── admin/
│       ├── SessionController.tsx
│       ├── LiveRoster.tsx
│       └── AnalyticsTable.tsx
├── pages/
│   ├── CheckInPage.tsx    # Route: /
│   └── AdminPage.tsx      # Route: /admin
├── App.tsx
└── index.css              # Design tokens & tabular-nums utilities
supabase/
└── schema.sql             # Complete tables, indexes, RLS, and RPCs
.github/
└── workflows/
    └── keep-alive.yml     # 5-day cron ping for Supabase free tier
```

## **GitHub Actions Keep-Alive Workflow (`.github/workflows/keep-alive.yml`)**

```
name: Supabase Keep-Alive Ping

on:
  schedule:
    - cron: '0 0 */5 * *' # Runs every 5 days
  workflow_dispatch:

jobs:
  ping-supabase:
    runs-on: ubuntu-latest
    steps:
      - name: Ping Supabase REST API
        run: |
          curl -i -X GET "${{ secrets.SUPABASE_URL }}/rest/v1/sessions?select=id&limit=1" \
            -H "apikey: ${{ secrets.SUPABASE_ANON_KEY }}" \
            -H "Authorization: Bearer ${{ secrets.SUPABASE_ANON_KEY }}"
```

## **Recommended Agentic Execution Sequence**

1. **Milestone 1 (Database):** Output `supabase/schema.sql` with all tables, constraints, RLS policies, and the 3 RPC functions (`get_active_session_status`, `register_or_recover_member`, `check_in_member`).  
2. **Milestone 2 (Design System & Core Helpers):** Configure Tailwind tokens (`#F5F5F7`, `#1A5E9A`, `#F5820D`), typography, `supabase.ts`, `device.ts`, and `location.ts`.  
3. **Milestone 3 (Member Check-In `/`):** Build `CheckInPage` with Registration/Recovery, 4-box `PinInput`, GPS verification feedback, and `AttendancePass`.  
4. **Milestone 4 (Executive Admin `/admin`):** Build Auth gate, `SessionController` (with double-start awareness \+ live Realtime headcount), `LiveRoster` (with 1-click manual override), and `AnalyticsTable` (with CSV export).  
5. **Milestone 5 (Keep-Alive & QA):** Add `.github/workflows/keep-alive.yml` and verify mobile viewport ergonomics, GPS denial handling, and 1-device-lock error states.

