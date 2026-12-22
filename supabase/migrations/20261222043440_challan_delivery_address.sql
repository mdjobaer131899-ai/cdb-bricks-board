-- Where a challan's bricks go: optional, typed by the manager or the admin, printed on the challan.
alter table public.sales_entries add column if not exists delivery_address text;
comment on column public.sales_entries.delivery_address is 'where the bricks of this challan go (optional)';

-- manager_save_challan takes the address too; a new customer keeps it as his own address
drop function if exists public.manager_save_challan(uuid, uuid, text, text, uuid, text, integer);
create function public.manager_save_challan(
  p_id uuid, p_customer_id uuid, p_customer_name text, p_driver_name text,
  p_brick_type_id uuid, p_custom_brick_name text, p_quantity integer, p_address text default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_manager(array['/entries/new', '/challans']);
  v_name text := btrim(regexp_replace(normalize(coalesce(p_customer_name, ''), NFC), '\s+', ' ', 'g'));
  v_driver text := nullif(btrim(regexp_replace(coalesce(p_driver_name, ''), '\s+', ' ', 'g')), '');
  v_address text := nullif(btrim(regexp_replace(coalesce(p_address, ''), '\s+', ' ', 'g')), '');
  v_customer uuid := p_customer_id;
  v_brick text;
  v_ids uuid[];
  v_new boolean := false;
  v_id uuid;
  v_no text;
begin
  if p_quantity is null or p_quantity <= 0 then raise exception 'পরিমাণ লিখুন'; end if;
  select b.name into v_brick from public.brick_types b where b.id = p_brick_type_id and b.is_active;
  if v_brick is null then raise exception 'ইটের ধরন বেছে নিন'; end if;
  if v_brick = 'অন্যান্য' and btrim(coalesce(p_custom_brick_name, '')) = '' then
    raise exception 'ইটের ধরনের নাম লিখুন';
  end if;

  if p_id is not null and not exists (
    select 1 from public.sales_entries s where s.id = p_id and s.created_by = v_uid and s.status = 'pending'
  ) then
    raise exception 'এই চালান আর বদলানো যাবে না';
  end if;

  if v_customer is not null then
    if not exists (select 1 from public.customers c where c.id = v_customer) then
      raise exception 'গ্রাহক পাওয়া যায়নি, আবার বেছে নিন';
    end if;
  else
    if v_name = '' then raise exception 'গ্রাহকের নাম লিখুন'; end if;
    -- two saves of one new name at the same moment must not make two customers
    perform pg_advisory_xact_lock(hashtextextended('customer:' || private.name_key(v_name), 0));
    select array_agg(c.id) into v_ids from public.customers c where private.name_key(c.name) = private.name_key(v_name);
    if cardinality(v_ids) > 1 then
      raise exception 'এই নামে একাধিক গ্রাহক আছে, তালিকা থেকে বেছে নিন';
    elsif cardinality(v_ids) = 1 then
      v_customer := v_ids[1];
    else
      insert into public.customers (name, address, created_by) values (v_name, v_address, v_uid) returning id into v_customer;
      v_new := true;
    end if;
  end if;

  if p_id is null then
    insert into public.sales_entries
      (challan_no, customer_id, brick_type_id, custom_brick_name, quantity, unit_price, total_amount,
       sale_type, status, sale_date, driver_name, delivery_address, created_by, pay_mode, cash_received)
    values
      ('', v_customer, p_brick_type_id, case when v_brick = 'অন্যান্য' then btrim(p_custom_brick_name) end,
       p_quantity, 0, 0, 'regular', 'pending', (now() at time zone 'Asia/Dhaka')::date, v_driver, v_address, v_uid, null, 0)
    returning id, challan_no into v_id, v_no;
  else
    update public.sales_entries s
      set customer_id = v_customer, brick_type_id = p_brick_type_id,
          custom_brick_name = case when v_brick = 'অন্যান্য' then btrim(p_custom_brick_name) end,
          quantity = p_quantity, driver_name = v_driver, delivery_address = v_address
      where s.id = p_id and s.created_by = v_uid and s.status = 'pending'
      returning s.id, s.challan_no into v_id, v_no;
    if v_id is null then raise exception 'এই চালান আর বদলানো যাবে না'; end if;
  end if;
  return jsonb_build_object('id', v_id, 'challan_no', v_no, 'new_customer', v_new);
end $$;
revoke all on function public.manager_save_challan(uuid, uuid, text, text, uuid, text, integer, text) from public, anon;
grant execute on function public.manager_save_challan(uuid, uuid, text, text, uuid, text, integer, text) to authenticated;

create or replace function public.manager_challan_options()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_manager(array['/entries/new', '/challans']);
  return jsonb_build_object(
    'customers', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'address', c.address) order by c.name), '[]') from public.customers c),
    'bricks', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) order by b.name), '[]') from public.brick_types b where b.is_active),
    'drivers', (select coalesce(jsonb_agg(d.driver_name order by d.last_at desc), '[]') from (
      select s.driver_name, max(s.created_at) as last_at from public.sales_entries s
      where btrim(coalesce(s.driver_name, '')) <> '' group by s.driver_name order by 2 desc limit 200) d)
  );
end $$;

create or replace function public.manager_my_challans(p_date date default null, p_id uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_uid uuid := private.require_manager(array['/entries/new', '/challans']);
begin
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'challan_no', s.challan_no, 'sale_date', s.sale_date, 'created_at', s.created_at,
      'customer_id', s.customer_id, 'customer_name', c.name, 'driver_name', s.driver_name,
      'delivery_address', s.delivery_address,
      'brick_type_id', s.brick_type_id, 'brick_name', b.name, 'custom_brick_name', s.custom_brick_name,
      'quantity', s.quantity, 'status', s.status) order by s.created_at desc), '[]')
    from public.sales_entries s
    left join public.customers c on c.id = s.customer_id
    left join public.brick_types b on b.id = s.brick_type_id
    where s.created_by = v_uid
      and case when p_id is not null then s.id = p_id
               else s.sale_date = coalesce(p_date, (now() at time zone 'Asia/Dhaka')::date) end
  );
end $$;
