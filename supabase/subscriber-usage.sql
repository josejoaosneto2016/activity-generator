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
    where s.active_until > now()
    order by s.username, s.user_id
    limit least(200, greatest(p_size, 1)) offset greatest(p_offset, 0)
  )
  select p.user_id, p.username, p.email, p.active_until, p.plan, p.usage_year,
    counts.completed, counts.pending, p.quota,
    greatest(0, p.quota - counts.completed - counts.pending)
  from page p
  cross join lateral (
    select count(*) filter (where g.completed) as completed,
      count(*) filter (where not g.completed and g.created_at > now() - interval '2 minutes') as pending
    from activity_generator_private.generations g
    where g.user_id = p.user_id and g.usage_year = p.usage_year
  ) counts
  order by p.username, p.user_id;
$$;
revoke execute on function public.activity_generator_subscriber_usage(integer,integer) from public, anon, authenticated;
grant execute on function public.activity_generator_subscriber_usage(integer,integer) to service_role;
