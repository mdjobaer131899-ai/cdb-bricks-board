import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { FilePlus2, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { ADLA_NAMES } from "@/lib/brick-units";
import { bn, bnTime, todayBD } from "@/lib/format";
import { bnSerial, challanBrick, challanSerial, deleteMyChallan, fetchMyChallans, unitOf, type ManagerChallan } from "@/lib/manager";

const STATUS: Record<ManagerChallan["status"], { label: string; tone: string }> = {
  pending: { label: "অপেক্ষায়", tone: "bg-warning/20 text-warning-foreground" },
  approved: { label: "অনুমোদিত", tone: "bg-success/15 text-success" },
  rejected: { label: "বাতিল", tone: "bg-destructive/10 text-destructive" },
};

const serialOf = (no: string) => challanSerial(no) ?? Infinity;

/** the manager's own challans of one day: no price, no way of payment */
export function ManagerChallanRows({ date }: { date: string }) {
  const q = useQuery({ queryKey: ["manager", "challans", date], queryFn: () => fetchMyChallans(date) });
  const del = useMutation({
    mutationFn: (id: string) => deleteMyChallan(id),
    onSuccess: () => { toast.success("চালান মুছে ফেলা হয়েছে"); },
    onError: (e: Error) => toast.error(e.message),
  });
  if (q.isLoading) return <Skeleton className="h-28 rounded-2xl" />;
  if (q.error) return <p className="rounded-2xl border p-4 text-sm text-destructive">{(q.error as Error).message}</p>;
  const rows = [...(q.data ?? [])].sort((a, b) => serialOf(a.challan_no) - serialOf(b.challan_no) || a.created_at.localeCompare(b.created_at));
  if (!rows.length) return <p className="rounded-2xl border bg-card px-4 py-8 text-center text-sm text-muted-foreground">এই দিনে কোনো চালান নেই</p>;
  const kept = rows.filter((c) => c.status !== "rejected");
  const total = (adla: boolean) => kept.filter((c) => ADLA_NAMES.has(c.brick_name ?? "") === adla).reduce((a, c) => a + c.quantity, 0);
  return (
    <div className="space-y-2">
    {/* the day's sums, to check against the paper book */}
    <div className="grid grid-cols-3 divide-x rounded-2xl border bg-card py-3 text-center">
      {[["চালান", bn(kept.length)], ["ইট (পিস)", bn(total(false))], ["আদলা (ফুট)", bn(total(true))]].map(([label, value]) => (
        <div key={label} className="px-1"><b className="num block text-lg leading-tight">{value}</b><span className="text-xs text-muted-foreground">{label}</span></div>
      ))}
    </div>
    <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
      {rows.map((c) => (
        <li key={c.id} className="space-y-1 px-4 py-3">
          <div className="flex items-start justify-between gap-2">
            <b className="min-w-0 break-words text-[16px]"><span className="num mr-2 text-primary">{bnSerial(challanSerial(c.challan_no))}</span>{c.customer_name ?? "—"}</b>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${STATUS[c.status].tone}`}>{STATUS[c.status].label}</span>
          </div>
          <div className="text-[15px]">{challanBrick(c)} · <b className="num">{bn(c.quantity)} {unitOf(c.brick_name)}</b></div>
          {c.delivery_address && <div className="break-words text-sm text-muted-foreground">ঠিকানা: {c.delivery_address}</div>}
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 text-xs text-muted-foreground">
              {c.driver_name ? `গাড়ি: ${c.driver_name} · ` : ""}এন্ট্রি {bnTime(c.created_at)}
            </span>
            {c.status === "pending" && (
              <span className="flex shrink-0">
                <Button asChild size="icon" variant="ghost" className="h-10 w-10">
                  <Link to="/entries/$id/edit" params={{ id: c.id }} aria-label="বদলান"><Pencil className="h-4 w-4" /></Link>
                </Button>
                <Button size="icon" variant="ghost" className="h-10 w-10 text-destructive" aria-label="মুছুন" disabled={del.isPending}
                  onClick={() => { if (confirm(`${c.customer_name ?? ""} — ${bnSerial(challanSerial(c.challan_no))} নং চালানটি মুছবেন?`)) del.mutate(c.id); }}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </span>
            )}
          </div>
        </li>
      ))}
    </ul>
    </div>
  );
}

export function ManagerChallanList() {
  const [date, setDate] = useState(todayBD());
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold md:text-2xl">আমার চালান</h1>
        <Button asChild><Link to="/entries/new"><FilePlus2 className="mr-1 h-4 w-4" /> নতুন চালান</Link></Button>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="mc-date">তারিখ</Label>
        <Input id="mc-date" type="date" className="h-11" max={todayBD()} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
      </div>
      <ManagerChallanRows date={date} />
    </div>
  );
}
