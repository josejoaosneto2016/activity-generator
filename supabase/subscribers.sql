create table if not exists public.activity_generator_subscribers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_.-]{3,40}$'),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 60),
  plan text not null check (plan in ('standard', 'plus')),
  active_until timestamptz not null
);
alter table public.activity_generator_subscribers enable row level security;
revoke all on public.activity_generator_subscribers from public, anon, authenticated;
grant select on public.activity_generator_subscribers to authenticated;
create policy "Assinantes leem apenas o próprio cadastro ativo"
on public.activity_generator_subscribers for select to authenticated
using ((select auth.uid()) = user_id and active_until > now());
