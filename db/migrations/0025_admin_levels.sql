-- 0025 Admin levels, founder protection and the admin access log (docs/specs/M6-launch.md,
-- ticket 12; decision 0014; needs approval for dealer-dev)
--
-- Every admin has a level: 'super' may do everything, 'restricted' may only look. One
-- super admin can be marked as the founder, whom the database refuses to remove or
-- demote. Every change to platform_admins is logged by a trigger, also when it is made
-- by hand. An admin gets in only with the one authenticator approved for them, so a stolen
-- session can't add its own. The app still cannot change platform_admins: appointing admins
-- from a screen comes later, as definer functions that call app.require_super_admin().

-- No database had an admin when this was written. One added since would lose suspending and
-- need an approved authenticator, so stop and decide by hand instead of demoting in silence.
do $$
begin
  if exists (select 1 from platform_admins) then
    raise exception 'platform_admins is not empty: choose each admin''s level and authenticator first';
  end if;
end
$$;

-- The least access unless a level is given.
alter table platform_admins
  add column level text not null default 'restricted' check (level in ('super', 'restricted')),
  add column is_founder boolean not null default false,
  -- The Supabase Auth factor (auth.mfa_factors.id) approved for this admin. Without it,
  -- or with any other finished factor on the account, the admin functions refuse them.
  add column authenticator_id uuid,
  add constraint platform_admins_founder_is_super check (not is_founder or level = 'super');
create unique index platform_admins_one_founder on platform_admins (is_founder) where is_founder;

-- Who got, changed or lost admin access. Rows are only ever added. No business_id: it is
-- about people, like platform_admins.
create table admin_access_log (
  id uuid primary key default gen_random_uuid(),
  subject_user_id uuid not null references users (id),
  change text not null check (change in ('added', 'changed', 'authenticator_changed', 'removed')),
  old_level text check (old_level in ('super', 'restricted')),
  new_level text check (new_level in ('super', 'restricted')),
  -- Whether the person was the founder after the change.
  is_founder boolean not null,
  -- Who did it, or null when it was done by hand in the database.
  actor_user_id uuid references users (id),
  -- The database role that connected: tells the app from a person with database access.
  database_role text not null,
  reason text check (char_length(btrim(reason)) between 1 and 500),
  occurred_at timestamptz not null default clock_timestamp()
);
create index admin_access_log_time_idx on admin_access_log (occurred_at desc);
create index admin_access_log_subject_idx on admin_access_log (subject_user_id);
create index admin_access_log_actor_idx on admin_access_log (actor_user_id);

alter table admin_access_log enable row level security;
alter table admin_access_log force row level security;

-- Both logs are append-only; the message now names the table.
create or replace function app.keep_audit_log() returns trigger
  language plpgsql
  set search_path = ''
  as $$ begin raise exception '% is append-only', tg_table_name using errcode = '42501'; end $$;
create trigger admin_access_log_append_only before update or delete or truncate on admin_access_log
  for each statement execute function app.keep_audit_log();

-- The founder keeps their row, level and mark, whoever asks. This also stops the person's
-- account from being deleted, because that would remove the row. Handing over the founder
-- role takes a migration that disables this trigger on purpose.
create or replace function app.protect_founder() returns trigger
  language plpgsql
  set search_path = ''
  as $$
  begin
    if tg_op = 'TRUNCATE' then
      raise exception 'platform_admins cannot be emptied' using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' and new.user_id <> old.user_id then
      raise exception 'an admin row cannot move to another person' using errcode = '42501';
    end if;
    if old.is_founder and (tg_op = 'DELETE' or not new.is_founder or new.level <> 'super') then
      raise exception 'the founder cannot be removed or demoted' using errcode = '42501';
    end if;
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end
  $$;
create trigger platform_admins_protect_founder before update or delete on platform_admins
  for each row execute function app.protect_founder();
create trigger platform_admins_no_truncate before truncate on platform_admins
  for each statement execute function app.protect_founder();

-- Logs each change in the same transaction. A reason is read from
-- app.admin_change_reason, set with set_config(..., true) beside the change.
create or replace function app.log_admin_access() returns trigger
  language plpgsql security definer
  set search_path = ''
  as $$
  declare
    given_reason constant text := nullif(btrim(current_setting('app.admin_change_reason', true)), '');
  begin
    if tg_op <> 'UPDATE' or new.level <> old.level or new.is_founder <> old.is_founder then
      insert into public.admin_access_log (
        subject_user_id, change, old_level, new_level, is_founder, actor_user_id, database_role, reason
      ) values (
        case tg_op when 'DELETE' then old.user_id else new.user_id end,
        case tg_op when 'INSERT' then 'added' when 'DELETE' then 'removed' else 'changed' end,
        case tg_op when 'INSERT' then null else old.level end,
        case tg_op when 'DELETE' then null else new.level end,
        case tg_op when 'DELETE' then false else new.is_founder end,
        app.current_user_id(), session_user, given_reason
      );
    end if;
    -- Its own entry, so a change of level in the same statement can't hide it.
    if tg_op = 'UPDATE' and new.authenticator_id is distinct from old.authenticator_id then
      insert into public.admin_access_log (
        subject_user_id, change, old_level, new_level, is_founder, actor_user_id, database_role, reason
      ) values (
        new.user_id, 'authenticator_changed', new.level, new.level, new.is_founder,
        app.current_user_id(), session_user, given_reason
      );
    end if;
    return null;
  end
  $$;
create trigger platform_admins_log after insert or update or delete on platform_admins
  for each row execute function app.log_admin_access();

