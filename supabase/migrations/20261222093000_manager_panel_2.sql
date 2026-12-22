-- Manager panel, part 3: challan numbers that run on like the paper book, a challan of an
-- earlier day, the paper number typed by hand, and yesterday's attendance.

-- ---------- challan numbers ----------
-- CDB-YYYYMMDD-NNN keeps its shape, but NNN now runs on through the season instead of starting
-- again at 001 every day. It is read from the challans themselves, so opening a form uses up no
-- number and a deleted last challan gives its number back.
create or replace function private.challan_serial(p_no text)
returns integer
language sql immutable set search_path = ''
as $$ select substring(p_no from '^CDB-[0-9]{8}-([0-9]{1,6})$')::integer $$;

create or replace function private.challan_no(p_date date, p_serial integer)
returns text
language sql immutable set search_path = ''
as $$ select 'CDB-' || to_char(p_date, 'YYYYMMDD') || '-' || lpad(p_serial::text, greatest(3, length(p_serial::text)), '0') $$;

-- the days that share one run of numbers: the season of the date
create or replace function private.challan_span(p_date date)
returns daterange
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select daterange(s.start_date, s.end_date, '[]') from public.seasons s
     where p_date between s.start_date and s.end_date order by s.is_active desc, s.start_date desc limit 1),
    daterange(null, null))
$$;

-- another challan of the season that already has this serial
create or replace function private.challan_serial_taken(p_date date, p_serial integer, p_except uuid default null)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.sales_entries s
    where s.sale_date <@ private.challan_span(p_date) and private.challan_serial(s.challan_no) = p_serial
      and s.id is distinct from p_except)
$$;

create or replace function public.next_challan_number(_date date default current_date, _prefix text default null)
returns text
language plpgsql security definer set search_path = ''
as $$
declare v_date date := coalesce(_date, (now() at time zone 'Asia/Dhaka')::date);
begin
  return private.challan_no(v_date, (
    select coalesce(max(private.challan_serial(s.challan_no)), 0) + 1
    from public.sales_entries s where s.sale_date <@ private.challan_span(v_date)));
end $$;
revoke all on function public.next_challan_number(date, text) from public, anon;
grant execute on function public.next_challan_number(date, text) to authenticated, service_role;

-- every way of writing a challan ends here: a blank number gets the next one, and one serial
-- cannot be used twice in a season
create or replace function public.assign_sales_entry_challan_no()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_date date := coalesce(new.sale_date, (now() at time zone 'Asia/Dhaka')::date);
begin
  perform pg_advisory_xact_lock(hashtextextended('challan-no', 0));
  if new.challan_no is null or btrim(new.challan_no) = '' then
    new.challan_no := public.next_challan_number(v_date);
  elsif private.challan_serial_taken(v_date, private.challan_serial(new.challan_no)) then
    raise exception 'চালান নং % আগেই আছে, অন্য নম্বর দিন',
      translate(private.challan_serial(new.challan_no)::text, '0123456789', '০১২৩৪৫৬৭৮৯') using errcode = '23505';
  end if;
  return new;
end $$;
revoke all on function public.assign_sales_entry_challan_no() from public, anon, authenticated;

