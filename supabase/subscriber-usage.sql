create or replace function public.activity_generator_subscriber_usage(p_offset integer, p_size integer)
returns table (
  user_id uuid, username text, email text, active_until timestamptz, plan text,
  usage_year integer, completed bigint, pending bigint, quota integer, remaining bigint
)
language sql stable security invoker set search_path = '' as $$
  with page as (
    select s.user_id, s.username, s.email, s.active_until, s.plan,
      extract(year from now() at time zone 'America/Sao_Paulo')::integer as usage_year,
      coalesce(s.annual_limit, case s.plan when 'plus' then 600 when 'standard' then 300 end) as quota
    from public.activity_generator_subscribers s
    order by (s.active_until > now()) desc, s.username, s.user_id
    limit least(200, greatest(p_size, 1)) offset greatest(p_offset, 0)
  )
  select p.user_id, p.username, p.email, p.active_until, p.plan, p.usage_year,
    counts.completed, counts.pending, p.quota,
    case when p.active_until > now() then greatest(0, p.quota - counts.completed - counts.pending) else 0 end
  from page p
  cross join lateral (
    select count(*) filter (where g.completed) as completed,
      count(*) filter (where not g.completed and g.created_at > now() - interval '2 minutes') as pending
    from activity_generator_private.generations g
    where g.user_id = p.user_id and g.usage_year = p.usage_year
  ) counts
  order by (p.active_until > now()) desc, p.username, p.user_id;
$$;
revoke execute on function public.activity_generator_subscriber_usage(integer,integer) from public, anon, authenticated;
grant execute on function public.activity_generator_subscriber_usage(integer,integer) to service_role;

create or replace function public.activity_generator_edit_subscription(
  p_user uuid, p_plan text, p_expiry date, p_previous_plan text, p_previous_expiry timestamptz
) returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('activity-generator:' || p_user::text, 0));
  update public.activity_generator_subscribers
    set plan = p_plan, active_until = case
      when p_expiry = (active_until at time zone 'America/Sao_Paulo')::date then active_until
      else p_expiry::timestamp at time zone 'America/Sao_Paulo' end
    where user_id = p_user and plan = p_previous_plan and active_until = p_previous_expiry
      and p_plan in ('standard','plus') and p_expiry is not null;
  return found;
end;
$$;
revoke execute on function public.activity_generator_edit_subscription(uuid,text,date,text,timestamptz) from public, anon, authenticated;
grant execute on function public.activity_generator_edit_subscription(uuid,text,date,text,timestamptz) to service_role;
