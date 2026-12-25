import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowDownLeft, ArrowUpRight, ChevronRight, NotebookPen, Pencil, Printer, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NameCombo } from "@/components/ui/name-combo";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Chips } from "@/components/money-form-parts";
import { StatFigure, StatHero, StatNote, StatTile, StatTiles } from "@/components/stat-hero";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentUser } from "@/lib/use-current-user";
import { printTable } from "@/lib/print-table";
import { bn, bnDate, bnDateTime, bnTime, isoDate, todayBD } from "@/lib/format";
import {
  BAKI_METHODS, BOOKS, DIR_LABEL, balanceOf, balanceText, bookOf, cleanName, duplicatesOf, fetchBook, fromLocalInput, methodLabel, nameKey,
  peopleOf, statementOf, taka, toLocalInput, type BakiRow, type BookConfig, type BookKey, type Direction,
} from "@/lib/baki";

const tone = (n: number) => (n > 0 ? "text-success" : n < 0 ? "text-destructive" : "text-muted-foreground");
const heroTone = (n: number) => (n > 0 ? "in" : n < 0 ? "out" : "plain") as "in" | "out" | "plain";
const DIR_ICON = { given: ArrowUpRight, taken: ArrowDownLeft } as const;

type FormStart = { direction: Direction; name?: string; row?: BakiRow };

/** বাকির খাতা: three books with their own names and balances (lib/baki.ts) */
export function BakiPage({ book, person }: { book: BookKey; person?: string }) {
  const b = bookOf(book)!;
  const q = useQuery({ queryKey: ["baki", book], queryFn: () => fetchBook(book) });
  const rows = useMemo(() => q.data ?? [], [q.data]);
  const [form, setForm] = useState<FormStart | null>(null);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold md:text-2xl"><NotebookPen className="h-5 w-5 text-primary" /> বাকির খাতা</h1>
        <p className="text-sm text-muted-foreground">তিনটি আলাদা বই। এখানকার হিসাব ভাটার ক্যাশ, ঋণ বা লাভ-ক্ষতিতে যোগ হয় না।</p>
      </div>
      <nav className="grid grid-cols-3 gap-1 rounded-2xl border bg-muted/60 p-1" aria-label="বই">
        {BOOKS.map((x) => (
          <Link key={x.key} to="/baki" search={{ b: x.key }} aria-current={x.key === book ? "page" : undefined}
            className={`grid min-h-12 place-items-center rounded-xl px-1 text-center text-[13px] font-bold leading-tight transition sm:text-sm ${x.key === book ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"}`}>
            {x.short}
          </Link>
        ))}
      </nav>
      {q.isLoading ? <p className="py-10 text-center text-sm text-muted-foreground">লোড হচ্ছে…</p>
        : q.isError ? (
          <div className="space-y-3 rounded-2xl border p-6 text-center">
            <p className="text-sm text-destructive">খাতা আনা যায়নি: {(q.error as Error).message}</p>
            <Button variant="outline" onClick={() => q.refetch()}>আবার চেষ্টা</Button>
          </div>
        ) : person
          ? <Statement key={`${book}-${person}`} b={b} rows={rows} person={person} onForm={setForm} />
          : <NameList key={book} b={b} rows={rows} onForm={setForm} />}
      {form && <EntryDialog key={form.row?.id ?? `new-${form.direction}`} b={b} rows={rows} start={form} onClose={() => setForm(null)} />}
    </div>
  );
}

function EntryButtons({ b, onPick }: { b: BookConfig; onPick: (d: Direction) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {(["given", "taken"] as const).map((d) => {
        const Icon = DIR_ICON[d];
        return (
          <Button key={d} variant={d === "given" ? "default" : "outline"} className="h-auto min-h-14 flex-col gap-0.5 whitespace-normal py-2" onClick={() => onPick(d)}>
            <span className="flex items-center gap-1.5 text-base font-bold"><Icon className="h-4 w-4" aria-hidden="true" /> {DIR_LABEL[d]}</span>
            <span className="text-xs font-normal opacity-80">{d === "given" ? b.givenHint : b.takenHint}</span>
          </Button>
        );
      })}
    </div>
  );
}

