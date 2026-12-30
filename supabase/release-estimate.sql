create table public.activity_generator_release (
  singleton boolean primary key default true check (singleton),
  estimate text not null check (char_length(estimate) <= 100)
);
alter table public.activity_generator_release enable row level security;
revoke all on public.activity_generator_release from public, anon, authenticated;
grant select on public.activity_generator_release to anon, authenticated;
grant select, insert, update on public.activity_generator_release to service_role;
create policy read_release_estimate on public.activity_generator_release
  for select to anon, authenticated using (true);