-- Replica mode (session_replication_role) skips ordinary triggers; these always run.
alter table platform_admins enable always trigger platform_admins_protect_founder;
alter table platform_admins enable always trigger platform_admins_no_truncate;
alter table platform_admins enable always trigger platform_admins_log;
alter table admin_access_log enable always trigger admin_access_log_append_only;
alter table audit_log enable always trigger audit_log_append_only;

-- The caller's own level, or null when they are not an admin. Also null unless the approved
-- authenticator is the only finished one on the account and is the one that raised this
-- session to two-step: Supabase clears sessions.factor_id when a factor is removed, so
-- adding another one, using it and removing it again opens nothing. Ending a session ends
-- its admin access at once. Says nothing about others.
create or replace function app.my_admin_level() returns text
  language sql stable security definer
  set search_path = ''
  as $$
    select a.level from public.platform_admins a
    where a.user_id = app.current_user_id()
      and a.authenticator_id is not null
      and (
        select array_agg(f.id) from auth.mfa_factors f
        where f.user_id = a.user_id and f.status::text = 'verified'
      ) = array[a.authenticator_id]
      and exists (
        select 1 from auth.sessions s
        where s.id = nullif(current_setting('app.session_id', true), '')::uuid
          and s.user_id = a.user_id
          and s.aal::text = 'aal2'
          and s.factor_id = a.authenticator_id
      )
  $$;

-- As in 0021, and with the approved authenticator only.
create or replace function app.require_platform_admin() returns void
  language plpgsql stable security definer
  set search_path = ''
  as $$
  begin
    if not app.is_platform_admin() then
      raise exception 'not a platform admin' using errcode = '42501';
    end if;
    -- Set by withAdmin after it checks the session. Catches code that forgets to.
    if current_setting('app.two_step', true) is distinct from 'on' then
      raise exception 'two-step sign-in required' using errcode = '42501';
    end if;
    if app.my_admin_level() is null then
      raise exception 'authenticator not approved' using errcode = '42501';
    end if;
  end
  $$;

-- For everything that changes something. Internal.
create or replace function app.require_super_admin() returns void
  language plpgsql stable security definer
  set search_path = ''
  as $$
  begin
    perform app.require_platform_admin();
    if app.my_admin_level() is distinct from 'super' then
      raise exception 'super admin required' using errcode = '42501';
    end if;
  end
  $$;

-- As in 0021, but only for super admins.
create or replace function app.admin_set_business_status(
  target_business uuid, new_status text, change_reason text
) returns text
  language plpgsql volatile security definer
  set search_path = ''
  as $$
  declare
    was text;
  begin
    perform app.require_super_admin();
    if new_status is null or new_status not in ('active', 'suspended') then
      raise exception 'invalid status' using errcode = '22023';
    end if;
    select b.status into was from public.businesses b where b.id = target_business for update;
    if was is null then return 'missing'; end if;
    if was = new_status then return 'unchanged'; end if;
    update public.businesses b set status = new_status where b.id = target_business;
    insert into public.audit_log (business_id, actor_user_id, action, reason)
    values (
      target_business, app.current_user_id(),
      case new_status when 'suspended' then 'business_suspended' else 'business_restored' end,
      btrim(change_reason)
    );
    return 'changed';
  end
  $$;

-- The access log, newest first, for super admins.
create or replace function app.admin_access_log(page_size integer, page_offset integer)
  returns table (
    id uuid, occurred_at timestamptz, subject_name text, subject_email text, change text,
    old_level text, new_level text, is_founder boolean, actor_name text, actor_email text,
    reason text, total bigint
  )
  language plpgsql stable security definer
  set search_path = ''
  as $$
  begin
    perform app.require_super_admin();
    return query
      select l.id, l.occurred_at, s.name, s.email, l.change, l.old_level, l.new_level,
        l.is_founder, u.name, u.email, l.reason, count(*) over ()
      from public.admin_access_log l
      join public.users s on s.id = l.subject_user_id
      left join public.users u on u.id = l.actor_user_id
      order by l.occurred_at desc, l.id
      limit least(greatest(coalesce(page_size, 25), 1), 100)
      offset greatest(coalesce(page_offset, 0), 0);
  end
  $$;

-- Rights: the app role may call the functions the screens use, nothing else.
do $$
declare
  fn text;
  other_role text;
  internal constant text[] := array[
    'app.protect_founder()', 'app.log_admin_access()', 'app.require_super_admin()',
    'app.require_platform_admin()'
  ];
  callable constant text[] := array[
    'app.my_admin_level()', 'app.admin_access_log(integer, integer)',
    'app.admin_set_business_status(uuid, text, text)'
  ];
begin
  revoke all on public.admin_access_log from public;
  foreach fn in array internal || callable loop
    execute format('revoke execute on function %s from public', fn);
  end loop;
  foreach other_role in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = other_role) then
      -- Supabase gives service_role every table by default: 0021 missed that.
      execute format(
        'revoke all on public.platform_admins, public.audit_log, public.admin_access_log from %I',
        other_role
      );
      foreach fn in array internal || callable loop
        execute format('revoke execute on function %s from %I', fn, other_role);
      end loop;
    end if;
  end loop;
  foreach fn in array callable loop
    execute format('grant execute on function %s to dealer_app', fn);
  end loop;

  -- They read tables with forced row-level security (as in 0001 and 0014).
  if exists (
    select 1 from pg_proc p join pg_roles r on r.oid = p.proowner
    where p.oid = any ((internal || callable)::regprocedure[]) and not (r.rolsuper or r.rolbypassrls)
  ) then
    raise exception 'Run migrations as a superuser or a role with BYPASSRLS (on Supabase: postgres)';
  end if;
end
$$;
