-- বাকির খাতা (/baki): three separate credit books kept in public.loans, one row per transaction.
-- book is null for the kiln's own loans (/owners?tab=loans); those stay as they were.
alter table public.loans
  add column if not exists book text,
  add column if not exists txn_at timestamptz,
  add column if not exists item text;

alter table public.loans drop constraint if exists loans_book_check;
alter table public.loans add constraint loans_book_check
  check (book is null or (book in ('mfs', 'personal', 'shop') and txn_at is not null));

comment on column public.loans.book is 'বাকির খাতা: mfs (bKash/Nagad/recharge credit), personal (ধার-দেনা), shop (দোকানের বাকি); null = the kiln''s own loan';
comment on column public.loans.txn_at is 'date and time of a বাকির খাতা transaction (loan_date is its Dhaka date)';
comment on column public.loans.item is 'বাকির খাতা: the service (mfs) or the goods bought (shop)';