function NameList({ b, rows, onForm }: { b: BookConfig; rows: BakiRow[]; onForm: (f: FormStart) => void }) {
  const [find, setFind] = useState("");
  const people = useMemo(() => peopleOf(rows), [rows]);
  const total = balanceOf(rows);
  const mine = people.filter((p) => p.balance > 0).reduce((a, p) => a + p.balance, 0);
  const theirs = people.filter((p) => p.balance < 0).reduce((a, p) => a - p.balance, 0);
  const k = nameKey(find);
  const shown = people.filter((p) => !k || p.key.includes(k));
  return (
    <>
      <StatHero icon={NotebookPen} label={b.title} tag={`${bn(people.length)} ${b.key === "shop" ? "দোকান" : "জন"}`}>
        <StatFigure tone={heroTone(total)}>{taka(total)}</StatFigure>
        <StatNote>{total === 0 ? "শোধ" : total > 0 ? "এই বইয়ে মোটের উপর আমি পাবো" : `এই বইয়ে মোটের উপর ${b.themAll}`}</StatNote>
        <StatTiles>
          <StatTile label="আমি মোট পাবো" value={taka(mine)} tone="in" />
          <StatTile label={b.themAll} value={taka(theirs)} tone="out" />
        </StatTiles>
      </StatHero>
      <EntryButtons b={b} onPick={(direction) => onForm({ direction })} />
      {people.length > 6 && (
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <Input className="h-11 pl-9" value={find} onChange={(e) => setFind(e.target.value)} placeholder="নাম খুঁজুন" aria-label="নাম খুঁজুন" />
        </div>
      )}
      <div className="overflow-hidden rounded-2xl border bg-card">
        {shown.length === 0 && <p className="px-4 py-10 text-center text-sm text-muted-foreground">{people.length ? "এই নামে কেউ নেই" : `এই বইয়ে এখনো কোনো ${b.key === "shop" ? "দোকান" : "নাম"} নেই। উপরের বোতাম চেপে প্রথম হিসাব লিখুন।`}</p>}
        {shown.map((p) => (
          <Link key={p.key} to="/baki" search={{ b: b.key, p: p.name }} className="flex min-h-16 items-center gap-3 border-b px-4 py-3 last:border-b-0 active:bg-muted">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-bold">{p.name}</span>
              <span className="block text-xs text-muted-foreground">{bn(p.count)}টি লেনদেন, শেষ {bnDate(p.last)}</span>
            </span>
            <span className={`num shrink-0 text-right text-sm font-bold ${tone(p.balance)}`}>{balanceText(b, p.balance)}</span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </Link>
        ))}
      </div>
    </>
  );
}

