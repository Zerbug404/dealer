-- M0 ticket 8: team members, invite links and removing staff.

-- invitations ------------------------------------------------------------------
-- An owner creates a link for a role. Only the SHA-256 hash of the link's token is
-- stored, so the database never holds a working link. A link works once, for 7 days.

create table invitations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses (id) on delete cascade,
  role text not null check (role in ('owner', 'staff')),
  token_hash bytea not null unique check (length(token_hash) = 32),
  created_by uuid not null references users (id) on delete cascade,
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_by uuid references users (id) on delete set null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (expires_at > created_at),
  check (accepted_by is null or accepted_at is not null)
);

create index invitations_business_id_idx on invitations (business_id, created_at desc);

create trigger invitations_updated_at before update on invitations
  for each row execute function app.touch_updated_at();

-- Owners cannot be removed in M0, so a leaked owner link would be permanent.
-- Owner links therefore work for 24 hours instead of 7 days.
create or replace function app.invitation_expiry() returns trigger
  language plpgsql
  set search_path = ''
  as $$
  begin
    new.expires_at := now() + case new.role when 'owner' then interval '24 hours' else interval '7 days' end;
    return new;
  end
  $$;
create trigger invitations_expiry before insert on invitations
  for each row execute function app.invitation_expiry();

alter table invitations enable row level security;
alter table invitations force row level security;

-- Owners of the current business see, create and revoke its invitations. Accepting
-- goes through app.accept_invitation, because the person accepting is not a member yet.
create or replace function app.is_current_owner() returns boolean
  language sql stable security definer
  set search_path = ''
  as $$
    select exists (
      select 1 from public.memberships m
      where m.business_id = app.current_business_id()
        and m.user_id = app.current_user_id()
        and m.role = 'owner'
    )
  $$;
revoke execute on function app.is_current_owner() from public;
grant execute on function app.is_current_owner() to dealer_app;

create policy invitations_owner_select on invitations
  for select to dealer_app
  using (business_id = (select app.current_business_id()) and (select app.is_current_owner()));
create policy invitations_owner_insert on invitations
  for insert to dealer_app
  with check (
    business_id = (select app.current_business_id())
    and (select app.is_current_owner())
    and created_by = (select app.current_user_id())
    and accepted_at is null and accepted_by is null and revoked_at is null
  );
-- Updating means revoking an unused link; a revoked link cannot be brought back.
create policy invitations_owner_update on invitations
  for update to dealer_app
  using (
    business_id = (select app.current_business_id())
    and (select app.is_current_owner())
    and accepted_at is null and revoked_at is null
  )
  with check (business_id = (select app.current_business_id()) and revoked_at is not null);

-- Not token_hash: the hash is what the accept function takes, so the app never reads it.
grant select (id, business_id, role, created_by, expires_at, accepted_by, accepted_at, revoked_at,
  created_at, updated_at) on invitations to dealer_app;
grant insert (business_id, role, token_hash, created_by) on invitations to dealer_app;
grant update (revoked_at) on invitations to dealer_app;

-- memberships: owners remove staff ------------------------------------------------
-- Until now the app could only read memberships (0001). Owners can now delete staff
-- rows; owners cannot be removed, so a business always keeps its owners. Adding
-- members still goes only through app.create_business and app.accept_invitation.
create policy memberships_owner_delete_staff on memberships
  for delete to dealer_app
  using (
    business_id = (select app.current_business_id())
    and role = 'staff'
    and (select app.is_current_owner())
  );
grant delete on memberships to dealer_app;

-- Team list ------------------------------------------------------------------------
-- Members of the current business with their names. The users table shows each
-- person only their own row, so this definer function returns just these columns,
-- and only to members of the business.
create or replace function app.business_members()
  returns table (user_id uuid, name text, email text, avatar_url text, role text, joined_at timestamptz)
  language sql stable security definer
  set search_path = ''
  as $$
    select u.id, u.name, u.email, u.avatar_url, m.role, m.created_at
    from public.memberships m
    join public.users u on u.id = m.user_id
    where m.business_id = app.current_business_id()
    order by case m.role when 'owner' then 0 else 1 end, lower(coalesce(nullif(u.name, ''), u.email)), u.id
  $$;
revoke execute on function app.business_members() from public;
grant execute on function app.business_members() to dealer_app;

-- Opening and accepting a link ----------------------------------------------------
-- The status of a link, for the invite page. Shows only the business name and role.
-- Status: valid, expired, used, revoked, unavailable (business suspended) or invalid.
create or replace function app.invitation_preview(hash bytea)
  returns table (status text, business_name text, role text)
  language sql stable security definer
  set search_path = ''
  as $$
    select
      case
        when i.id is null then 'invalid'
        when i.accepted_at is not null then 'used'
        when i.revoked_at is not null then 'revoked'
        when b.status <> 'active' then 'unavailable'
        when i.expires_at <= now() then 'expired'
        else 'valid'
      end,
      case when i.id is not null and i.accepted_at is null and i.revoked_at is null
             and b.status = 'active' and i.expires_at > now() then b.name end,
      case when i.id is not null and i.accepted_at is null and i.revoked_at is null
             and b.status = 'active' and i.expires_at > now() then i.role end
    from (select 1) as one
    left join public.invitations i on i.token_hash = hash
    left join public.businesses b on b.id = i.business_id
  $$;
revoke execute on function app.invitation_preview(bytea) from public;
grant execute on function app.invitation_preview(bytea) to dealer_app;

-- Accepts a link for the person in app.user_id. Returns the status and, when the
-- person joined or was already a member, the business's store address.
-- Status: joined, already_member, or the preview statuses above.
create or replace function app.accept_invitation(hash bytea)
  returns table (status text, slug text)
  language plpgsql security definer
  set search_path = ''
  as $$
  declare
    person uuid := app.current_user_id();
    invite public.invitations;
    business public.businesses;
  begin
    if person is null or not exists (select 1 from public.users u where u.id = person) then
      raise exception 'no_user' using errcode = '42501';
    end if;

    select * into invite from public.invitations i where i.token_hash = hash for update;
    if not found then return query select 'invalid'::text, null::text; return; end if;
    select * into business from public.businesses b where b.id = invite.business_id;

    if exists (
      select 1 from public.memberships m where m.business_id = invite.business_id and m.user_id = person
    ) then
      -- The link stays usable for the person it was meant for.
      return query select 'already_member'::text,
        case when business.status = 'active' then business.slug end;
      return;
    end if;
    if invite.accepted_at is not null then return query select 'used'::text, null::text; return; end if;
    if invite.revoked_at is not null then return query select 'revoked'::text, null::text; return; end if;
    if business.status <> 'active' then return query select 'unavailable'::text, null::text; return; end if;
    if invite.expires_at <= now() then return query select 'expired'::text, null::text; return; end if;

    insert into public.memberships (business_id, user_id, role)
    values (invite.business_id, person, invite.role)
    on conflict (business_id, user_id) do nothing;
    if not found then
      -- Joined through another link at the same moment; leave this one unused.
      return query select 'already_member'::text, business.slug;
      return;
    end if;
    update public.invitations
      set accepted_by = person, accepted_at = now()
      where id = invite.id;
    return query select 'joined'::text, business.slug;
  end
  $$;
revoke execute on function app.accept_invitation(bytea) from public;
grant execute on function app.accept_invitation(bytea) to dealer_app;

do $$
declare
  api_role text;
begin
  foreach api_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = api_role) then
      execute format('revoke all on invitations from %I', api_role);
    end if;
  end loop;
end
$$;
