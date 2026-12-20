-- M0 ticket 4: keep public.users in step with Supabase Auth.
-- A row is created when someone first signs in and updated when their email
-- changes there; it is deleted with the Auth user. The app cannot create users.

-- Some Auth users have no email (for example phone sign-in later), so email may be null.
alter table users alter column email drop not null;
alter table users
  add constraint users_auth_user_fk foreign key (id) references auth.users (id) on delete cascade;

create or replace function app.sync_user_from_auth() returns trigger
  language plpgsql security definer
  set search_path = ''
  as $$
  declare
    -- Profile data can be edited by the signed-in person through the Auth API,
    -- so treat it as untrusted: limit the name and accept only Google photo URLs.
    profile_name text := left(trim(coalesce(
      new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', '')), 120);
    profile_avatar text := coalesce(
      new.raw_user_meta_data ->> 'avatar_url', new.raw_user_meta_data ->> 'picture');
  begin
    if profile_avatar is null
       or profile_avatar !~ '^https://lh3\.googleusercontent\.com/[A-Za-z0-9/_=.-]+$'
       or length(profile_avatar) > 500 then
      profile_avatar := null;
    end if;

    insert into public.users (id, email, name, avatar_url)
    values (new.id, nullif(lower(trim(new.email)), ''), profile_name, profile_avatar)
    on conflict (id) do update
      set email = excluded.email,
          name = case when public.users.name = '' then excluded.name else public.users.name end,
          avatar_url = coalesce(public.users.avatar_url, excluded.avatar_url);
    return new;
  end
  $$;

revoke execute on function app.sync_user_from_auth() from public;

create trigger dealer_sync_user
  after insert or update of email, raw_user_meta_data on auth.users
  for each row execute function app.sync_user_from_auth();