-- ---------- the manager's challan: any of the last 7 days, and the paper number ----------
drop function if exists public.manager_save_challan(uuid, uuid, text, text, uuid, text, integer, text);
create or replace function public.manager_save_challan(
  p_id uuid, p_customer_id uuid, p_customer_name text, p_driver_name text,
  p_brick_type_id uuid, p_custom_brick_name text, p_quantity integer, p_address text default null,
  p_date date default null, p_no integer default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_manager(array['/entries/new', '/challans']);
  v_name text := btrim(regexp_replace(normalize(coalesce(p_customer_name, ''), NFC), '\s+', ' ', 'g'));
  v_driver text := nullif(btrim(regexp_replace(coalesce(p_driver_name, ''), '\s+', ' ', 'g')), '');
  v_address text := nullif(btrim(regexp_replace(coalesce(p_address, ''), '\s+', ' ', 'g')), '');
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  v_old public.sales_entries;
  v_date date;
  v_serial integer;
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

  if p_id is not null then
    select * into v_old from public.sales_entries s
    where s.id = p_id and s.created_by = v_uid and s.status = 'pending' for update;
    if v_old.id is null then raise exception 'এই চালান আর বদলানো যাবে না'; end if;
  end if;

  v_date := coalesce(p_date, v_old.sale_date, v_today);
  if v_date is distinct from v_old.sale_date then
    if v_date > v_today then raise exception 'সামনের তারিখ দেওয়া যাবে না'; end if;
    if v_date < v_today - 7 then raise exception '৭ দিনের আগের চালান মালিককে দিতে বলুন'; end if;
    if public.is_month_closed(v_date) then raise exception 'এই মাস বন্ধ হয়ে গেছে, মালিককে বলুন'; end if;
  end if;
  if p_no is not null and (p_no < 1 or p_no > 999999) then raise exception 'চালান নম্বর ঠিক নেই'; end if;

  -- one number at a time, so two saves cannot take the same one
  perform pg_advisory_xact_lock(hashtextextended('challan-no', 0));
  v_serial := coalesce(p_no, private.challan_serial(v_old.challan_no));
  if v_serial is not null and private.challan_serial_taken(v_date, v_serial, p_id) then
    raise exception 'চালান নং % আগেই আছে, নম্বরটা মিলিয়ে নিন', translate(v_serial::text, '0123456789', '০১২৩৪৫৬৭৮৯');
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
      (coalesce(private.challan_no(v_date, v_serial), ''), v_customer, p_brick_type_id,
       case when v_brick = 'অন্যান্য' then btrim(p_custom_brick_name) end,
       p_quantity, 0, 0, 'regular', 'pending', v_date, v_driver, v_address, v_uid, null, 0)
    returning id, challan_no into v_id, v_no;
  else
    update public.sales_entries s
      set customer_id = v_customer, brick_type_id = p_brick_type_id,
          custom_brick_name = case when v_brick = 'অন্যান্য' then btrim(p_custom_brick_name) end,
          quantity = p_quantity, driver_name = v_driver, delivery_address = v_address,
          sale_date = v_date, challan_no = coalesce(private.challan_no(v_date, v_serial), s.challan_no)
      where s.id = p_id
      returning s.id, s.challan_no into v_id, v_no;
  end if;
  return jsonb_build_object('id', v_id, 'challan_no', v_no, 'new_customer', v_new);
end $$;

-- also the next number and the numbers left out among the last 30, to check against the paper book
create or replace function public.manager_challan_options()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  v_have integer[];
  v_min integer;
  v_max integer;
begin
  perform private.require_manager(array['/entries/new', '/challans']);
  select array_agg(private.challan_serial(s.challan_no)), min(private.challan_serial(s.challan_no)), max(private.challan_serial(s.challan_no))
    into v_have, v_min, v_max
    from public.sales_entries s where s.sale_date <@ private.challan_span(v_today) and private.challan_serial(s.challan_no) is not null;
  return jsonb_build_object(
    'customers', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'address', c.address) order by c.name), '[]') from public.customers c),
    'bricks', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) order by b.name), '[]') from public.brick_types b where b.is_active),
    'drivers', (select coalesce(jsonb_agg(d.driver_name order by d.last_at desc), '[]') from (
      select s.driver_name, max(s.created_at) as last_at from public.sales_entries s
      where btrim(coalesce(s.driver_name, '')) <> '' group by s.driver_name order by 2 desc limit 200) d),
    'today', v_today,
    'next_no', coalesce(v_max, 0) + 1,
    'missing', (select coalesce(jsonb_agg(n order by n), '[]') from generate_series(greatest(v_min, v_max - 29), v_max) n where not n = any (v_have))
  );
end $$;

-- ---------- attendance: today, or yesterday when it was not finished ----------
create or replace function private.attendance_day(p_date date)
returns date
language plpgsql stable set search_path = ''
as $$
declare v_today date := (now() at time zone 'Asia/Dhaka')::date;
begin
  if p_date is null then return v_today; end if;
  if p_date not in (v_today, v_today - 1) then raise exception 'শুধু আজকের আর গতকালের হাজিরা দেওয়া যায়, বাকিটা মালিককে বলুন'; end if;
  return p_date;
end $$;

drop function if exists public.manager_attendance_today();
create or replace function public.manager_attendance_today(p_date date default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_day date := private.attendance_day(p_date);
  v_today date := private.attendance_day(null);
  v_done boolean;
begin
  perform private.require_manager(array['/daily-workers']);
  v_done := exists (select 1 from public.agent_checkins k where k.kind = 'attendance' and k.check_date = v_day);
  return jsonb_build_object('date', v_day, 'today', v_today, 'finished', v_done,
    'yesterday_open', not exists (select 1 from public.agent_checkins k where k.kind = 'attendance' and k.check_date = v_today - 1)
      and exists (select 1 from public.workers w where w.role = 'daily' and w.active
        and (w.join_date is null or w.join_date <= v_today - 1) and (w.leave_date is null or w.leave_date >= v_today - 1)),
    'workers', (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', w.id, 'name', w.name,
      'present', case when a.id is null then v_done else a.present or a.is_half_day end,
      'half', coalesce(a.is_half_day, false),
      'check_in_at', a.check_in_at,
      'locked', a.created_by is not null and private.is_admin(a.created_by)) order by w.name), '[]')
    from public.workers w
    left join public.worker_attendance a on a.worker_id = w.id and a.date = v_day
    where w.role = 'daily' and w.active
      and (w.join_date is null or w.join_date <= v_day)
      and (w.leave_date is null or w.leave_date >= v_day)));
