begin;

create table public.swimmer_admin_rankings (
  swimmer_id uuid not null references public.swimmers(id) on delete cascade,
  stroke text not null,
  distance integer not null,
  course text not null check (course in ('長水路','短水路')),
  ranking_year integer not null check (ranking_year between 1900 and 9999),
  school_class text not null check (school_class in ('小学','中学','高校','大学','一般')),
  time_seconds numeric not null check (time_seconds > 0 and time_seconds <= 60060 and scale(time_seconds) <= 2),
  yamanashi_school_rank integer check (yamanashi_school_rank > 0),
  national_school_rank integer check (national_school_rank > 0),
  national_rank integer check (national_rank > 0),
  aqua_points integer check (aqua_points >= 0),
  source text not null check (source in ('screenshot','manual')),
  updated_at timestamptz not null default now(),
  primary key (swimmer_id, stroke, distance, course, ranking_year, school_class),
  check (
    (stroke='自由形' and distance in (50,100,200,400,800,1500))
    or (stroke in ('背泳ぎ','平泳ぎ','バタフライ') and distance in (50,100,200))
    or (stroke='個人メドレー' and (distance in (200,400) or (distance=100 and course='短水路')))
  ),
  check (num_nonnulls(yamanashi_school_rank, national_school_rank, national_rank, aqua_points) > 0)
);

alter table public.swimmer_admin_rankings enable row level security;
revoke all on public.swimmer_admin_rankings from public, anon, authenticated;
grant select, insert, update on public.swimmer_admin_rankings to authenticated;
create policy admin_rankings_read on public.swimmer_admin_rankings for select to authenticated
  using ((select public.is_swim_share_admin()));
create policy admin_rankings_insert on public.swimmer_admin_rankings for insert to authenticated
  with check ((select public.is_swim_share_admin()));
create policy admin_rankings_update on public.swimmer_admin_rankings for update to authenticated
  using ((select public.is_swim_share_admin())) with check ((select public.is_swim_share_admin()));

create function public.save_swimmer_admin_ranking(p_entry jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  incoming public.swimmer_admin_rankings;
  saved public.swimmer_admin_rankings;
begin
  if auth.uid() is null or public.is_swim_share_admin() is distinct from true then
    raise exception 'ランキングの保存は管理者専用です。' using errcode='42501';
  end if;
  incoming := jsonb_populate_record(null::public.swimmer_admin_rankings, p_entry);
  insert into public.swimmer_admin_rankings as r (
    swimmer_id,stroke,distance,course,ranking_year,school_class,time_seconds,
    yamanashi_school_rank,national_school_rank,national_rank,aqua_points,source
  ) values (
    incoming.swimmer_id,incoming.stroke,incoming.distance,incoming.course,incoming.ranking_year,incoming.school_class,
    incoming.time_seconds,incoming.yamanashi_school_rank,incoming.national_school_rank,
    incoming.national_rank,incoming.aqua_points,incoming.source
  )
  on conflict (swimmer_id,stroke,distance,course,ranking_year,school_class) do update set
    time_seconds=excluded.time_seconds,
    yamanashi_school_rank=coalesce(excluded.yamanashi_school_rank,r.yamanashi_school_rank),
    national_school_rank=coalesce(excluded.national_school_rank,r.national_school_rank),
    national_rank=coalesce(excluded.national_rank,r.national_rank),
    aqua_points=coalesce(excluded.aqua_points,r.aqua_points),
    source=excluded.source,
    updated_at=clock_timestamp()
  where (
    r.time_seconds=excluded.time_seconds or (
      (r.yamanashi_school_rank is null or excluded.yamanashi_school_rank is not null)
      and (r.national_school_rank is null or excluded.national_school_rank is not null)
      and (r.national_rank is null or excluded.national_rank is not null)
      and (r.aqua_points is null or excluded.aqua_points is not null)
    )
  ) and (
    r.time_seconds is distinct from excluded.time_seconds
    or r.yamanashi_school_rank is distinct from coalesce(excluded.yamanashi_school_rank,r.yamanashi_school_rank)
    or r.national_school_rank is distinct from coalesce(excluded.national_school_rank,r.national_school_rank)
    or r.national_rank is distinct from coalesce(excluded.national_rank,r.national_rank)
    or r.aqua_points is distinct from coalesce(excluded.aqua_points,r.aqua_points)
  )
  returning r.* into saved;

  if not found then
    -- ON CONFLICT locked the existing row even if the UPDATE filter skipped it.
    select r.* into strict saved from public.swimmer_admin_rankings r
      where (r.swimmer_id,r.stroke,r.distance,r.course,r.ranking_year,r.school_class)=
        (incoming.swimmer_id,incoming.stroke,incoming.distance,incoming.course,incoming.ranking_year,incoming.school_class);
    if saved.time_seconds is distinct from incoming.time_seconds then
      raise exception '記録タイムを変更する場合は、登録済みの順位・ポイントもすべて入力してください。' using errcode='22023';
    end if;
  end if;
  return to_jsonb(saved);
end;
$$;
revoke all on function public.save_swimmer_admin_ranking(jsonb) from public, anon, authenticated;
grant execute on function public.save_swimmer_admin_ranking(jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
