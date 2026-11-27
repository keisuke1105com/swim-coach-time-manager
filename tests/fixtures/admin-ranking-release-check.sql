-- Only run against a disposable database replayed from schema metadata.
\set ON_ERROR_STOP on
do $$ begin
 if current_database()<>'swim_release_catalog' or inet_server_addr() is not null
    or to_regclass('public.swimmer_admin_rankings') is not null then
   raise exception 'Use the fresh disposable swim_release_catalog database over a local socket';
 end if;
end $$;
insert into auth.users(id,email_confirmed_at) values
 ('00000000-0000-4000-8000-000000000001',now()),
 ('00000000-0000-4000-8000-000000000002',now()),
 ('00000000-0000-4000-8000-000000000003',now());
insert into public.swim_share_admins values ('00000000-0000-4000-8000-000000000001');
insert into swim_authz_private.coaches values
 ('00000000-0000-4000-8000-000000000002','approved'),
 ('00000000-0000-4000-8000-000000000003','pending');
insert into public.swimmers(id,name) values ('00000000-0000-4000-8000-000000000010','合成選手');
insert into public.swim_meets(id,name,meet_date) values ('00000000-0000-4000-8000-000000000011','合成大会','2026-11-01');
insert into public.swim_meet_swimmers(meet_id,swimmer_id)
 values ('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000010');
insert into public.swim_records(id,swimmer_id,stroke,distance,course,time_seconds,is_jo_qualified,laps)
 values ('00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000010','自由形',100,'長水路',57.25,true,'[{"distance":50,"time":28.5}]');
insert into public.swim_manual_laps(record_id,distance,cumulative_seconds)
 values ('00000000-0000-4000-8000-000000000012',50,28.50);
insert into public.swimmer_goals(swimmer_id,stroke,distance,course,target_seconds)
 values ('00000000-0000-4000-8000-000000000010','自由形',100,'長水路',56);
insert into public.swimmer_public_shares(swimmer_id,is_enabled,consent_confirmed_at)
 values ('00000000-0000-4000-8000-000000000010',true,now());
insert into public.swimmer_ranking_share_cache(job_key,progress)
 values ('same_grade_2026','{"rankingCache":{"synthetic":{"rank":91}}}');
insert into public.swim_jasf_matching_config(id,config) values (1,'{}');

create temp table release_before(name text primary key, data jsonb, structure jsonb);
create function pg_temp.release_snapshot() returns table(name text,data jsonb,structure jsonb)
language plpgsql as $$
declare item record;
begin
 for item in select c.oid,c.relname,c.relacl,c.relrowsecurity,c.relforcerowsecurity
 from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r'
 and c.relname<>'swimmer_admin_rankings'
 loop
   name:=item.relname;
   execute format('select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)),''[]'') from public.%I t',name) into data;
   structure:=jsonb_build_object('acl',item.relacl,'rls',item.relrowsecurity,'force',item.relforcerowsecurity,
      'columns',(select jsonb_agg(to_jsonb(a) order by a.attnum) from pg_attribute a where a.attrelid=item.oid),
      'constraints',(select jsonb_agg(pg_get_constraintdef(c.oid) order by c.conname) from pg_constraint c where c.conrelid=item.oid),
      'triggers',(select jsonb_agg(pg_get_triggerdef(t.oid) order by t.tgname) from pg_trigger t where t.tgrelid=item.oid and not t.tgisinternal),
      'indexes',(select jsonb_agg(i.indexdef order by i.indexname) from pg_indexes i where i.schemaname='public' and i.tablename=item.relname),
      'policies',(select jsonb_agg(to_jsonb(p) order by p.policyname) from pg_policies p where p.schemaname='public' and p.tablename=item.relname));
   return next;
 end loop;
end $$;
insert into release_before select * from pg_temp.release_snapshot();

\ir ../../supabase/migrations/20261125063347_admin_swimmer_rankings.sql
\ir ../../supabase/migrations/20261127061312_approved_coach_ranking_read.sql

select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',false);
set role authenticated;
select public.save_swimmer_admin_ranking('{"swimmer_id":"00000000-0000-4000-8000-000000000010","stroke":"自由形","distance":100,"course":"長水路","ranking_year":2026,"school_class":"高校","time_seconds":57.25,"national_rank":55,"aqua_points":536,"source":"manual"}');
do $$ begin
 if not exists(select 1 from public.swimmer_admin_rankings where national_rank=55 and aqua_points=536) then
   raise exception 'Admin ranking unavailable';
 end if;
end $$;
reset role;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}',false);
set role authenticated;
do $$ begin
 if not exists(select 1 from public.swim_records) or not exists(select 1 from public.swimmer_goals)
   or not exists(select 1 from public.swim_manual_laps) or not exists(select 1 from public.swimmer_admin_rankings where national_rank=55) then
   raise exception 'Coach read scope mismatch';
 end if;
 begin
   update public.swim_records set memo='合成コーチ権限確認' where swimmer_id='00000000-0000-4000-8000-000000000010';
   if not found then raise exception 'Coach cannot update existing record'; end if;
   raise sqlstate 'P0099' using message='Rollback synthetic record update';
 exception when sqlstate 'P0099' then null;
 end;
 begin
   perform public.save_swimmer_admin_ranking('{}');
   raise exception 'Coach save allowed';
 exception when insufficient_privilege then null;
 end;
end $$;
reset role;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}',false);
set role authenticated;
do $$ begin
 if exists(select 1 from public.swim_records) or exists(select 1 from public.swimmer_admin_rankings) then
   raise exception 'Pending read allowed';
 end if;
 begin
   perform public.save_swimmer_admin_ranking('{}');
   raise exception 'Pending save allowed';
 exception when insufficient_privilege then null;
 end;
end $$;
reset role;
do $$ begin
 if has_table_privilege('anon','public.swimmer_admin_rankings','SELECT') or
    has_function_privilege('anon','public.save_swimmer_admin_ranking(jsonb)','EXECUTE') then
   raise exception 'Anonymous ranking access allowed';
 end if;
 if exists(
   select 1 from release_before b full join pg_temp.release_snapshot() a using(name)
   where b.data is distinct from a.data or b.structure is distinct from a.structure
 ) then raise exception 'Existing data or table definitions changed'; end if;
end $$;
\echo PASS: catalog replay, synthetic data preservation, existing privileges and ranking role isolation
