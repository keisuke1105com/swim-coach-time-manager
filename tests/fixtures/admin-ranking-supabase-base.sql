-- Synthetic pre-migration schema for the isolated integration test.
-- Production authorization and ranking SQL are applied separately.
begin;
create table public.swimmers (
  id uuid primary key default gen_random_uuid(), name text not null,
  age_group text, gender text, birth_date date, team text, sort_order integer,
  athlete_id text, athlete_ids text[], jasf_athlete_id text,
  active boolean not null default true, updated_at timestamptz default now()
);
create table public.swim_records (
  id uuid primary key default gen_random_uuid(), swimmer_id uuid references public.swimmers(id),
  stroke text, distance integer, course text, time_seconds numeric, meet_name text, record_date date,
  memo text, is_personal_best boolean, is_jo_qualified boolean, laps jsonb, source text default 'manual',
  jasf_athlete_id text, jasf_synced_at timestamptz, updated_at timestamptz default now(),
  created_at timestamptz default now()
);
create table public.swim_manual_laps (id uuid primary key, distance integer, cumulative_seconds numeric, updated_at timestamptz);
create table public.swimmer_goals (
  swimmer_id uuid references public.swimmers(id), stroke text, distance integer, course text,
  target_seconds numeric, updated_by uuid references auth.users(id), updated_at timestamptz default now(),
  primary key (swimmer_id,stroke,distance,course)
);
create table public.swim_meets (id uuid primary key, created_by uuid);
create table public.swim_meet_swimmers (id uuid primary key, meet_id uuid, swimmer_id uuid);
create table public.swim_meet_entries (id uuid primary key, meet_id uuid, swimmer_id uuid);
create table public.swim_meet_programs (id uuid primary key, entry_id uuid);
create table public.swim_meet_timetable (id uuid primary key);
create table public.swim_video_analyses (id uuid primary key, created_by uuid);
create table public.swimmer_public_shares (id uuid primary key);
create table public.swimmer_ranking_share_cache (job_key text primary key, progress jsonb, updated_at timestamptz);
create table public.swim_jasf_matching_config (id integer primary key, config jsonb);
create table public.swim_share_admins (user_id uuid primary key references auth.users(id));
revoke all on public.swim_share_admins,public.swim_jasf_matching_config from public,anon,authenticated;
create function public.is_swim_share_admin() returns boolean language sql stable security definer set search_path='' as
  'select exists (select 1 from public.swim_share_admins where user_id=(select auth.uid()))';
revoke all on function public.is_swim_share_admin() from public,anon;
grant execute on function public.is_swim_share_admin() to authenticated;
commit;
