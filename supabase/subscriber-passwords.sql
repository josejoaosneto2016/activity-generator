create table activity_generator_private.subscriber_passwords (
  user_id uuid primary key references public.activity_generator_subscribers(user_id) on delete cascade,
  verifier text not null check (verifier ~ '^[a-f0-9]{32}:[a-f0-9]{64}$')
);
create table activity_generator_private.subscriber_sessions (
  token_hash text primary key,
  user_id uuid not null references activity_generator_private.subscriber_passwords(user_id) on delete cascade,
  expires_at timestamptz not null
);
alter table activity_generator_private.subscriber_passwords enable row level security;
alter table activity_generator_private.subscriber_sessions enable row level security;
revoke all on activity_generator_private.subscriber_passwords, activity_generator_private.subscriber_sessions from public, anon, authenticated;
grant select,insert,update,delete on activity_generator_private.subscriber_passwords, activity_generator_private.subscriber_sessions to service_role;

create function public.activity_generator_password(p_action text, p_user uuid default null,
  p_email text default null, p_verifier text default null, p_hash text default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  account public.activity_generator_subscribers%rowtype;
  stored text;
begin
  if p_action = 'logout' then
    delete from activity_generator_private.subscriber_sessions where token_hash = p_hash;
    return 'true'::jsonb;
  elsif p_action = 'session' then
    select s.* into account from public.activity_generator_subscribers s
      join activity_generator_private.subscriber_sessions t on t.user_id = s.user_id
      where t.token_hash = p_hash and t.expires_at > now() and s.active_until > now();
    if not found then return 'null'::jsonb; end if;
    return jsonb_build_object('userId', account.user_id, 'username', account.username,
      'name', account.display_name, 'plan', account.plan, 'expiresAt', floor(extract(epoch from account.active_until)*1000));
  elsif p_action = 'lookup' then
    select p.verifier, s.user_id, s.username into stored, account.user_id, account.username from public.activity_generator_subscribers s
      join activity_generator_private.subscriber_passwords p on p.user_id = s.user_id
      where s.email = p_email and s.active_until > now();
    return jsonb_build_object('verifier',stored,'id',account.user_id,'username',account.username);
  end if;
  select * into account from public.activity_generator_subscribers
    where user_id = p_user and active_until > now() and email = p_email for update;
  if not found then return 'false'::jsonb; end if;
  if p_action = 'save' then
    insert into activity_generator_private.subscriber_passwords values (p_user,p_verifier)
      on conflict (user_id) do update set verifier = excluded.verifier;
    delete from activity_generator_private.subscriber_sessions where user_id = p_user;
    return 'true'::jsonb;
  elsif p_action = 'login' and exists(select 1 from activity_generator_private.subscriber_passwords
      where user_id = p_user and verifier = p_verifier) then
    delete from activity_generator_private.subscriber_sessions where expires_at <= now();
    insert into activity_generator_private.subscriber_sessions values (p_hash,p_user,now()+interval '1 hour');
    return 'true'::jsonb;
  end if;
  return 'false'::jsonb;
end;
$$;
revoke execute on function public.activity_generator_password(text,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.activity_generator_password(text,uuid,text,text,text) to service_role;