function Statement({ b, rows, person, onForm }: { b: BookConfig; rows: BakiRow[]; person: string; onForm: (f: FormStart) => void }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [del, setDel] = useState<BakiRow | null>(null);
  const qc = useQueryClient();
  const all = useMemo(() => rows.filter((r) => nameKey(r.party_name) === nameKey(person)), [rows, person]);
  const s = useMemo(() => statementOf(rows, person, from || undefined, to || undefined), [rows, person, from, to]);
  const now = balanceOf(all);
  const ranged = !!(from || to);
  const badRange = !!(from && to && from > to);
  const period = ranged ? `${from ? bnDate(from) : "শুরু"} থেকে ${to ? bnDate(to) : "আজ"}` : "সব তারিখ";

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.from("loans").delete().eq("id", id).eq("book", b.key).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("মোছা যায়নি, অনুমতি নেই বা আগেই মোছা হয়েছে");
    },
    onSuccess: () => { toast.success("মুছে ফেলা হয়েছে"); setDel(null); qc.invalidateQueries({ queryKey: ["baki"] }); },
    onError: (e: Error) => toast.error(e.message),
  });

  const print = () => printTable({
    title: `${person} — ${b.title}`,
    subtitle: period,
    headers: ["তারিখ", "সময়", "দিলাম", "নিলাম", ...(b.itemLabel ? [b.itemLabel] : []), "মাধ্যম", "নোট", "বাকি"],
    rightCols: [2, 3, b.itemLabel ? 7 : 6],
    rows: [
      ...(from ? [["আগের জের", "", "", "", ...(b.itemLabel ? [""] : []), "", "", balanceText(b, s.opening)]] : []),
      ...s.lines.map((l) => [
        bnDate(l.txn_at), bnTime(l.txn_at), l.direction === "given" ? taka(l.amount) : "", l.direction === "taken" ? taka(l.amount) : "",
        ...(b.itemLabel ? [l.item ?? ""] : []), methodLabel(l.method), l.note ?? "", balanceText(b, l.running),
      ]),
    ],
    totals: [["মোট দিলাম", taka(s.given)], ["মোট নিলাম", taka(s.taken)], ["বাকি", balanceText(b, s.closing)]],
  });

  return (
    <>
      <Link to="/baki" search={{ b: b.key }} className="inline-flex min-h-10 items-center gap-1 text-sm font-bold text-primary"><ArrowLeft className="h-4 w-4" /> {b.title}</Link>
      <StatHero icon={NotebookPen} label={person} tag={`${bn(all.length)}টি লেনদেন`}>
        <StatFigure tone={heroTone(now)}>{balanceText(b, now)}</StatFigure>
      </StatHero>
      {all.length > 0 && <EntryButtons b={b} onPick={(direction) => onForm({ direction, name: all[all.length - 1].party_name })} />}
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[8.5rem] flex-1 space-y-1"><Label htmlFor="baki-from" className="text-xs">কোন তারিখ থেকে</Label><Input id="baki-from" className="h-11" type="date" value={from} max={to || todayBD()} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="min-w-[8.5rem] flex-1 space-y-1"><Label htmlFor="baki-to" className="text-xs">কোন তারিখ পর্যন্ত</Label><Input id="baki-to" className="h-11" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></div>
        {ranged && <Button variant="ghost" className="h-11" onClick={() => { setFrom(""); setTo(""); }}>সব দেখুন</Button>}
        <Button variant="outline" className="h-11" onClick={print} disabled={badRange}><Printer className="mr-1 h-4 w-4" /> প্রিন্ট / PDF</Button>
      </div>
      {badRange && <p className="text-sm text-destructive">শুরুর তারিখ শেষ তারিখের পরে হয়ে গেছে।</p>}
      <div className="rounded-2xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>তারিখ</TableHead><TableHead>সময়</TableHead><TableHead className="text-right">দিলাম</TableHead><TableHead className="text-right">নিলাম</TableHead>
              {b.itemLabel && <TableHead>{b.itemLabel}</TableHead>}
              <TableHead>মাধ্যম</TableHead><TableHead>নোট</TableHead><TableHead className="text-right">বাকি</TableHead><TableHead></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {from && !badRange && (
              <TableRow>
                <TableCell className="font-semibold">আগের জের</TableCell><TableCell /><TableCell /><TableCell />{b.itemLabel && <TableCell />}<TableCell /><TableCell />
                <TableCell className={`num text-right font-bold ${tone(s.opening)}`}>{balanceText(b, s.opening)}</TableCell><TableCell />
              </TableRow>
            )}
            {s.lines.length === 0 && <TableRow><TableCell colSpan={b.itemLabel ? 9 : 8} className="py-8 text-center text-muted-foreground">এই সময়ে কোনো লেনদেন নেই</TableCell></TableRow>}
            {s.lines.map((l) => (
              <TableRow key={l.id}>
                <TableCell className="whitespace-nowrap font-medium">{bnDate(l.txn_at)}</TableCell>
                <TableCell className="whitespace-nowrap">{bnTime(l.txn_at)}</TableCell>
                <TableCell className="num text-right font-semibold">{l.direction === "given" ? taka(l.amount) : ""}</TableCell>
                <TableCell className="num text-right font-semibold">{l.direction === "taken" ? taka(l.amount) : ""}</TableCell>
                {b.itemLabel && <TableCell>{l.item ?? ""}</TableCell>}
                <TableCell>{methodLabel(l.method)}</TableCell>
                <TableCell className="text-muted-foreground">{l.note ?? ""}</TableCell>
                <TableCell className={`num text-right font-bold ${tone(l.running)}`}>{balanceText(b, l.running)}</TableCell>
                <TableCell className="whitespace-nowrap text-right">
                  <Button size="icon" variant="ghost" aria-label="ঠিক করুন" onClick={() => onForm({ direction: l.direction, row: l })}><Pencil className="h-4 w-4" /></Button>
                  <Button size="icon" variant="ghost" aria-label="মুছুন" onClick={() => setDel(l)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {!badRange && s.lines.length > 0 && (
        <p className="num text-right text-sm text-muted-foreground">{period}: মোট দিলাম {taka(s.given)}, মোট নিলাম {taka(s.taken)}</p>
      )}
      <AlertDialog open={!!del} onOpenChange={(o) => { if (!o && !remove.isPending) setDel(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>এই লেনদেন মুছবেন?</AlertDialogTitle>
            <AlertDialogDescription>
              {del && `${del.party_name}, ${bnDateTime(del.txn_at)}, ${DIR_LABEL[del.direction]} ${taka(del.amount)}। মুছলে বাকির হিসাব বদলে যাবে।`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>না</AlertDialogCancel>
            <AlertDialogAction disabled={remove.isPending} className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(e) => { e.preventDefault(); if (del) remove.mutate(del.id); }}>হ্যাঁ, মুছুন</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

type Payload = {
  book: BookKey; party_name: string; direction: Direction; amount: number; method: string;
  item: string | null; note: string | null; txn_at: string; loan_date: string;
};
type Ask = { payload: Payload; newName: boolean; dups: BakiRow[] };

function EntryDialog({ b, rows, start, onClose }: { b: BookConfig; rows: BakiRow[]; start: FormStart; onClose: () => void }) {
  const { data: me } = useCurrentUser();
  const qc = useQueryClient();
  const row = start.row;
  const [f, setF] = useState({
    at: toLocalInput(row ? new Date(row.txn_at) : new Date()),
    name: row?.party_name ?? start.name ?? "",
    direction: start.direction,
    amount: row ? String(row.amount) : "",
    method: row?.method ?? "cash",
    item: row?.item ?? "",
    note: row?.note ?? "",
  });
  // left alone, a new entry is stamped when it is saved, not when the form was opened
  const [timeSet, setTimeSet] = useState(!!row);
  const [error, setError] = useState("");
  const [ask, setAsk] = useState<Ask | null>(null);
  const [checking, setChecking] = useState(false);
  const set = (p: Partial<typeof f>) => { setF((o) => ({ ...o, ...p })); setError(""); };
  const people = useMemo(() => peopleOf(rows), [rows]);

  const save = useMutation({
    mutationFn: async (p: Payload) => {
      if (row) {
        const { data, error: e } = await supabase.from("loans").update(p).eq("id", row.id).eq("book", b.key).select("id");
        if (e) throw e;
        if (!data?.length) throw new Error("বদলানো যায়নি, অনুমতি নেই বা আগেই মোছা হয়েছে");
      } else {
        const { error: e } = await supabase.from("loans").insert({ ...p, created_by: me!.user.id });
        if (e) throw e;
      }
    },
    onSuccess: () => { toast.success("সংরক্ষিত"); qc.invalidateQueries({ queryKey: ["baki"] }); onClose(); },
    onError: (e: Error) => { setAsk(null); setError(`সেভ হয়নি: ${e.message}`); },
  });

  const submit = async () => {
    if (checking || save.isPending) return;
    const typed = cleanName(f.name);
    const amount = Math.round(Number(f.amount) * 100) / 100;
    const at = !timeSet ? new Date() : row && f.at === toLocalInput(new Date(row.txn_at)) ? new Date(row.txn_at) : fromLocalInput(f.at);
    if (!me) return setError("লগইন পাওয়া যায়নি, পাতাটি আবার খুলুন");
    if (!typed) return setError(`${b.nameLabel} দিন`);
    if (!(amount > 0)) return setError("টাকার পরিমাণ দিন");
    if (isNaN(at.getTime())) return setError("তারিখ ও সময় দিন");
    if (at.getTime() > Date.now() + 60_000) return setError("সামনের তারিখ বা সময় দেওয়া যাবে না");
    if (b.items && f.direction === "given" && !f.item) return setError(`${b.itemLabel} বাছাই করুন`);
    setChecking(true);
    try {
      // the book as it is now, so an entry just made on another phone is seen too
      const fresh = await fetchBook(b.key);
      const known = peopleOf(fresh).find((p) => p.key === nameKey(typed));
      const payload: Payload = {
        book: b.key, party_name: known?.name ?? typed, direction: f.direction, amount, method: f.method,
        item: b.itemLabel ? cleanName(f.item) || null : null, note: f.note.trim() || null, txn_at: at.toISOString(), loan_date: isoDate(at),
      };
      const dups = duplicatesOf(fresh, { name: payload.party_name, amount, date: payload.loan_date, id: row?.id });
      if (row || !known || dups.length) setAsk({ payload, newName: !known, dups });
      else save.mutate(payload);
    } catch (e) {
      setError(`খাতা মিলিয়ে দেখা যায়নি: ${(e as Error).message}`);
    } finally {
      setChecking(false);
    }
  };

  return (
    <>
      <Dialog open onOpenChange={(o) => { if (!o && !save.isPending) onClose(); }}>
        <DialogContent className="max-h-[92dvh] max-w-md overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{row ? "লেনদেন ঠিক করুন" : DIR_LABEL[f.direction]}</DialogTitle>
            <DialogDescription>{b.title}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {(["given", "taken"] as const).map((d) => (
                <button key={d} type="button" aria-pressed={f.direction === d} onClick={() => set({ direction: d })}
                  className={`min-h-14 rounded-xl border px-2 py-2 text-center ${f.direction === d ? "border-primary bg-primary text-primary-foreground" : "bg-background"}`}>
                  <span className="block font-bold">{DIR_LABEL[d]}</span>
                  <span className="block text-xs opacity-80">{d === "given" ? b.givenHint : b.takenHint}</span>
                </button>
              ))}
            </div>
            <div className="space-y-1">
              <Label htmlFor="baki-name">{b.nameLabel}</Label>
              <NameCombo id="baki-name" value={f.name} onChange={(name) => set({ name })} placeholder="তালিকা থেকে বাছুন বা নতুন নাম লিখুন"
                options={people.map((p) => ({ value: p.name, sub: balanceText(b, p.balance) }))} emptyText="এই বইয়ে নেই। সেভের সময় নতুন নাম হিসেবে জিজ্ঞেস করবে।" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="baki-amount">টাকা (৳)</Label>
              <Input id="baki-amount" className="h-12 text-lg font-bold" type="number" inputMode="decimal" min="0" step="0.01" value={f.amount} onChange={(e) => set({ amount: e.target.value })} />
            </div>
            {b.itemLabel && (
              <div className="space-y-1">
                <Label htmlFor="baki-item">{b.itemLabel}</Label>
                {b.items
                  ? <Chips value={f.item} onChange={(v) => set({ item: v === f.item ? "" : v })} options={b.items.map((i) => [i, i])} />
                  : <Input id="baki-item" className="h-11" value={f.item} onChange={(e) => set({ item: e.target.value })} placeholder="যেমন ওষুধ" />}
              </div>
            )}
            <div className="space-y-1"><Label>মাধ্যম</Label><Chips value={f.method} onChange={(method) => set({ method })} options={BAKI_METHODS} /></div>
            <div className="space-y-1">
              <Label htmlFor="baki-at">তারিখ ও সময়</Label>
              <Input id="baki-at" className="h-11" type="datetime-local" value={f.at} onChange={(e) => { setTimeSet(true); set({ at: e.target.value }); }} />
            </div>
            <div className="space-y-1"><Label htmlFor="baki-note">নোট</Label><Input id="baki-note" className="h-11" value={f.note} onChange={(e) => set({ note: e.target.value })} /></div>
            {error && <p role="alert" className="text-sm font-semibold text-destructive">{error}</p>}
          </div>
          <DialogFooter><Button className="h-11 w-full" onClick={submit} disabled={checking || save.isPending}>{checking || save.isPending ? "একটু অপেক্ষা…" : "সংরক্ষণ"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={!!ask} onOpenChange={(o) => { if (!o && !save.isPending) setAsk(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{ask?.dups.length ? "একই লেনদেন আগে আছে" : ask?.newName ? "নতুন নাম যোগ করবেন?" : "বদল সেভ করবেন?"}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                {ask?.newName && <p>“{ask.payload.party_name}” নামটি {b.title} বইয়ে নেই। বানান ঠিক থাকলে নতুন নাম হিসেবে যোগ হবে।</p>}
                {!!ask?.dups.length && (
                  <>
                    <p>এই বইয়ে একই নাম, টাকা ও তারিখের লেখা আছে:</p>
                    <ul className="list-disc space-y-1 pl-5">{ask.dups.map((d) => <li key={d.id}>{bnDateTime(d.txn_at)}: {DIR_LABEL[d.direction]} {taka(d.amount)}{d.item ? `, ${d.item}` : ""}</li>)}</ul>
                  </>
                )}
                {row && ask && <p>আগে: {row.party_name}, {bnDateTime(row.txn_at)}, {DIR_LABEL[row.direction]} {taka(row.amount)}</p>}
                {ask && <p className="font-semibold text-foreground">{row ? "এখন" : "লেখা হবে"}: {ask.payload.party_name}, {bnDateTime(ask.payload.txn_at)}, {DIR_LABEL[ask.payload.direction]} {taka(ask.payload.amount)}{ask.payload.item ? `, ${ask.payload.item}` : ""}</p>}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={save.isPending}>না, ফিরে যাই</AlertDialogCancel>
            <AlertDialogAction disabled={save.isPending} onClick={(e) => { e.preventDefault(); if (ask) save.mutate(ask.payload); }}>{ask?.dups.length ? "তবুও সেভ" : "হ্যাঁ, সেভ"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
