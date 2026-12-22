import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentUser } from "@/lib/use-current-user";

/**
 * The pages a manager can be given, key = URL. Only these have a manager's version without
 * prices, dues and wages; the database gives a manager nothing else (supabase/pending/manager_panel.sql
 * and supabase/pending/manager_lockdown.sql). An older permission for another page is ignored.
 */
export const PAGES: { key: string; label: string }[] = [
  { key: "/entries/new", label: "নতুন চালান" },
  { key: "/challans", label: "চালান তালিকা (নিজের, দাম ছাড়া)" },
  { key: "/daily-workers", label: "ডেলি হাজিরা (শুধু টিক, টাকা ছাড়া)" },
];

/** এডমিন সব পাতা পান; ম্যানেজার শুধু অনুমোদিত পাতা */
export function usePageAccess() {
  const { data: me } = useCurrentUser();
  const q = useQuery({
    queryKey: ["page-perms", me?.user.id],
    enabled: !!me && me.role === "manager",
    queryFn: async () => {
      const { data, error } = await supabase.from("page_permissions").select("page_key").eq("user_id", me!.user.id);
      if (error) throw error;
      const allowed = new Set(PAGES.map((p) => p.key));
      return new Set((data ?? []).map((r) => r.page_key).filter((k) => allowed.has(k)));
    },
  });
  const isAdmin = me?.role === "admin";
  const can = (path: string) => {
    if (isAdmin) return true;
    if (path === "/") return true;
    const set = q.data;
    if (!set) return false;
    return [...set].some((k) => path === k || path.startsWith(k + "/"));
  };
  return { can, loading: q.isLoading && me?.role === "manager", isAdmin };
}
