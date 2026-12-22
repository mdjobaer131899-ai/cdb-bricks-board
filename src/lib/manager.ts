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
};
export type ManagerChallan = {
  id: string; challan_no: string; sale_date: string; created_at: string;
  customer_id: string | null; customer_name: string | null; driver_name: string | null; delivery_address: string | null;
  brick_type_id: string; brick_name: string | null; custom_brick_name: string | null;
  quantity: number; status: "pending" | "approved" | "rejected";
};
export type AttendanceWorker = { id: string; name: string; present: boolean; half: boolean; check_in_at: string | null; locked: boolean };
export type AttendanceDay = { date: string; finished: boolean; workers: AttendanceWorker[] };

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
}) => rpc<{ id: string; challan_no: string; new_customer: boolean }>("manager_save_challan", {
  p_id: p.id, p_customer_id: p.customerId, p_customer_name: p.customerName, p_driver_name: p.driverName,
  p_brick_type_id: p.brickTypeId, p_custom_brick_name: p.customBrickName, p_quantity: p.quantity, p_address: p.address,
});

export const fetchAttendanceToday = () => rpc<AttendanceDay>("manager_attendance_today");
export const markAttendance = (p: { workerId: string; present: boolean; half: boolean }) =>
  rpc<AttendanceDay>("manager_mark_attendance", { p_worker_id: p.workerId, p_present: p.present, p_half: p.half });
export const finishAttendance = () => rpc<AttendanceDay>("manager_finish_attendance");

export const unitOf = (brickName: string | null | undefined) => (ADLA_NAMES.has(brickName ?? "") ? "ফুট" : "পিস");
export const challanBrick = (c: ManagerChallan) => c.custom_brick_name || c.brick_name || "—";
