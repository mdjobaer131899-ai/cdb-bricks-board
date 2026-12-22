import { supabase } from "@/integrations/supabase/client";

export type DayMarkInput = { id: string; present: boolean; half: boolean };

/**
 * The admin's save of one day's marks (staff page and assistant). Only absent and half days
 * need a row (no row = present), but a row the manager made by ticking someone in keeps that
 * worker's arrival time (check_in_at). Workers whose mark did not change are left alone.
 */
export async function saveDayMarks(date: string, marks: DayMarkInput[], userId: string, note: string | null = null) {
  const ids = marks.map((m) => m.id).filter(Boolean);
  if (!ids.length) return;
  const { data, error } = await (supabase as any).from("worker_attendance")
    .select("worker_id, present, is_half_day, check_in_at").eq("date", date).in("worker_id", ids);
  if (error) throw new Error(error.message);
  const old = new Map<string, { present: boolean; is_half_day: boolean; check_in_at: string | null }>(
    (data ?? []).map((r: any) => [r.worker_id, r]),
  );
  const remove: string[] = [];
  const write: Record<string, unknown>[] = [];
  for (const m of marks) {
    const o = old.get(m.id);
    const half = m.present && m.half;
    const wasPresent = !o || o.present !== false || o.is_half_day;
    if (wasPresent === m.present && !!o?.is_half_day === half) continue;
    if (m.present && !half && !o?.check_in_at) { remove.push(m.id); continue; }
    write.push({ worker_id: m.id, date, present: m.present, is_half_day: half, check_in_at: m.present ? o?.check_in_at ?? null : null, note, created_by: userId });
  }
  if (remove.length) {
    const { error: e } = await supabase.from("worker_attendance").delete().eq("date", date).in("worker_id", remove);
    if (e) throw new Error(e.message);
  }
  if (write.length) {
    const { error: e } = await (supabase as any).from("worker_attendance").upsert(write, { onConflict: "worker_id,date" });
    if (e) throw new Error(e.message);
  }
}
