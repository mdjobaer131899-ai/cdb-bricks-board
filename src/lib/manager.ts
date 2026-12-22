import { supabase } from "@/integrations/supabase/client";
import { ADLA_NAMES } from "@/lib/brick-units";

/**
 * Everything a manager's login may read or write (migration manager_panel). The database
 * functions return no price, wage or balance, and a manager has no other way to the tables,
 * so the manager's pages must use only these.
 */
export type ManagerOptions = {
  customers: { id: string; name: string; phone: string | null; address: string | null }[];
  bricks: { id: string; name: string }[];
  drivers: string[];
  /** the paper book's next number, and the ones left out among the last 30 */
  next_no: number; missing: number[]; today: string;
};
export type ManagerChallan = {
  id: string; challan_no: string; sale_date: string; created_at: string;
  customer_id: string | null; customer_name: string | null; driver_name: string | null; delivery_address: string | null;
  brick_type_id: string; brick_name: string | null; custom_brick_name: string | null;
  quantity: number; status: "pending" | "approved" | "rejected";
};
export type AttendanceWorker = { id: string; name: string; present: boolean; half: boolean; check_in_at: string | null; locked: boolean };
export type AttendanceDay = { date: string; today: string; finished: boolean; yesterday_open: boolean; workers: AttendanceWorker[] };

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await (supabase.rpc as any)(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export const fetchManagerOptions = () => rpc<ManagerOptions>("manager_challan_options");
export const fetchMyChallans = (date: string) => rpc<ManagerChallan[]>("manager_my_challans", { p_date: date });
export const fetchMyChallan = async (id: string) => (await rpc<ManagerChallan[]>("manager_my_challans", { p_id: id }))[0] ?? null;
export const deleteMyChallan = (id: string) => rpc<null>("manager_delete_challan", { p_id: id });
export const saveMyChallan = (p: {
  id: string | null; customerId: string | null; customerName: string; driverName: string; address: string;
  brickTypeId: string; customBrickName: string; quantity: number;
  /** null: today / the next number (or, on a saved challan, what it already has) */
  date: string | null; serial: number | null;
}) => rpc<{ id: string; challan_no: string; new_customer: boolean }>("manager_save_challan", {
  p_id: p.id, p_customer_id: p.customerId, p_customer_name: p.customerName, p_driver_name: p.driverName,
  p_brick_type_id: p.brickTypeId, p_custom_brick_name: p.customBrickName, p_quantity: p.quantity, p_address: p.address,
  p_date: p.date, p_no: p.serial,
});

/** today, or yesterday when it was not finished; the database refuses any other day */
export const fetchAttendance = (date: string | null) => rpc<AttendanceDay>("manager_attendance_today", { p_date: date });
export const markAttendance = (p: { workerId: string; present: boolean; half: boolean; date: string }) =>
  rpc<AttendanceDay>("manager_mark_attendance", { p_worker_id: p.workerId, p_present: p.present, p_half: p.half, p_date: p.date });
export const finishAttendance = (date: string) => rpc<AttendanceDay>("manager_finish_attendance", { p_date: date });

/** CDB-20261221-931 → 931, the number on the paper challan */
export const challanSerial = (no: string | null | undefined) => { const m = /-(\d+)$/.exec(no ?? ""); return m ? Number(m[1]) : null; };
/** a number as it is written on paper: no thousands comma */
export const bnSerial = (n: number | null | undefined) => (n == null ? "" : String(n).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]));
export const enNumber = (s: string) => s.replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d))).replace(/\D/g, "");
/** YYYY-MM-DD plus or minus whole days */
export const shiftDate = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export const unitOf = (brickName: string | null | undefined) => (ADLA_NAMES.has(brickName ?? "") ? "ফুট" : "পিস");
export const challanBrick = (c: ManagerChallan) => c.custom_brick_name || c.brick_name || "—";
