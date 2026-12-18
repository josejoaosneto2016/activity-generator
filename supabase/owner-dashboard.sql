alter table activity_generator_private.generations
  add column if not exists completed_at timestamptz;

create or replace function activity_generator_private.mark_completed()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  new.completed_at := clock_timestamp();
  return new;
end;
$$;

create or replace trigger activity_completed_at
before update of completed on activity_generator_private.generations
for each row when (new.completed and not old.completed)
execute function activity_generator_private.mark_completed();

create index if not exists activity_completed_by_date
  on activity_generator_private.generations ((coalesce(completed_at, created_at))) where completed;

create or replace function public.activity_generator_daily_total()
returns bigint language sql stable security invoker set search_path = '' as $$
  select count(*) from activity_generator_private.generations
  where completed
    and coalesce(completed_at,created_at) >= date_trunc('day',now(),'America/Sao_Paulo')
    and coalesce(completed_at,created_at) <= now();
$$;
revoke execute on function public.activity_generator_daily_total() from public, anon, authenticated;
grant execute on function public.activity_generator_daily_total() to service_role;
