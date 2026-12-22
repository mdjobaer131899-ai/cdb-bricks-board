import { Link } from "@tanstack/react-router";
import { CalendarCheck, FilePlus2 } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { ManagerChallanRows } from "@/components/manager-challan-list";
import { bnDate, todayBD } from "@/lib/format";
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

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <header className="flex items-center gap-3">
        <BrandLogo className="h-12 w-12 shrink-0" />
        <div className="min-w-0">
          <h1 className="truncate text-xl font-extrabold">সি ডি বি ব্রিকস</h1>
          <p className="truncate text-sm text-muted-foreground">{me?.fullName ? `${me.fullName} · ` : ""}{bnDate(today)}</p>
        </div>
      </header>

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
            <span className="text-[17px] font-bold">আজকের হাজিরা</span>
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
