begin;

alter policy admin_rankings_read on public.swimmer_admin_rankings
  using ((select public.is_swim_coach_approved()));

commit;
