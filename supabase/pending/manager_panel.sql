-- NOT APPLIED YET. Apply this first (the preview of feat/manager-panel needs it), then move it into
-- supabase/migrations with the version it was applied under.
-- Manager panel, part 1 (only adds things; the old app keeps working).
-- A manager writes challans (customer, driver, brick, quantity) and today's attendance of the
-- daily workers through these functions. None of them returns a price, a wage or a balance.
-- Part 2 (supabase/pending/manager_lockdown.sql) then closes the tables themselves.

alter table public.worker_attendance add column if not exists check_in_at timestamptz;
comment on column public.worker_attendance.check_in_at is 'when the manager ticked the worker in (server time)';

-- the caller must be a manager (not an admin) with one of these page permissions
create or replace function private.require_manager(p_pages text[])
returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null
     or not exists (select 1 from public.user_roles r where r.user_id = v_uid and r.role = 'manager')
     or private.is_admin(v_uid)
     or not exists (select 1 from public.page_permissions p where p.user_id = v_uid and p.page_key = any (p_pages))
  then
    raise exception 'এই কাজের অনুমতি নেই' using errcode = '42501';
  end if;
  return v_uid;
end $$;
revoke all on function private.require_manager(text[]) from public, anon, authenticated;

create or replace function private.name_key(p text)
returns text language sql immutable set search_path = ''
as $$ select lower(btrim(regexp_replace(normalize(coalesce(p, ''), NFC), '\s+', ' ', 'g'))) $$;
revoke all on function private.name_key(text) from public, anon, authenticated;

-- names for the challan form
create or replace function public.manager_challan_options()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_manager(array['/entries/new', '/challans']);
  return jsonb_build_object(
    'customers', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone) order by c.name), '[]') from public.customers c),
    'bricks', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) order by b.name), '[]') from public.brick_types b where b.is_active),
    'drivers', (select coalesce(jsonb_agg(d.driver_name order by d.last_at desc), '[]') from (
      select s.driver_name, max(s.created_at) as last_at from public.sales_entries s
      where btrim(coalesce(s.driver_name, '')) <> '' group by s.driver_name order by 2 desc limit 200) d)
  );
end $$;

-- p_id null = a new challan dated today (Dhaka); otherwise the manager's own pending challan.
-- Without p_customer_id the name is matched exactly; an unknown name becomes a new customer.
create or replace function public.manager_save_challan(
  p_id uuid, p_customer_id uuid, p_customer_name text, p_driver_name text,
  p_brick_type_id uuid, p_custom_brick_name text, p_quantity integer
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_manager(array['/entries/new', '/challans']);
  v_name text := btrim(regexp_replace(normalize(coalesce(p_customer_name, ''), NFC), '\s+', ' ', 'g'));
  v_driver text := nullif(btrim(regexp_replace(coalesce(p_driver_name, ''), '\s+', ' ', 'g')), '');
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
      insert into public.customers (name, created_by) values (v_name, v_uid) returning id into v_customer;
      v_new := true;
    end if;
  end if;

  if p_id is null then
    insert into public.sales_entries
      (challan_no, customer_id, brick_type_id, custom_brick_name, quantity, unit_price, total_amount,
       sale_type, status, sale_date, driver_name, created_by, pay_mode, cash_received)
    values
      ('', v_customer, p_brick_type_id, case when v_brick = 'অন্যান্য' then btrim(p_custom_brick_name) end,
       p_quantity, 0, 0, 'regular', 'pending', (now() at time zone 'Asia/Dhaka')::date, v_driver, v_uid, null, 0)
    returning id, challan_no into v_id, v_no;
  else
    update public.sales_entries s
      set customer_id = v_customer, brick_type_id = p_brick_type_id,
          custom_brick_name = case when v_brick = 'অন্যান্য' then btrim(p_custom_brick_name) end,
          quantity = p_quantity, driver_name = v_driver
      where s.id = p_id and s.created_by = v_uid and s.status = 'pending'
      returning s.id, s.challan_no into v_id, v_no;
    if v_id is null then raise exception 'এই চালান আর বদলানো যাবে না'; end if;
  end if;
  return jsonb_build_object('id', v_id, 'challan_no', v_no, 'new_customer', v_new);
end $$;

-- the manager's own challans of a day, or one of them by id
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

create or replace function public.manager_delete_challan(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := private.require_manager(array['/entries/new', '/challans']);
begin
  delete from public.sales_entries s where s.id = p_id and s.created_by = v_uid and s.status = 'pending';
  if not found then raise exception 'এই চালান আর মোছা যাবে না'; end if;
end $$;

-- today's attendance. Before the day is finished a worker without a row is simply not ticked yet;
-- after it, no row means present (the rule every wage account uses).
create or replace function public.manager_attendance_today()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  v_done boolean;
begin
  perform private.require_manager(array['/daily-workers']);
  v_done := exists (select 1 from public.agent_checkins k where k.kind = 'attendance' and k.check_date = v_today);
  return jsonb_build_object('date', v_today, 'finished', v_done, 'workers', (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', w.id, 'name', w.name,
      'present', case when a.id is null then v_done else a.present or a.is_half_day end,
      'half', coalesce(a.is_half_day, false),
      'check_in_at', a.check_in_at,
      'locked', a.created_by is not null and private.is_admin(a.created_by)) order by w.name), '[]')
    from public.workers w
    left join public.worker_attendance a on a.worker_id = w.id and a.date = v_today
    where w.role = 'daily' and w.active
      and (w.join_date is null or w.join_date <= v_today)
      and (w.leave_date is null or w.leave_date >= v_today)));
