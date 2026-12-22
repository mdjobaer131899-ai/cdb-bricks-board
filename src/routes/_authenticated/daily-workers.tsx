import { createFileRoute } from "@tanstack/react-router";
import { ManagerAttendance } from "@/components/manager-attendance";
import { StaffLedgerPage } from "@/components/staff-ledger-page";
import { useCurrentUser } from "@/lib/use-current-user";

export const Route = createFileRoute("/_authenticated/daily-workers")({
  head: () => ({
    meta: [
      { title: "ডেলি শ্রমিক — CDB Bricks" },
      { name: "description", content: "ডেলি শ্রমিকদের দৈনিক হাজিরা, মজুরি, পরিশোধ ও বাকির হিসাব।" },
      { property: "og:title", content: "ডেলি শ্রমিক — CDB Bricks" },
      { property: "og:description", content: "দৈনিক হাজিরা ও মজুরির হিসাব।" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DailyWorkersPage,
});

/** a manager only ticks today's attendance; wages and dues are the admin's page */
function DailyWorkersPage() {
  const { data: me, loading } = useCurrentUser();
  if (loading && !me) return null;
  return me?.role === "admin" ? <StaffLedgerPage mode="daily" /> : <ManagerAttendance />;
}
