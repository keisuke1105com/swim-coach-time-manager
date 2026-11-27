const {PGlite}=require('@electric-sql/pglite');
const {readFileSync}=require('node:fs');
const path=require('node:path');

async function openRankingDatabase(){
  const db=new PGlite();
  const swimmer='00000000-0000-0000-0000-000000000010';
  const admin='00000000-0000-0000-0000-000000000001';
  const pending='00000000-0000-0000-0000-000000000003';
  const coach='00000000-0000-0000-0000-000000000002';
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create schema auth;
      grant usage on schema auth to anon,authenticated,service_role;
      create function auth.uid() returns uuid language sql stable as
        'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
      create function auth.role() returns text language sql stable as 'select current_user::text';
      create table public.swimmers(id uuid primary key);
      create table public.swim_share_admins(user_id uuid primary key);
      create function public.is_swim_share_admin() returns boolean language sql stable security definer set search_path='' as
        'select exists (select 1 from public.swim_share_admins where user_id=(select auth.uid()))';
      create function public.is_swim_coach_approved() returns boolean language sql stable as
        'select public.is_swim_share_admin() or auth.uid() = ''${coach}''::uuid';
      insert into public.swimmers values ('${swimmer}');
      insert into public.swim_share_admins values ('${admin}');
      create table public.swimmer_ranking_share_cache(job_key text primary key, progress jsonb, updated_at timestamptz);
      alter table public.swimmer_ranking_share_cache enable row level security;
      grant select,insert,update on public.swimmer_ranking_share_cache to authenticated;
      create policy legacy_admin on public.swimmer_ranking_share_cache to authenticated using (public.is_swim_share_admin());
      insert into public.swimmer_ranking_share_cache values
        ('same_grade_2026','{"rankingCache":{"nationalRank|synthetic":{"found":true,"gradeRank":9}}}',now());
    `);
    await db.exec(readFileSync(path.join(__dirname,'../supabase/setup/weekly-ranking-cache.sql'),'utf8'));
    await db.exec(readFileSync(path.join(__dirname,'../supabase/migrations/20261125063347_admin_swimmer_rankings.sql'),'utf8'));
    await db.exec(readFileSync(path.join(__dirname,'../supabase/migrations/20261127061312_approved_coach_ranking_read.sql'),'utf8'));
  return {db,swimmer,admin,coach,pending};
}
module.exports={openRankingDatabase};
