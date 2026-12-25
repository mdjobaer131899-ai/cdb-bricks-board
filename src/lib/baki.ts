import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/fetch-all";
import { bn, isoDate } from "@/lib/format";

/**
 * বাকির খাতা (/baki): three books that never mix, all kept in public.loans with `book` set.
 * One row is one transaction: direction 'given' = দিলাম, 'taken' = নিলাম. A name's balance is
 * দিলাম − নিলাম inside its own book; the same name in two books is two accounts.
 * These rows are not the kiln's money: every other reader of loans takes only book is null.
 */
export type BookKey = "mfs" | "personal" | "shop";
export type Direction = "given" | "taken";

export type BakiRow = {
  id: string;
  book: BookKey;
  party_name: string;
  direction: Direction;
  amount: number;
  method: string | null;
  item: string | null;
  note: string | null;
  loan_date: string;
  txn_at: string;
  created_at: string;
};

export type BookConfig = {
  key: BookKey;
  title: string;
  short: string;
  hint: string;
  nameLabel: string;
  /** label of the service / goods field; none = the book has no such field */
  itemLabel?: string;
  /** fixed choices for the item field */
  items?: string[];
  /** who is owed when the balance is negative, for one name and for the whole book */
  them: string;
  themAll: string;
  givenHint: string;
  takenHint: string;
};

export const BOOKS: BookConfig[] = [
  {
    key: "mfs", title: "বিকাশ/নগদ/রিচার্জ বাকি", short: "বিকাশ/নগদ/রিচার্জ", hint: "যারা সেবা নিয়ে পরে টাকা দেয়",
    nameLabel: "কার নাম", itemLabel: "সার্ভিস", items: ["বিকাশ", "নগদ", "রিচার্জ"], them: "সে পাবে", themAll: "তারা পাবে",
    givenHint: "সার্ভিস দিলাম, টাকা বাকি", takenHint: "বাকির টাকা পেলাম",
  },
  {
    key: "personal", title: "ধার-দেনা", short: "ধার-দেনা", hint: "নিজের ধার দেওয়া-নেওয়া",
    nameLabel: "কার নাম", them: "সে পাবে", themAll: "তারা পাবে",
    givenHint: "টাকা দিলাম", takenHint: "টাকা নিলাম",
  },
  {
    key: "shop", title: "দোকানের বাকি", short: "দোকান", hint: "যেসব দোকান থেকে বাকিতে কিনি",
    nameLabel: "দোকানের নাম", itemLabel: "কী কিনলাম", them: "দোকান পাবে", themAll: "দোকানগুলো পাবে",
    givenHint: "দোকানে টাকা দিলাম", takenHint: "বাকিতে মাল নিলাম",
  },
];
export const bookOf = (key: string | undefined): BookConfig | undefined => BOOKS.find((b) => b.key === key);

export const DIR_LABEL: Record<Direction, string> = { given: "দিলাম", taken: "নিলাম" };
export const BAKI_METHODS: Array<[string, string]> = [["cash", "নগদ"], ["bkash", "বিকাশ"], ["nagad", "নগদ অ্যাপ"]];
export const methodLabel = (m: string | null) => BAKI_METHODS.find(([k]) => k === m)?.[1] ?? "";

export const cleanName = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim();
export const nameKey = (s: string) => cleanName(s).toLowerCase();

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const signed = (r: Pick<BakiRow, "direction" | "amount">) => (r.direction === "given" ? 1 : -1) * Number(r.amount || 0);
export const balanceOf = (rows: Pick<BakiRow, "direction" | "amount">[]) => round2(rows.reduce((a, r) => a + signed(r), 0));

export const taka = (n: number) => `৳${bn(Math.abs(round2(n)))}`;
/** "আমি পাবো ৳X" / "সে পাবে ৳X" / "শোধ" */
export function balanceText(b: BookConfig, n: number, whole = false) {
  if (n > 0) return `আমি পাবো ${taka(n)}`;
  if (n < 0) return `${whole ? b.themAll : b.them} ${taka(n)}`;
  return "শোধ";
}

const byTime = (a: BakiRow, b: BakiRow) =>
  new Date(a.txn_at).getTime() - new Date(b.txn_at).getTime() || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);

/** every row of one book, oldest first */
export async function fetchBook(book: BookKey): Promise<BakiRow[]> {
  const rows = await fetchAllRows<BakiRow>(() => supabase.from("loans")
    .select("id, book, party_name, direction, amount, method, item, note, loan_date, txn_at, created_at")
    .eq("book", book).order("id"));
  return rows.map((r) => ({ ...r, amount: Number(r.amount) })).sort(byTime);
}

export type Person = { key: string; name: string; balance: number; count: number; last: string };

/** the names of a book with their balances, the largest open balance first */
export function peopleOf(rows: BakiRow[]): Person[] {
  const m = new Map<string, BakiRow[]>();
  for (const r of rows) {
    const k = nameKey(r.party_name);
    m.set(k, [...(m.get(k) ?? []), r]);
  }
  return [...m].map(([key, l]) => ({ key, name: l[l.length - 1].party_name, balance: balanceOf(l), count: l.length, last: l[l.length - 1].txn_at }))
    .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance) || a.name.localeCompare(b.name, "bn"));
}

export type StatementLine = BakiRow & { running: number };

/**
 * One name's lines in the date range (Dhaka dates, both included) with the running balance.
 * The balance always starts from the first transaction, so `opening` carries what is before `from`.
 */
export function statementOf(rows: BakiRow[], name: string, from?: string, to?: string) {
  const k = nameKey(name);
  let run = 0;
  let opening = 0;
  const lines: StatementLine[] = [];
  for (const r of rows.filter((x) => nameKey(x.party_name) === k).sort(byTime)) {
    const day = isoDate(new Date(r.txn_at));
    if (to && day > to) break;
    run = round2(run + signed(r));
    if (from && day < from) opening = run;
    else lines.push({ ...r, running: run });
  }
  const sum = (d: Direction) => round2(lines.filter((l) => l.direction === d).reduce((a, l) => a + l.amount, 0));
  return { opening, lines, given: sum("given"), taken: sum("taken"), closing: run };
}

/** same book, name, amount and Dhaka date */
export const duplicatesOf = (rows: BakiRow[], d: { name: string; amount: number; date: string; id?: string }) =>
  rows.filter((r) => r.id !== d.id && nameKey(r.party_name) === nameKey(d.name) && r.amount === d.amount && isoDate(new Date(r.txn_at)) === d.date);

/** datetime-local value in Dhaka time, and back */
export const toLocalInput = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "Asia/Dhaka" }).slice(0, 16).replace(" ", "T");
export const fromLocalInput = (v: string) => new Date(`${v}:00+06:00`);
