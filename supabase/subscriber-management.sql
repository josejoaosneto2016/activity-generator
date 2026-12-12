alter table public.activity_generator_subscribers add column if not exists email text;

update public.activity_generator_subscribers as subscriber
set email = account.email
from auth.users as account
where subscriber.user_id = account.id and subscriber.email is null;

grant select, insert, update, delete on public.activity_generator_subscribers to service_role;
