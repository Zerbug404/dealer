-- Deleting a product or variant that is on a confirmed, completed, declined or
-- cancelled order failed: the foreign key's "on delete set null (variant_id)" runs
-- as an update of order_items, and app.check_order_item_change refused every update
-- of a line whose order is no longer pending. Lines copy what they show (name, SKU,
-- price), so clearing only the variant link changes nothing the order shows, and is
-- allowed whatever the order's status. Members cannot make that change themselves:
-- they may update only quantity and line_total (0017 column grants).

create or replace function app.check_order_item_change() returns trigger
  language plpgsql security definer
  set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.variant_id is not null and new.variant_id is null
    and (to_jsonb(new) - 'variant_id' - 'updated_at')
      = (to_jsonb(old) - 'variant_id' - 'updated_at') then
    return new;
  end if;
  if exists (
    select 1 from public.orders o
    where o.business_id = old.business_id and o.id = old.order_id and o.status <> 'pending'
  ) then
    raise exception 'only a pending order can be edited' using errcode = '23514';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end
$$;

revoke execute on function app.check_order_item_change() from public;
do $$
declare
  api_role text;
begin
  foreach api_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = api_role) then
      execute format('revoke execute on function app.check_order_item_change() from %I', api_role);
    end if;
  end loop;
end
$$;