end $$;

create or replace function public.manager_mark_attendance(p_worker_id uuid, p_present boolean, p_half boolean)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_manager(array['/daily-workers']);
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  v_done boolean;
begin
  perform pg_advisory_xact_lock(hashtextextended('attendance:' || v_today, 0));
  if not exists (
    select 1 from public.workers w where w.id = p_worker_id and w.role = 'daily' and w.active
      and (w.join_date is null or w.join_date <= v_today) and (w.leave_date is null or w.leave_date >= v_today)
  ) then
    raise exception 'এই শ্রমিক আজ কাজের তালিকায় নেই';
  end if;
  if exists (
    select 1 from public.worker_attendance a where a.worker_id = p_worker_id and a.date = v_today
      and a.created_by is not null and private.is_admin(a.created_by)
  ) then
    raise exception 'এই হাজিরা মালিক দিয়েছেন, বদলাতে মালিককে বলুন';
  end if;
  v_done := exists (select 1 from public.agent_checkins k where k.kind = 'attendance' and k.check_date = v_today);

  if coalesce(p_present, false) or coalesce(p_half, false) then
    insert into public.worker_attendance as a (worker_id, date, present, is_half_day, check_in_at, created_by)
    values (p_worker_id, v_today, true, coalesce(p_half, false), now(), v_uid)
    on conflict (worker_id, date) do update
      set present = true, is_half_day = excluded.is_half_day,
          check_in_at = coalesce(a.check_in_at, excluded.check_in_at);
  elsif v_done then
    insert into public.worker_attendance (worker_id, date, present, is_half_day, check_in_at, created_by)
    values (p_worker_id, v_today, false, false, null, v_uid)
    on conflict (worker_id, date) do update set present = false, is_half_day = false, check_in_at = null;
  else
    delete from public.worker_attendance a where a.worker_id = p_worker_id and a.date = v_today;
  end if;
  return public.manager_attendance_today();
end $$;

-- everyone not ticked is absent, and the day counts as checked (stops the owner's reminder)
create or replace function public.manager_finish_attendance()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_manager(array['/daily-workers']);
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
begin
  perform pg_advisory_xact_lock(hashtextextended('attendance:' || v_today, 0));
  -- already checked (by the owner or here): workers without a row are present, leave them so
  if exists (select 1 from public.agent_checkins k where k.kind = 'attendance' and k.check_date = v_today) then
    return public.manager_attendance_today();
  end if;
  insert into public.worker_attendance (worker_id, date, present, is_half_day, created_by)
  select w.id, v_today, false, false, v_uid from public.workers w
  where w.role = 'daily' and w.active
    and (w.join_date is null or w.join_date <= v_today) and (w.leave_date is null or w.leave_date >= v_today)
  on conflict (worker_id, date) do nothing;
  insert into public.agent_checkins (kind, check_date, done_by) values ('attendance', v_today, v_uid)
  on conflict (kind, check_date) do nothing;
  return public.manager_attendance_today();
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'manager_challan_options()',
    'manager_save_challan(uuid, uuid, text, text, uuid, text, integer)',
    'manager_my_challans(date, uuid)',
    'manager_delete_challan(uuid)',
    'manager_attendance_today()',
    'manager_mark_attendance(uuid, boolean, boolean)',
    'manager_finish_attendance()'
  ] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