end $$;

drop function if exists public.manager_mark_attendance(uuid, boolean, boolean);
create or replace function public.manager_mark_attendance(p_worker_id uuid, p_present boolean, p_half boolean, p_date date default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_manager(array['/daily-workers']);
  v_day date := private.attendance_day(p_date);
  -- the arrival time is the moment of the tick, so a tick given a day later has none
  v_at timestamptz := case when v_day = private.attendance_day(null) then now() end;
  v_done boolean;
begin
  perform pg_advisory_xact_lock(hashtextextended('attendance:' || v_day, 0));
  if not exists (
    select 1 from public.workers w where w.id = p_worker_id and w.role = 'daily' and w.active
      and (w.join_date is null or w.join_date <= v_day) and (w.leave_date is null or w.leave_date >= v_day)
  ) then
    raise exception 'এই শ্রমিক সেদিন কাজের তালিকায় নেই';
  end if;
  if exists (
    select 1 from public.worker_attendance a where a.worker_id = p_worker_id and a.date = v_day
      and a.created_by is not null and private.is_admin(a.created_by)
  ) then
    raise exception 'এই হাজিরা মালিক দিয়েছেন, বদলাতে মালিককে বলুন';
  end if;
  v_done := exists (select 1 from public.agent_checkins k where k.kind = 'attendance' and k.check_date = v_day);

  if coalesce(p_present, false) or coalesce(p_half, false) then
    insert into public.worker_attendance as a (worker_id, date, present, is_half_day, check_in_at, created_by)
    values (p_worker_id, v_day, true, coalesce(p_half, false), v_at, v_uid)
    on conflict (worker_id, date) do update
      set present = true, is_half_day = excluded.is_half_day,
          check_in_at = coalesce(a.check_in_at, excluded.check_in_at);
  elsif v_done then
    insert into public.worker_attendance (worker_id, date, present, is_half_day, check_in_at, created_by)
    values (p_worker_id, v_day, false, false, null, v_uid)
    on conflict (worker_id, date) do update set present = false, is_half_day = false, check_in_at = null;
  else
    delete from public.worker_attendance a where a.worker_id = p_worker_id and a.date = v_day;
  end if;
  return public.manager_attendance_today(v_day);
end $$;

drop function if exists public.manager_finish_attendance();
create or replace function public.manager_finish_attendance(p_date date default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_manager(array['/daily-workers']);
  v_day date := private.attendance_day(p_date);
begin
  perform pg_advisory_xact_lock(hashtextextended('attendance:' || v_day, 0));
  -- already checked (by the owner or here): workers without a row are present, leave them so
  if exists (select 1 from public.agent_checkins k where k.kind = 'attendance' and k.check_date = v_day) then
    return public.manager_attendance_today(v_day);
  end if;
  insert into public.worker_attendance (worker_id, date, present, is_half_day, created_by)
  select w.id, v_day, false, false, v_uid from public.workers w
  where w.role = 'daily' and w.active
    and (w.join_date is null or w.join_date <= v_day) and (w.leave_date is null or w.leave_date >= v_day)
  on conflict (worker_id, date) do nothing;
  insert into public.agent_checkins (kind, check_date, done_by) values ('attendance', v_day, v_uid)
  on conflict (kind, check_date) do nothing;
  return public.manager_attendance_today(v_day);
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'private.challan_serial(text)', 'private.challan_no(date, integer)', 'private.challan_span(date)',
    'private.challan_serial_taken(date, integer, uuid)', 'private.attendance_day(date)'
  ] loop
    execute 'revoke all on function ' || f || ' from public, anon, authenticated';
  end loop;
  foreach f in array array[
    'manager_save_challan(uuid, uuid, text, text, uuid, text, integer, text, date, integer)',
    'manager_attendance_today(date)',
    'manager_mark_attendance(uuid, boolean, boolean, date)',
    'manager_finish_attendance(date)'
  ] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
