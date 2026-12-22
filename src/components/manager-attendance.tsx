import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, Lock } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { bn, bnDate, bnTime } from "@/lib/format";
import { fetchAttendanceToday, finishAttendance, markAttendance, type AttendanceDay, type AttendanceWorker } from "@/lib/manager";

const KEY = ["manager", "attendance"];

/**
 * Today's daily workers for the manager: a tick when someone comes (the database keeps the
 * moment as the arrival time) and a tick for half a day. No wage is shown or fetched.
 */
export function ManagerAttendance() {
  const qc = useQueryClient();
  const [ask, setAsk] = useState(false);
  const q = useQuery({ queryKey: KEY, queryFn: fetchAttendanceToday });
  const put = (d: AttendanceDay) => qc.setQueryData(KEY, d);

  const mark = useMutation({
    mutationFn: markAttendance,
    onSuccess: put,
    onError: (e: Error) => { toast.error(e.message || "সেভ হয়নি, আবার চাপুন"); void qc.invalidateQueries({ queryKey: KEY }); },
  });
  const finish = useMutation({
    mutationFn: finishAttendance,
    onSuccess: (d) => { put(d); setAsk(false); toast.success("আজকের হাজিরা শেষ"); },
    onError: (e: Error) => { setAsk(false); toast.error(e.message); },
  });

  if (q.isLoading) return <Skeleton className="mx-auto h-80 max-w-xl rounded-2xl" />;
  if (!q.data) return <p className="p-6 text-center text-sm text-destructive">{(q.error as Error)?.message ?? "হাজিরা আনা গেল না"}</p>;

  const { workers, finished, date } = q.data;
  const here = workers.filter((w) => w.present);
  const away = workers.filter((w) => !w.present);
  const halves = here.filter((w) => w.half).length;

  const toggle = (w: AttendanceWorker, on: boolean) => {
    if (!on && w.check_in_at && !confirm(`${w.name}-এর টিক তুলবেন? আসার সময়ও মুছে যাবে।`)) return;
    mark.mutate({ workerId: w.id, present: on, half: false });
  };

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div>
        <h1 className="text-xl font-bold md:text-2xl">আজকের হাজিরা</h1>
        <p className="text-sm text-muted-foreground">
          {bnDate(date)} · এসেছে {bn(here.length)} জন{halves ? ` (হাফ ${bn(halves)})` : ""} · মোট {bn(workers.length)} জন
        </p>
      </div>

      {finished && (
        <p className="flex items-start gap-2 rounded-xl border border-success/40 bg-success/10 px-3 py-2 text-sm">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
          আজকের হাজিরা শেষ করা হয়েছে। কেউ দেরিতে এলে এখনো টিক দিতে পারবেন।
        </p>
      )}

      {workers.length === 0 ? (
        <p className="rounded-2xl border bg-card px-4 py-8 text-center text-sm text-muted-foreground">আজ তালিকায় কোনো ডেলি শ্রমিক নেই</p>
      ) : (
        <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
          {workers.map((w) => {
            const saving = mark.isPending && mark.variables?.workerId === w.id;
            const off = w.locked || mark.isPending || finish.isPending;
            return (
              <li key={w.id} className="flex items-center gap-3 px-3 py-2.5">
                <label className="flex min-w-0 flex-1 items-center gap-3 py-1">
                  <Checkbox className="h-8 w-8 shrink-0" checked={w.present} disabled={off} aria-label={`${w.name} এসেছে`}
                    onCheckedChange={(c) => toggle(w, !!c)} />
                  <span className="min-w-0">
                    <span className="block break-words text-[16px] font-bold leading-snug">{w.name}</span>
                    <span className={`flex items-center gap-1 text-xs ${w.present ? "text-success" : finished ? "text-destructive" : "text-muted-foreground"}`}>
                      {saving ? <><Loader2 className="h-3 w-3 animate-spin" /> সেভ হচ্ছে</>
                        : w.locked ? <><Lock className="h-3 w-3" aria-hidden="true" /> মালিক দিয়েছেন: {w.present ? (w.half ? "হাফ" : "এসেছে") : "আসেনি"}</>
                        : w.present ? (w.check_in_at ? `এসেছে ${bnTime(w.check_in_at)}` : "এসেছে")
                        : finished ? "আসেনি" : "এখনো আসেনি"}
                    </span>
                  </span>
                </label>
                <label className="flex shrink-0 flex-col items-center gap-0.5 px-2 text-xs font-semibold">
                  <Checkbox className="h-7 w-7" checked={w.half} disabled={off} aria-label={`${w.name} হাফ দিন`}
                    onCheckedChange={(c) => mark.mutate({ workerId: w.id, present: true, half: !!c })} />
                  হাফ
                </label>
              </li>
            );
          })}
        </ul>
      )}

      {!finished && workers.length > 0 && (
        <Button className="h-12 w-full text-base" disabled={mark.isPending || finish.isPending} onClick={() => setAsk(true)}>আজকের হাজিরা শেষ</Button>
      )}

      <AlertDialog open={ask} onOpenChange={setAsk}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>আজকের হাজিরা শেষ করবেন?</AlertDialogTitle>
            <AlertDialogDescription>
              {away.length ? `টিক ছাড়া ${bn(away.length)} জন অনুপস্থিত ধরা হবে: ${away.map((w) => w.name).join(", ")}` : "সবাই এসেছে।"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={finish.isPending}>না</AlertDialogCancel>
            <AlertDialogAction disabled={finish.isPending} onClick={(e) => { e.preventDefault(); finish.mutate(); }}>
              {finish.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} হ্যাঁ, শেষ
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
