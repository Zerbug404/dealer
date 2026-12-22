-- One JSON row describing a database: how many rows each table holds, a fingerprint of the
-- rows, and a fingerprint of the functions, access rules and grants. It holds no customer
-- data, so it can be shown on screen. Read-only.
with app_schemas as (
  select oid, nspname from pg_namespace
  where nspname !~ '^pg_'
    and nspname not in ('information_schema', 'auth', 'storage', 'extensions', 'graphql', 'graphql_public',
      'realtime', 'vault', 'supabase_migrations', 'supabase_functions', 'net', 'cron', 'pgbouncer')
), app_tables as (
  select c.oid, format('%I.%I', s.nspname, c.relname) as name
  from pg_class c join app_schemas s on s.oid = c.relnamespace
  where c.relkind in ('r', 'p') and not c.relispartition
), platform_tables as (
  select c.oid, format('%I.%I', n.nspname, c.relname) as name
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where (n.nspname, c.relname) in (('auth', 'users'), ('auth', 'identities'), ('auth', 'mfa_factors'),
    ('storage', 'buckets'), ('storage', 'objects'))
), row_checks as (
  -- query_to_xml runs one query per table without needing to create a function.
  select name, query_to_xml(format(
    'select count(*) as n, coalesce(md5(string_agg(md5(t::text), '''' order by md5(t::text))), '''') as h from %s t', name),
    false, true, '') as result
  from app_tables
  union all
  select name, query_to_xml(format('select count(*) as n, '''' as h from %s', name), false, true, '')
  from platform_tables
), rules as (
  select 'policy ' || format('%I.%I %I', schemaname, tablename, policyname) || concat_ws('|', permissive, roles::text, cmd, qual, with_check) as line
  from pg_policies where schemaname in (select nspname from app_schemas) or schemaname = 'storage'
  union all
  select 'function ' || pg_get_functiondef(p.oid) from pg_proc p join app_schemas s on s.oid = p.pronamespace where p.prokind in ('f', 'p')
  union all
  -- Its mode too, when it isn't the usual one: "A" also runs while others are off (0025).
  select 'trigger ' || pg_get_triggerdef(t.oid) || case t.tgenabled when 'O' then '' else ' ' || t.tgenabled::text end
    from pg_trigger t join pg_proc p on p.oid = t.tgfoid
    join app_schemas s on s.oid = p.pronamespace where not t.tgisinternal
  union all
  select 'constraint ' || c.conrelid::regclass || ' ' || c.conname || ' ' || pg_get_constraintdef(c.oid, true)
    from pg_constraint c join app_tables t on t.oid = c.conrelid
  union all
  select 'rls ' || t.name || c.relrowsecurity || c.relforcerowsecurity from app_tables t join pg_class c on c.oid = t.oid
  union all
  select 'grant ' || t.name || ' ' || case a.grantee when 0 then 'public' else a.grantee::regrole::text end || ' ' || a.privilege_type
    from app_tables t join pg_class c on c.oid = t.oid
    cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
  union all
  select 'schema grant ' || n.nspname || ' ' || case a.grantee when 0 then 'public' else a.grantee::regrole::text end || ' ' || a.privilege_type
    from pg_namespace n join app_schemas s on s.oid = n.oid
    cross join lateral aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a
  union all
  select 'column grant ' || t.name || '.' || att.attname || ' ' || case a.grantee when 0 then 'public' else a.grantee::regrole::text end || ' ' || a.privilege_type
    from app_tables t join pg_attribute att on att.attrelid = t.oid and att.attnum > 0 and not att.attisdropped
    cross join lateral aclexplode(att.attacl) a
  union all
  select 'execute ' || p.oid::regprocedure || ' ' || case a.grantee when 0 then 'public' else a.grantee::regrole::text end
    from pg_proc p join app_schemas s on s.oid = p.pronamespace
    cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
)
select json_build_object(
  'tables', (select json_object_agg(name, json_build_object(
      'rows', (xpath('//n/text()', result))[1]::text::bigint,
      'fingerprint', coalesce((xpath('//h/text()', result))[1]::text, '')) order by name) from row_checks),
  -- The start of each rule, to name it, and a fingerprint of the whole.
  'rules', (select json_agg(left(translate(line, E'\r\n', '  '), 90) || ' #' || md5(line) order by line collate "C") from rules),
  'hiddenByRowSecurity', (select count(*) from app_tables where row_security_active(oid)),
  'files', (select coalesce(json_agg(json_build_object('path', bucket_id || '/' || name,
      'bytes', (metadata ->> 'size')::bigint) order by bucket_id, name), '[]'::json) from storage.objects),
  'buckets', (select coalesce(json_agg(id order by id), '[]'::json) from storage.buckets),
  -- The standard dump skips Supabase's own schemas, so what we added there is written out here.
  'extras', coalesce((select json_agg(statement order by statement) from (
      select pg_get_triggerdef(t.oid) as statement
        from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
        join pg_proc p on p.oid = t.tgfoid join app_schemas s on s.oid = p.pronamespace
        where not t.tgisinternal and n.nspname in ('auth', 'storage')
      union all
      select format('create policy %I on %I.%I as %s for %s to %s', policyname, schemaname, tablename, permissive, cmd,
          (select string_agg(quote_ident(r), ', ') from unnest(roles) r))
        || coalesce(' using (' || qual || ')', '') || coalesce(' with check (' || with_check || ')', '')
        from pg_policies where schemaname in ('auth', 'storage')) e), '[]'::json)
) as manifest;
