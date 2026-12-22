-- Manager panel, part 2. NOT APPLIED YET. Apply only after feat/manager-panel is live on main
-- (the older app reads these tables directly as a manager), then move this file into
-- supabase/migrations with the version it was applied under.
--
-- A manager now works only through the manager_* functions, so no table with a price, a wage,
-- a customer account or any money is readable or writable with a manager's login.

-- used by some 80 policies as "any staff"; from now on that means the admin
create or replace function private.has_any_role(_user_id uuid)
returns boolean
language sql stable security definer set search_path to 'public'
as $$ select private.is_admin(_user_id) $$;
comment on function private.has_any_role(uuid) is 'admin only since the manager panel; managers use the public.manager_* functions';

-- policies that named the manager role directly (seasons stays open: the app needs it to start)
alter policy "Authenticated can view brick types" on public.brick_types using (private.is_admin(auth.uid()));
alter policy "Authenticated can view sales entries" on public.sales_entries using (private.is_admin(auth.uid()));
alter policy "je_read_auth" on public.journal_entries using (private.is_admin(auth.uid()));
alter policy "jl_read_auth" on public.journal_lines using (private.is_admin(auth.uid()));
alter policy "accounts_read_auth" on public.accounts using (private.is_admin(auth.uid()));
alter policy "auth read suppliers" on public.suppliers using (private.is_admin(auth.uid()));
alter policy "auth read supplier_payments" on public.supplier_payments using (private.is_admin(auth.uid()));
alter policy "auth can read opening balances" on public.opening_balances using (private.is_admin(auth.uid()));
alter policy "auth can read opening payments" on public.opening_payments using (private.is_admin(auth.uid()));
alter policy "challan_counters_auth" on public.challan_counters
  using (private.is_admin(auth.uid())) with check (private.is_admin(auth.uid()));

-- a manager's own rows are changed only through the functions
drop policy if exists "Users can create their own sales entries" on public.sales_entries;
drop policy if exists "Creators can update their pending entries" on public.sales_entries;
drop policy if exists "Creators can delete their pending entries" on public.sales_entries;
alter policy "Creators delete own collections" on public.collections
  using (private.is_admin(auth.uid()) and not cash_sale);
alter policy "wa_update" on public.worker_attendance
  using (private.is_admin(auth.uid())) with check (private.is_admin(auth.uid()));
alter policy "wa_delete" on public.worker_attendance using (private.is_admin(auth.uid()));
alter policy "pot counts change" on public.pot_counts
  using (private.is_admin(auth.uid())) with check (private.is_admin(auth.uid()));
alter policy "pot counts remove" on public.pot_counts using (private.is_admin(auth.uid()));
