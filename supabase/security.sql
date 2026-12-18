begin;

create schema if not exists activity_generator_private;
grant usage on schema activity_generator_private to service_role;

create table if not exists activity_generator_private.generations (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  usage_year integer not null,
  created_at timestamptz not null default now(),
  completed boolean not null default false
);
create index if not exists activity_generations_by_user_year
  on activity_generator_private.generations (user_id, usage_year);

create table if not exists activity_generator_private.attempts (
  key text primary key,
  attempts integer not null,
  expires_at timestamptz not null
);
create index if not exists activity_attempts_by_expiry
  on activity_generator_private.attempts (expires_at);

create table if not exists activity_generator_private.owner_sessions (
  token_hash text primary key,
  expires_at timestamptz not null
);

grant select, insert, update, delete on all tables in schema activity_generator_private to service_role;

alter table public.activity_generator_subscribers
  add column if not exists annual_limit integer check (annual_limit >= 0);

create or replace function public.activity_generator_set_limit(
  p_user uuid, p_limit integer, p_plan text, p_previous integer
) returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('activity-generator:' || p_user::text, 0));
  update public.activity_generator_subscribers
    set annual_limit = nullif(p_limit, case plan when 'plus' then 600 else 300 end)
    where user_id = p_user and active_until > now() and plan = p_plan
      and coalesce(annual_limit, case plan when 'plus' then 600 else 300 end) = p_previous;
  return found;
end;
$$;
revoke execute on function public.activity_generator_set_limit(uuid,integer,text,integer) from public, anon, authenticated;
grant execute on function public.activity_generator_set_limit(uuid,integer,text,integer) to service_role;

create or replace function public.activity_generator_usage(
  p_user uuid, p_reservation uuid default null, p_release boolean default false,
  p_complete boolean default false
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  current_year integer := extract(year from now() at time zone 'America/Sao_Paulo');
  quota integer;
  total integer;
begin
  if p_release then
    delete from activity_generator_private.generations
      where id = p_reservation and user_id = p_user and not completed;
    return null;
  end if;

  if p_reservation is not null then
    perform pg_advisory_xact_lock(hashtextextended('activity-generator:' || p_user::text, 0));
    delete from activity_generator_private.generations
      where user_id = p_user and not completed and created_at <= now() - interval '2 minutes';
  end if;
  select coalesce(annual_limit, case plan when 'plus' then 600 when 'standard' then 300 end)
    into quota from public.activity_generator_subscribers
    where user_id = p_user and active_until > now();
  if quota is null then
    return null;
  end if;
  if p_complete then
    update activity_generator_private.generations set completed = true
      where id = p_reservation and user_id = p_user;
    if not found then
      return null;
    end if;
  end if;
  select count(*) into total from activity_generator_private.generations
    where user_id = p_user and usage_year = current_year
      and (completed or created_at > now() - interval '2 minutes');

  if p_reservation is not null and not p_complete then
    if total >= quota then
      return jsonb_build_object('used', total, 'limit', quota, 'allowed', false);
    end if;
    insert into activity_generator_private.generations (id, user_id, usage_year)
      values (p_reservation, p_user, current_year);
    total := total + 1;
  end if;

  return jsonb_build_object('used', total, 'limit', quota, 'allowed', true);
end;
$$;

create or replace function public.activity_generator_attempt(
  p_key text, p_limit integer, p_seconds integer
) returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  checked_at timestamptz := clock_timestamp();
  total integer;
begin
  if random() < 0.02 then
    delete from activity_generator_private.attempts where expires_at <= checked_at;
  end if;
  insert into activity_generator_private.attempts as a (key, attempts, expires_at)
    values (p_key, 1, checked_at + make_interval(secs => p_seconds))
    on conflict (key) do update
    set attempts = case when a.expires_at <= checked_at then 1 else least(a.attempts + 1, p_limit + 1) end,
        expires_at = case when a.expires_at <= checked_at then excluded.expires_at else a.expires_at end
    returning attempts into total;
  return total <= p_limit;
end;
$$;

create or replace function public.activity_generator_owner_session(p_hash text, p_action text)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_action = 'create' then
    delete from activity_generator_private.owner_sessions where expires_at <= now();
    insert into activity_generator_private.owner_sessions (token_hash, expires_at)
      values (p_hash, now() + interval '1 hour');
    return true;
  elsif p_action = 'delete' then
    delete from activity_generator_private.owner_sessions where token_hash = p_hash;
    return true;
  end if;
  return exists(
    select 1 from activity_generator_private.owner_sessions
      where token_hash = p_hash and expires_at > now()
  );
end;
$$;

revoke execute on function public.activity_generator_usage(uuid, uuid, boolean, boolean) from public, anon, authenticated;
revoke execute on function public.activity_generator_attempt(text, integer, integer) from public, anon, authenticated;
revoke execute on function public.activity_generator_owner_session(text, text) from public, anon, authenticated;
grant execute on function public.activity_generator_usage(uuid, uuid, boolean, boolean) to service_role;
grant execute on function public.activity_generator_attempt(text, integer, integer) to service_role;
grant execute on function public.activity_generator_owner_session(text, text) to service_role;

do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    execute 'revoke execute on function public.rls_auto_enable() from public, anon, authenticated';
  end if;
end;
$$;

commit;
