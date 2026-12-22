import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, CalendarCheck, ChevronRight, FilePlus2 } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { ManagerChallanRows } from "@/components/manager-challan-list";
import { bn, bnDate, todayBD } from "@/lib/format";
import { fetchAttendance } from "@/lib/manager";
import { usePageAccess } from "@/lib/page-permissions";
import { useCurrentUser } from "@/lib/use-current-user";

const TILE = "flex min-h-[128px] flex-col items-center justify-center gap-3 rounded-2xl border bg-card p-3 text-center transition active:scale-95";

/** the manager's home: his two jobs and today's own challans */
export function ManagerDashboard() {
  const { data: me } = useCurrentUser();
  const { can } = usePageAccess();
  const today = todayBD();
  const challan = can("/entries/new");
  const list = can("/challans") || challan;
  const attendance = can("/daily-workers");
  const attQ = useQuery({ queryKey: ["manager", "attendance", null], queryFn: () => fetchAttendance(null), enabled: attendance });
  const att = attQ.data;
  const here = att?.workers.filter((w) => w.present).length ?? 0;
  // the day's work ends around five; before that an open attendance is normal
  const evening = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", hour: "2-digit", hourCycle: "h23" }).format(new Date())) >= 17;
  const late = !att?.workers.length ? null
    : att.yesterday_open ? "গতকালের হাজিরা শেষ হয়নি"
    : evening && !att.finished ? "আজকের হাজিরা শেষ হয়নি" : null;

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <header className="flex items-center gap-3">
        <BrandLogo className="h-12 w-12 shrink-0" />
        <div className="min-w-0">
          <h1 className="truncate text-xl font-extrabold">সি ডি বি ব্রিকস</h1>
          <p className="truncate text-sm text-muted-foreground">{me?.fullName ? `${me.fullName} · ` : ""}{bnDate(today)}</p>
        </div>
      </header>

      {late && (
        <Link to="/daily-workers" className="flex items-center gap-3 rounded-2xl border border-warning/50 bg-warning/10 px-4 py-3">
          <AlertTriangle className="h-6 w-6 shrink-0 text-destructive" aria-hidden="true" />
          <span className="min-w-0 flex-1 text-sm"><b className="block text-[15px]">{late}</b>শেষ না করলে সবাই এসেছে ধরা হবে।</span>
          <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        </Link>
      )}

      <div className="grid grid-cols-2 gap-3">
        {challan && (
          <Link to="/entries/new" className={TILE}>
            <span className="grid h-14 w-14 place-items-center rounded-2xl bg-primary/10 text-primary"><FilePlus2 className="h-7 w-7" aria-hidden="true" /></span>
            <span className="text-[17px] font-bold">নতুন চালান</span>
          </Link>
        )}
        {attendance && (
          <Link to="/daily-workers" className={TILE}>
            <span className="grid h-14 w-14 place-items-center rounded-2xl bg-success/10 text-success"><CalendarCheck className="h-7 w-7" aria-hidden="true" /></span>
            <span>
              <span className="block text-[17px] font-bold">আজকের হাজিরা</span>
              {att && att.workers.length > 0 && (
                <span className="block text-xs text-muted-foreground">{att.finished ? "শেষ · " : ""}{bn(here)}/{bn(att.workers.length)} জন এসেছে</span>
              )}
            </span>
          </Link>
        )}
      </div>
      {!list && !attendance && (
        <p className="rounded-2xl border p-6 text-center text-sm text-muted-foreground">এখনো কোনো পাতার অনুমতি দেওয়া হয়নি। মালিকের সাথে যোগাযোগ করুন।</p>
      )}

      {list && (
        <section className="space-y-2">
          <h2 className="text-[17px] font-bold">আজকের চালান</h2>
          <ManagerChallanRows date={today} />
        </section>
      )}
    </div>
  );
}
