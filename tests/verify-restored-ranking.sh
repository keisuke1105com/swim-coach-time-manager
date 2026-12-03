#!/usr/bin/env bash
# Run on the Mac that contains the offline restored database.
set -euo pipefail
cd "$(dirname "$0")/.."
container=${1:-swim-restore-20261128}
[[ "$container" =~ ^swim-restore-[0-9]{8}(-[0-9]{6})?$ ]] || { echo '復元専用コンテナ名を指定してください。'; exit 1; }
expected='none|0|false'
actual=$(docker inspect --format '{{.HostConfig.NetworkMode}}|{{len .HostConfig.PortBindings}}|{{range .Mounts}}{{if eq .Destination "/backup"}}{{.RW}}{{end}}{{end}}' "$container")
[[ "$actual" == "$expected" ]] || { echo '隔離設定が一致しません。'; exit 1; }
psql_local() { docker exec -i "$container" psql -X -h /tmp -U postgres -v ON_ERROR_STOP=1 "$@"; }
candidates=()
while IFS= read -r database; do
  if [[ "$(psql_local -d "$database" -Atqc "select (to_regclass('public.swimmers') is not null and to_regclass('public.swimmer_ranking_observations') is not null)::int")" == 1 ]]; then
    candidates+=("$database")
  fi
done < <(psql_local -d postgres -Atqc 'select datname from pg_database where not datistemplate and datallowconn')
[[ "${#candidates[@]}" == 1 ]] || { echo '復元済みDBを1件に特定できませんでした。'; exit 1; }
if {
  cat <<'SQL'
\set QUIET on
begin;
\echo CHECK: prerequisites and existing data
do $$ begin
  if inet_server_addr() is not null or to_regclass('public.swimmer_admin_rankings') is not null
    or to_regprocedure('public.save_swimmer_admin_ranking(jsonb)') is not null then
    raise exception 'Expected unmodified restore over a local socket';
  end if;
end $$;
create temp table scope(relation text primary key);
insert into scope values ('swimmers'),('swim_records'),('swim_manual_laps'),
 ('swim_video_analyses'),('jo_standards'),('swimmer_goals'),('swimmer_public_shares'),
 ('swimmer_ranking_observations'),('swimmer_ranking_share_cache'),('swim_meets');
create function pg_temp.digest_for(relation text) returns text language plpgsql as $$
declare d text;
begin
  execute format('select md5(coalesce(string_agg(md5(to_jsonb(t)::text),'''' order by md5(to_jsonb(t)::text)),'''')) from public.%I t',relation) into d;
  return d;
end $$;
create temp table before_data as select relation,pg_temp.digest_for(relation) as digest from scope;
select jsonb_build_object(
 'swimmers',(select count(*) from public.swimmers),
 'records',(select count(*) from public.swim_records),
 'manual_laps',(select count(*) from public.swim_manual_laps),
 'video',(select count(*) from public.swim_video_analyses),
 'goals',(select count(*) from public.swimmer_goals),
 'qr',(select count(*) from public.swimmer_public_shares),
 'observations',(select count(*) from public.swimmer_ranking_observations),
 'legacy_cache',(select count(*) from public.swimmer_ranking_share_cache)
) as restored_counts;
select user_id as restore_admin from public.swim_share_admins order by user_id limit 1 \gset
select user_id as restore_coach from swim_authz_private.coaches where status='approved' order by user_id limit 1 \gset
select gen_random_uuid() as restore_pending \gset
select id as restore_swimmer from public.swimmers order by id limit 1 \gset
create temp table ranking_probe(payload jsonb);
insert into ranking_probe values (jsonb_build_object('swimmer_id',:'restore_swimmer',
 'stroke','自由形','distance',100,'course','長水路','ranking_year',2026,
 'school_class','高校','time_seconds',62.34,'national_rank',360,'source','manual'));
grant select on ranking_probe to authenticated;
\echo CHECK: ranking migrations
SQL
  for migration in supabase/migrations/20261125063347_admin_swimmer_rankings.sql supabase/migrations/20261127061312_approved_coach_ranking_read.sql; do
    sed -E '/^[[:space:]]*(begin|commit);[[:space:]]*$/d' "$migration"
  done
  cat <<'SQL'
\echo CHECK: administrator insert, edit and read
set local role authenticated;
set local request.jwt.claim.sub to :'restore_admin';
select set_config('request.jwt.claims',jsonb_build_object('sub',:'restore_admin','role','authenticated')::text,true) as claims \gset
select (public.save_swimmer_admin_ranking(payload)->>'national_rank')::int as inserted from ranking_probe \gset
select (public.save_swimmer_admin_ranking(payload||'{"national_rank":359}')->>'national_rank')::int as edited from ranking_probe \gset
select ((:inserted=360 and :edited=359 and (select count(*) from public.swimmer_admin_rankings where national_rank=359)=1)) as admin_ok \gset
\if :admin_ok
\else
  select 1/0;
\endif
\echo CHECK: approved coach read and save denial
set local request.jwt.claim.sub to :'restore_coach';
select set_config('request.jwt.claims',jsonb_build_object('sub',:'restore_coach','role','authenticated')::text,true) as claims \gset
do $$ begin
  if not exists(select 1 from public.swimmer_admin_rankings where national_rank=359) then raise exception 'Coach read failed'; end if;
  update public.swimmer_admin_rankings set national_rank=1;
  if found then raise exception 'Coach update allowed'; end if;
  begin
    perform public.save_swimmer_admin_ranking((select payload from ranking_probe));
    raise exception 'Coach save allowed';
  exception when insufficient_privilege then null; end;
end $$;
\echo CHECK: unapproved and anonymous denial
set local request.jwt.claim.sub to :'restore_pending';
select set_config('request.jwt.claims',jsonb_build_object('sub',:'restore_pending','role','authenticated')::text,true) as claims \gset
do $$ begin
  if exists(select 1 from public.swimmer_admin_rankings) then raise exception 'Unapproved read allowed'; end if;
  begin
    perform public.save_swimmer_admin_ranking((select payload from ranking_probe));
    raise exception 'Unapproved save allowed';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$ begin
  begin
    perform count(*) from public.swimmer_admin_rankings;
    raise exception 'Anonymous read allowed';
  exception when insufficient_privilege then null; end;
  begin
    perform public.save_swimmer_admin_ranking('{}');
    raise exception 'Anonymous save allowed';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
\echo CHECK: checksum comparison (values withheld)
do $$ begin
  if exists(select 1 from before_data where digest is distinct from pg_temp.digest_for(relation))
     then raise exception 'Existing data changed'; end if;
end $$;
rollback;
do $$ begin
  if to_regclass('public.swimmer_admin_rankings') is not null then raise exception 'Rollback did not remove test table'; end if;
end $$;
\echo PASS: restored DB migrations, role permissions, existing data and rollback
SQL
} | psql_local -d "${candidates[0]}" -qAt 2>/dev/null; then
  :
else
  echo 'FAIL: 最後の CHECK で停止しました。行データやDBエラー詳細は表示していません。'
  exit 1
fi
