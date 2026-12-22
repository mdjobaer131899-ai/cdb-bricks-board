import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Save, CheckCircle2, Trash2, Calculator, FileText, Lock, Wallet } from "lucide-react";
import { ProcessStepBar } from "@/components/process-step-bar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NameCombo } from "@/components/ui/name-combo";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { supabase } from "@/integrations/supabase/client";
import { sdb } from "@/lib/season-db";
import { fetchActiveBrickTypes, fetchAllCustomers } from "@/lib/sales-queries";
import { useCurrentUser } from "@/lib/use-current-user";
import { ManagerChallanForm } from "@/components/manager-challan-form";
import { isoDate, bn } from "@/lib/format";
import { fetchBookings, isOpen } from "@/lib/bookings";
import { PAY_MODES, PAY_MODE_LABEL, type PayMode, discountLabel, fetchCustomerBalance, fetchCustomerDiscount } from "@/lib/customer-account";
import { fetchCustomerOpeningDues, OPENING_NONE, PIECES_PER_TRUCK, openingDueLabel, piecesLabel } from "@/lib/opening-adjust";
import { toast } from "sonner";

const CASH_VALUE = "__cash__";
const CONTRACT_TYPE_LABEL: Record<string, string> = {
  yearly_fixed: "বার্ষিক ফিক্সড",
  short_term: "শর্ট-টার্ম",
  cash: "ক্যাশ",
};

export const Route = createFileRoute("/_authenticated/entries/$id/edit")({
  head: () => ({ meta: [{ title: "এন্ট্রি এডিট — CDB Bricks" }] }),
  component: RolePage,
});

const BRICK_ORDER = [
  "১ নং ইট",
  "২ নং ইট",
  "পিকেট",
  "১ নং আদলা",
  "২ নং আদলা",
  "মিক্সার আদলা",
  "অন্যান্য",
];
const ADLA_NAMES = new Set(["১ নং আদলা", "২ নং আদলা", "মিক্সার আদলা"]);
const OTHERS_NAME = "অন্যান্য";

/** a manager gets his own page (no money on it); the admin's page below is not even loaded */
function RolePage() {
  const { id } = Route.useParams();
  const { data: me, loading } = useCurrentUser();
  if (loading && !me) return null;
  return me?.role === "admin" ? <EditEntryPage /> : <ManagerChallanForm key={id} challanId={id} />;
}

function EditEntryPage() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: me, loading: meLoading } = useCurrentUser();
  const isAdmin = me?.role === "admin";

  const entryQ = useQuery({
    queryKey: ["sales-entry", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("sales_entries")
        .select("*, customer:customers(id, name, phone, created_by)")
        .eq("id", id)
        .single();
      if (error) throw error;
      return data;
    },
  });
  const bricksQ = useQuery({ queryKey: ["brick-types-active"], queryFn: fetchActiveBrickTypes });

  const orderedBricks = useMemo(() => {
    const list = bricksQ.data ?? [];
    return [...list].sort((a, b) => {
      const ia = BRICK_ORDER.indexOf(a.name);
      const ib = BRICK_ORDER.indexOf(b.name);
      if (ia === -1 && ib === -1) return a.name.localeCompare(b.name);
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    });
  }, [bricksQ.data]);

  const [challanNo, setChallanNo] = useState("");
  const [saleDate, setSaleDate] = useState(isoDate(new Date()));
  const [customerName, setCustomerName] = useState("");
  const [driverName, setDriverName] = useState("");
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [brickTypeId, setBrickTypeId] = useState("");
  const [customBrickName, setCustomBrickName] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unitPrice, setUnitPrice] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [confirmApprove, setConfirmApprove] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [contractId, setContractId] = useState<string>("");
  const [openingId, setOpeningId] = useState<string>("");
  // how a day's-price challan is paid, and the cash taken with it (only admins change these)
  const [payMode, setPayMode] = useState<PayMode | "">("");
  const [cashReceived, setCashReceived] = useState("");
  const [priceTouched, setPriceTouched] = useState(false);

  // the customer's fixed-price bookings that hold this brick type (lib/bookings.ts)
  // while it waits for approval the admin may put the challan on the right customer (a manager
  // can type a name wrongly, which makes a new customer)
  const [newCustomer, setNewCustomer] = useState<{ id: string; name: string } | null>(null);
  const [pickCustomer, setPickCustomer] = useState(false);
  const [customerText, setCustomerText] = useState("");
  const customerId = newCustomer?.id ?? entryQ.data?.customer_id;
  const customersQ = useQuery({ queryKey: ["customers-all"], queryFn: fetchAllCustomers, enabled: isAdmin && pickCustomer });
  const bookingsQ = useQuery({
    queryKey: ["bookings", customerId],
    enabled: !!customerId && isAdmin,
    queryFn: () => fetchBookings({ customerId: customerId! }),
  });
  const bookingOptions = (bookingsQ.data ?? [])
    .filter((b) => b.id === entryQ.data?.contract_id || isOpen(b))
    .flatMap((b) => {
      const it = b.items.find((i) => i.brick_type_id === brickTypeId);
      return it ? [{ id: b.id, no: b.no, rate: it.rate, remaining: it.remaining }] : [];
    });
  const selectedBooking = bookingOptions.find((c) => c.id === contractId);

  // গত বছরের গ্রাহক বকেয়া — এই চালান দিয়ে সমন্বয় করা যাবে
  const openingQ = useQuery({
    queryKey: ["customer-opening-dues", customerId],
    enabled: !!customerId && isAdmin,
    queryFn: () => fetchCustomerOpeningDues(customerId!),
  });
  const openDues = (openingQ.data ?? []).filter(
    (d) => d.remaining_amount > 0.009 || d.id === openingId,
  );
  const selectedOpening = openDues.find((d) => d.id === openingId);
  const hasOpening = !!openingId && openingId !== OPENING_NONE;
  // bricks against last season's advance go at that season's price (lock_opening_rate in the DB)
  const openRate = hasOpening ? selectedOpening?.unit_rate ?? null : null;
  // bricks still owed on that advance, counting this challan's own pieces back in when it is
  // already linked to it (the summary view counts pending challans too)
  const openingRoom = selectedOpening?.remaining_qty != null
    ? selectedOpening.remaining_qty + (entryQ.data && (entryQ.data as any).opening_balance_id === selectedOpening.id ? Number(entryQ.data.quantity) || 0 : 0)
    : null;

  useEffect(() => {
    const e = entryQ.data;
    if (!e || loaded) return;
    setChallanNo(e.challan_no);
    setSaleDate(e.sale_date);
    setCustomerName(e.customer?.name ?? "");
    setDriverName(e.driver_name ?? "");
    setVehicleNumber(e.vehicle_number ?? "");
    setDeliveryAddress(e.delivery_address ?? "");
    setBrickTypeId(e.brick_type_id);
    setCustomBrickName(e.custom_brick_name ?? "");
    setQuantity(String(e.quantity));
    setUnitPrice(String(e.unit_price ?? 0));
    setNotes(e.notes ?? "");
    setContractId(e.contract_id ?? CASH_VALUE);
    setOpeningId((e as any).opening_balance_id ?? "");
    setPayMode(((e as any).pay_mode as PayMode | null) ?? "");
    setCashReceived(Number((e as any).cash_received) > 0 ? String((e as any).cash_received) : "");
    setLoaded(true);
  }, [entryQ.data, loaded]);

  // a challan against a booking always takes the booking's price for its brick type
  useEffect(() => {
    if (!isAdmin || !selectedBooking) return;
    setUnitPrice(String(selectedBooking.rate));
  }, [contractId, selectedBooking?.rate, isAdmin]);

  // and a challan against last season's advance takes that advance's price
  useEffect(() => {
    if (!isAdmin || openRate == null) return;
    setUnitPrice(String(openRate));
  }, [openingId, openRate, isAdmin]);

  // a day's-price challan says how it is paid
  const needsPay = !selectedBooking && !hasOpening;
  const balanceQ = useQuery({
    queryKey: ["customer-balance", customerId],
    enabled: !!customerId && isAdmin && entryQ.data?.status === "pending",
    queryFn: () => fetchCustomerBalance(customerId!),
  });
  const discountQ = useQuery({
    queryKey: ["customer-discount", customerId],
    enabled: !!customerId && isAdmin,
    queryFn: () => fetchCustomerDiscount(customerId!),
  });
  const advanceLeft = Math.max(0, -(balanceQ.data ?? 0));
  const discount = discountQ.data ?? 0;

  // a manager's pending challan has no price yet: start from the day's price, less the
  // customer's discount when it is taken from this season's advance
  useEffect(() => {
    const e = entryQ.data;
    if (!loaded || !isAdmin || !e || e.status !== "pending" || priceTouched || !needsPay) return;
    if (Number(e.unit_price) > 0 && payMode === ((e as any).pay_mode ?? "")) return;
    const day = Number(orderedBricks.find((b) => b.id === brickTypeId)?.default_unit_price) || 0;
    if (day <= 0) return;
    setUnitPrice(String(Math.max(0, Math.round((day - (payMode === "advance" ? discount : 0)) * 100) / 100)));
  }, [loaded, isAdmin, entryQ.data, priceTouched, needsPay, payMode, discount, brickTypeId, orderedBricks]);

  const entry = entryQ.data;
  const selectedBrick = orderedBricks.find((b) => b.id === brickTypeId);
  const isAdla = selectedBrick ? ADLA_NAMES.has(selectedBrick.name) : false;
  const isOthers = selectedBrick?.name === OTHERS_NAME;
  const quantityLabel = isAdla ? "মোট পরিমাণ (ফুট) / Total Quantity (Feet)" : "মোট ইট (পিস)";

  const canEdit =
    !!entry &&
    (isAdmin || (entry.status === "pending" && entry.created_by === me?.user.id));

  // Admin viewing a pending entry: only "Amount" is editable; other fields locked.
  // After approval, admin can edit everything again.
  const isPending = entry?.status === "pending";
  const lockedForAdminApproval = isAdmin && isPending;
  const fieldsDisabled = !canEdit || lockedForAdminApproval;

  const isNewCustomer = !!entry?.customer && !entry.customer.phone && entry.customer.created_by === entry.created_by && entry.created_by !== me?.user.id;
  const nameCount = new Map<string, number>();
  for (const c of customersQ.data ?? []) nameCount.set(c.name, (nameCount.get(c.name) ?? 0) + 1);
  const customerOptions = (customersQ.data ?? []).map((c) => ({
    id: c.id, name: c.name, sub: c.phone,
    value: (nameCount.get(c.name) ?? 0) > 1 ? `${c.name} (${c.phone || c.id.slice(0, 4)})` : c.name,
  }));
  /** another customer has other bookings, old dues and advance money, so those are picked again */
  function chooseCustomer(text: string) {
    setCustomerText(text);
    const c = customerOptions.find((o) => o.value === text);
    if (!c || c.id === customerId) return;
    setNewCustomer({ id: c.id, name: c.name });
    setCustomerName(c.name);
    setContractId(CASH_VALUE);
    setOpeningId("");
    setPayMode("");
    setCashReceived("");
    setPickCustomer(false);
    setCustomerText("");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!entry || !me) return;
    if (!canEdit) {
      toast.error("এই এন্ট্রি এডিট করা যাবে না");
      return;
    }
    // Pending entry for admin: blocked from save — must approve first.
    if (lockedForAdminApproval) {
      toast.error("পরিবর্তনের জন্য আগে অনুমোদন করুন");
      return;
    }
    if (!challanNo.trim() || !brickTypeId || !quantity) {
      toast.error("সকল প্রয়োজনীয় তথ্য পূরণ করুন");
      return;
    }
    if (!customerName.trim()) {
      toast.error("গ্রাহকের নাম লিখুন");
      return;
    }
    if (isOthers && !customBrickName.trim()) {
      toast.error("ইটের ধরনের নাম লিখুন");
      return;
    }
    // sales_entries.quantity is a whole number: adla is sold in whole feet
    if (!(Number(quantity) > 0) || !Number.isInteger(Number(quantity))) {
      toast.error(isAdla ? "আদলা পুরো ফুটে লিখুন (দশমিক নয়)" : "পরিমাণ পূর্ণ সংখ্যায় লিখুন");
      return;
    }
    setBusy(true);
    // the customer's own name is changed on the customer page, never from one challan
    // (renaming here used to rename the customer on every challan)

    const qty = Number(quantity) || 1;
    const finalUnit = isAdmin ? (Number(unitPrice) || 0) : Number(entry.unit_price);
    const finalAmount = isAdmin ? finalUnit * qty : Number(entry.total_amount);

    const { error } = await supabase
      .from("sales_entries")
      .update({
        challan_no: challanNo.trim(),
        sale_date: saleDate,
        brick_type_id: brickTypeId,
        custom_brick_name: isOthers ? customBrickName.trim() : null,
        quantity: qty,
        unit_price: finalUnit,
        total_amount: finalAmount,
        driver_name: driverName || null,
        vehicle_number: vehicleNumber || null,
        delivery_address: deliveryAddress.trim() || null,
        notes: notes || null,
        ...(isAdmin ? { contract_id: contractId && contractId !== CASH_VALUE ? contractId : null } : {}),
        ...(isAdmin ? { opening_balance_id: hasOpening ? openingId : null } : {}),
        ...(isAdmin ? payFields() : {}),
      })
      .eq("id", entry.id);
    setBusy(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("এন্ট্রি আপডেট হয়েছে");
    qc.invalidateQueries({ queryKey: ["sales"] });
    qc.invalidateQueries({ queryKey: ["sales-entry", id] });
    qc.invalidateQueries({ queryKey: ["customers-all"] });
    navigate({ to: "/challans" });
  }


  // pay mode and cash: only for a day's-price challan (a booking or last season's advance has none)
  function payFields() {
    return {
      pay_mode: needsPay && payMode ? payMode : null,
      cash_received: needsPay && payMode === "cash" ? Number(cashReceived) || 0 : 0,
    };
  }

  async function handleApprove() {
    if (!entry || !me || !isAdmin) return;
    if (needsPay && !payMode) {
      toast.error("টাকা কীভাবে — নগদ, অগ্রিম থেকে না বাকিতে, বেছে নিন");
      setConfirmApprove(false);
      return;
    }
    if (needsPay && payMode === "cash" && !(Number(cashReceived) > 0)) {
      toast.error("কত টাকা নগদ পেলেন, লিখুন");
      setConfirmApprove(false);
      return;
    }
    if (!(Number(quantity) > 0) || !Number.isInteger(Number(quantity))) {
      toast.error(isAdla ? "আদলা পুরো ফুটে লিখুন (দশমিক নয়)" : "পরিমাণ পূর্ণ সংখ্যায় লিখুন");
      setConfirmApprove(false);
      return;
    }
    const qty = Number(quantity) || 1;
    const unit = Number(unitPrice) || 0;
    const amt = unit * qty;
    if (unit <= 0) {
      toast.error("একক মূল্য দিন");
      setConfirmApprove(false);
      return;
    }
    // one challan = one truck; the booking must still have a truck for it
    // (this challan, if already waiting on the booking, is counted in what is left)
    if (selectedBooking) {
      const own = entry.contract_id === selectedBooking.id && entry.status === "pending" ? 1 : 0;
      if (selectedBooking.remaining + own < 1) {
        toast.error(`বুকিং ${selectedBooking.no}-এর সব গাড়ি দেওয়া শেষ। এটা আজকের দামে দিন।`);
        setConfirmApprove(false);
        return;
      }
    }
    setBusy(true);
    const { error } = await supabase
      .from("sales_entries")
      .update({
        ...(newCustomer ? { customer_id: newCustomer.id } : {}),
        status: "approved",
        approved_by: me.user.id,
        approved_at: new Date().toISOString(),
        unit_price: unit,
        total_amount: amt,
        contract_id: contractId && contractId !== CASH_VALUE ? contractId : null,
        opening_balance_id: hasOpening ? openingId : null,
        ...payFields(),
      })
      .eq("id", entry.id);
    setBusy(false);
    setConfirmApprove(false);
    if (error) { toast.error(error.message); return; }
    toast.success(`চালান ${entry.challan_no} অনুমোদিত`);
    qc.invalidateQueries({ queryKey: ["sales"] });
    qc.invalidateQueries({ queryKey: ["sales-entry", id] });
    qc.invalidateQueries({ queryKey: ["customers-all"] });
    qc.invalidateQueries({ queryKey: ["opening-balances"] });
    qc.invalidateQueries({ queryKey: ["customer-opening-dues"] });
    qc.invalidateQueries({ queryKey: ["ledger"] });
    qc.invalidateQueries({ queryKey: ["cash"] });
    qc.invalidateQueries({ queryKey: ["customer-balance"] });
    navigate({ to: "/approvals" });
  }


  async function handleDelete() {
    if (!entry) return;
    setBusy(true);
    const { error } = await sdb.from("sales_entries").delete().eq("id", entry.id);
    setBusy(false);
    setConfirmDelete(false);
    if (error) { toast.error(error.message); return; }
    toast.success(`চালান ${entry.challan_no} মুছে ফেলা হয়েছে`);
    qc.invalidateQueries({ queryKey: ["sales"] });
    qc.invalidateQueries({ queryKey: ["customers-all"] });
    navigate({ to: isAdmin && entry.status === "pending" ? "/approvals" : "/challans" });
  }



  if (meLoading || entryQ.isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!entry) {
    return <div className="p-6 text-sm text-muted-foreground">এন্ট্রি পাওয়া যায়নি।</div>;
  }

  if (!canEdit) {
    return (
      <div className="mx-auto max-w-xl space-y-3 p-6 text-center">
        <h2 className="text-lg font-semibold">এই এন্ট্রি এডিট করা যাবে না</h2>
        <p className="text-sm text-muted-foreground">
          এই এন্ট্রি পরিবর্তন করার অনুমতি নেই।
        </p>
        <Button variant="outline" onClick={() => navigate({ to: "/challans" })}>ফিরে যান</Button>
      </div>
    );
  }

  const steps: { label: string; status: "done" | "current" | "upcoming" }[] = [
    { label: "তৈরি", status: "done" },
    {
      label: "মূল্য নির্ধারণ",
      status: entry.status === "pending" ? (Number(unitPrice) > 0 ? "current" : "current") : "done",
    },
    {
      label: "অনুমোদন",
      status: entry.status === "approved" ? "done" : "upcoming",
    },
  ];

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h2 className="text-xl font-bold tracking-tight md:text-2xl">এন্ট্রি এডিট</h2>
        <p className="text-sm text-muted-foreground">
          {lockedForAdminApproval
            ? "দাম আর টাকা কীভাবে (নগদ, অগ্রিম না বাকি) বসিয়ে অনুমোদন দিন। অনুমোদনের পরে সব ফিল্ড পরিবর্তন করা যাবে।"
            : "এডমিন অনুমোদনের আগ পর্যন্ত পরিবর্তন করা যাবে"}
        </p>
      </div>

      <Card className="border-border/60 bg-gradient-to-br from-card to-card/60">
        <CardContent className="p-4">
          <ProcessStepBar steps={steps} />
        </CardContent>
      </Card>


      <form onSubmit={handleSubmit} className="space-y-5">
        <Card>
          <CardHeader className="pb-3"><CardTitle className="text-base">চালান তথ্য</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>চালান নং</Label>
              <Input value={challanNo} onChange={(e) => setChallanNo(e.target.value)} required disabled={fieldsDisabled} />
            </div>
            <div className="space-y-1.5">
              <Label>তারিখ</Label>
              <Input type="date" value={saleDate} onChange={(e) => setSaleDate(e.target.value)} required disabled={fieldsDisabled} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3"><CardTitle className="text-base">গ্রাহক</CardTitle></CardHeader>
          <CardContent>
            <div className="space-y-1.5">
              <Label>গ্রাহকের নাম</Label>
              <Input value={customerName} readOnly disabled aria-describedby="customer-name-help" />
              {lockedForAdminApproval && !newCustomer && isNewCustomer && (
                <p className="rounded-lg bg-info/10 px-3 py-2 text-sm font-semibold text-info">নতুন গ্রাহক: ম্যানেজার এই নামে নতুন যোগ করেছেন। নামটা ঠিক আছে কিনা দেখে নিন।</p>
              )}
              {lockedForAdminApproval ? (
                pickCustomer ? (
                  <div className="space-y-1.5 pt-1">
                    <Label>আসল গ্রাহক কে?</Label>
                    <NameCombo value={customerText} onChange={chooseCustomer} options={customerOptions} placeholder="নাম লিখে তালিকা থেকে বেছে নিন" emptyText="এই নামে কেউ নেই" />
                    <button type="button" className="text-sm font-bold text-primary" onClick={() => { setPickCustomer(false); setCustomerText(""); }}>থাক, বদলাব না</button>
                  </div>
                ) : (
                  <button type="button" className="text-sm font-bold text-primary" onClick={() => setPickCustomer(true)}>অন্য গ্রাহক বেছে নিন</button>
                )
              ) : (
                <p id="customer-name-help" className="text-xs text-muted-foreground">গ্রাহকের নাম বদলাতে গ্রাহক পাতায় যান।</p>
              )}
              {newCustomer && <p className="text-xs text-muted-foreground">অনুমোদন দিলে চালানটি {newCustomer.name}-এর হিসাবে যাবে। ভুল নামের গ্রাহক গ্রাহক পাতা থেকে মুছে দিতে পারেন।</p>}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3"><CardTitle className="text-base">ডেলিভারি ও ইটের তথ্য</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label>ঠিকানা <span className="text-muted-foreground">(ঐচ্ছিক)</span></Label>
              <Input value={deliveryAddress} onChange={(e) => setDeliveryAddress(e.target.value)} disabled={fieldsDisabled} />
            </div>
            <div className="space-y-1.5">
              <Label>গাড়ির মালিক/ড্রাইভার</Label>
              <Input value={driverName} onChange={(e) => setDriverName(e.target.value)} disabled={fieldsDisabled} />
            </div>
            <div className="space-y-1.5">
              <Label>গাড়ির নম্বর <span className="text-muted-foreground">(ঐচ্ছিক)</span></Label>
              <Input value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value)} disabled={fieldsDisabled} />
            </div>
            <div className="space-y-1.5">
              <Label>ইটের ধরন</Label>
              {fieldsDisabled ? (
                <Input
                  value={
                    selectedBrick?.name === OTHERS_NAME
                      ? (customBrickName || OTHERS_NAME)
                      : (selectedBrick?.name ?? entry.custom_brick_name ?? "—")
                  }
                  disabled
                />
              ) : (
                <Select value={brickTypeId} onValueChange={setBrickTypeId}>
                  <SelectTrigger><SelectValue placeholder="নির্বাচন করুন" /></SelectTrigger>
                  <SelectContent>
                    {orderedBricks.map((b) => (
                      <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            <div className="space-y-1.5">
              <Label>{quantityLabel}</Label>
              <Input type="number" min={1} step="1" inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value)} required disabled={fieldsDisabled} />
            </div>
            {isOthers && !fieldsDisabled && (
              <div className="space-y-1.5 sm:col-span-2">
                <Label>ইটের ধরনের নাম লিখুন</Label>
                <Input value={customBrickName} onChange={(e) => setCustomBrickName(e.target.value)} required />
              </div>
            )}
          </CardContent>
        </Card>

        {isAdmin && (
          <Card className="border-primary/30">
            <CardHeader className="pb-3 flex flex-row items-center justify-between">
              <CardTitle className="text-base flex items-center gap-2">
                <FileText className="h-4 w-4 text-primary" />
                ঠিক দামে বুকিং
              </CardTitle>
              {selectedBooking && (
                <Badge variant="outline" className="text-xs gap-1">
                  <Lock className="h-3 w-3" /> রেট লক
                </Badge>
              )}
            </CardHeader>
            <CardContent className="space-y-2">
              <Label>এই ইট কি কোনো বুকিং থেকে?</Label>
              <Select value={contractId || CASH_VALUE} onValueChange={setContractId}>
                <SelectTrigger>
                  <SelectValue placeholder="বুকিং বা সাধারণ বিক্রি" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={CASH_VALUE}>
                    <span className="inline-flex items-center gap-2">
                      <Wallet className="h-4 w-4" /> বুকিং নয় — আজকের দামে
                    </span>
                  </SelectItem>
                  {bookingOptions.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.no} · প্রতি পিস ৳{bn(c.rate)} · বাকি {bn(c.remaining)} গাড়ি
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {bookingsQ.isLoading && (
                <p className="text-xs text-muted-foreground">বুকিং লোড হচ্ছে…</p>
              )}
              {!bookingsQ.isLoading && bookingOptions.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  এই গ্রাহকের এই ইটের কোনো বুকিং নেই — আজকের দামে বিক্রি হবে।
                </p>
              )}
              {selectedBooking && (
                <div className="rounded-md bg-muted/40 p-2 text-xs text-muted-foreground">
                  দাম বুকিংয়ের: <span className="font-semibold text-foreground">৳{bn(selectedBooking.rate)}</span> প্রতি পিস (বদলানো যায় না)
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {isAdmin && openDues.length > 0 && (
          <Card className="border-info/40">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">গত বছরের বকেয়া থেকে সমন্বয়</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <Label>এই চালান কি গত বছরের অগ্রিমের বিপরীতে?</Label>
              <Select value={openingId || OPENING_NONE} onValueChange={(v) => setOpeningId(v === OPENING_NONE ? "" : v)}>
                <SelectTrigger>
                  <SelectValue placeholder="নির্বাচন করুন" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={OPENING_NONE}>— না, এ বছরের নতুন বিক্রয় —</SelectItem>
                  {openDues.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {openingDueLabel(d)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {selectedOpening ? (
                <div className="space-y-1 text-xs text-muted-foreground">
                  {openRate != null && (
                    <p>
                      দাম গত বছরের চুক্তিমতো: প্রতি পিস <b className="text-foreground">৳{bn(openRate)}</b> (গাড়ি ৳{bn(openRate * PIECES_PER_TRUCK)}) — বদলানো যাবে না।
                    </p>
                  )}
                  <p>
                    এই চালানের টাকা শুধু {bn(selectedOpening.fiscal_year)} সালের বাকি থেকে কাটবে, এ বছরের অগ্রিম বা বাকিতে যাবে না।
                  </p>
                  {openingRoom != null && (Number(quantity) || 0) > openingRoom && (
                    <p className="font-semibold text-destructive">
                      গত বছরের বাকি আছে মাত্র {piecesLabel(openingRoom)} — পরিমাণ এর বেশি।
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  গত বছরের অগ্রিমের বিপরীতে ইট দিলে এখানে নির্বাচন করুন।
                </p>
              )}
            </CardContent>
          </Card>
        )}

        {needsPay && isAdmin && (() => {
          const total = (Number(unitPrice) || 0) * (Number(quantity) || 0);
          const cash = Number(cashReceived) || 0;
          return (
            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-base">টাকা কীভাবে?</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                <Select value={payMode || "none"} onValueChange={(v) => setPayMode(v === "none" ? "" : (v as PayMode))}>
                  <SelectTrigger><SelectValue placeholder="বেছে নিন" /></SelectTrigger>
                  <SelectContent>
                    {!payMode && <SelectItem value="none">{isPending ? "— বেছে নিন —" : "— বলা নেই (বাকি ধরা হবে) —"}</SelectItem>}
                    {PAY_MODES.map((m) => (
                      <SelectItem key={m.value} value={m.value}>{m.label} — {m.hint}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {payMode === "cash" && (
                  <div className="space-y-1.5">
                    <Label>নগদ পেলাম (৳)</Label>
                    <Input type="number" inputMode="decimal" min={0} value={cashReceived} onChange={(e) => setCashReceived(e.target.value)} />
                    {cash > 0 && total > 0 && Math.abs(cash - total) > 0.5 && (
                      <p className="text-xs text-warning">
                        চালান ৳{bn(total)}, নগদ ৳{bn(cash)} — পার্থক্য ৳{bn(Math.abs(Math.round(total - cash)))} গ্রাহকের {cash < total ? "বাকিতে" : "অগ্রিমে"} যাবে।
                      </p>
                    )}
                  </div>
                )}
                {payMode === "advance" && (
                  <p className="text-xs text-muted-foreground">
                    {entry.status === "pending" && `অগ্রিম জমা আছে ৳${bn(Math.round(advanceLeft))}। `}
                    {discount > 0 ? `ছাড় ${discountLabel(discount)} — দাম আজকের দাম থেকে ছাড় বাদে।` : "এই গ্রাহকের কোনো ছাড় ঠিক করা নেই (গ্রাহকের পাতায় দেওয়া যায়)।"}
                  </p>
                )}
                {payMode === "advance" && entry.status === "pending" && total > advanceLeft + 0.5 && (
                  <p className="text-xs text-warning">
                    অগ্রিমের চেয়ে ৳{bn(Math.round(total - advanceLeft))} বেশি — সেটা গ্রাহকের বাকিতে যাবে।
                  </p>
                )}
              </CardContent>
            </Card>
          );
        })()}

        {needsPay && !isAdmin && (entry as any).pay_mode && (
          <div className="rounded-lg border p-3 text-sm">
            টাকা: <b>{PAY_MODE_LABEL[(entry as any).pay_mode as PayMode]}</b>
            {(entry as any).pay_mode === "cash" && ` · নগদ ৳${bn(Number((entry as any).cash_received) || 0)}`}
          </div>
        )}

        {isAdmin && (
          <Card>
            <CardHeader className="pb-3"><CardTitle className="text-base">টাকার পরিমান</CardTitle></CardHeader>
            <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>একক মূল্য (৳ / {isAdla ? "ফুট" : "পিস"})</Label>
                <div className="relative">
                  <Calculator className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-primary/70" />
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    value={unitPrice}
                    disabled={!!selectedBooking || openRate != null}
                    onChange={(e) => { setPriceTouched(true); setUnitPrice(e.target.value); }}
                    className="pl-9 font-semibold text-primary"
                    placeholder="০"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>মোট টাকার পরিমান (৳)</Label>
                <Input
                  disabled
                  value={((Number(unitPrice) || 0) * (Number(quantity) || 0)).toFixed(2)}
                  className="font-semibold"
                />
              </div>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader className="pb-3"><CardTitle className="text-base">মন্তব্য</CardTitle></CardHeader>
          <CardContent>
            <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} disabled={fieldsDisabled} />
          </CardContent>
        </Card>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end sm:flex-wrap">
          <Button type="button" variant="outline" onClick={() => navigate({ to: "/challans" })}>বাতিল</Button>
          {isAdmin && (
            <Button
              type="button"
              variant="outline"
              className="text-destructive border-destructive/40 hover:bg-destructive/10"
              disabled={busy}
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 className="mr-2 h-4 w-4" /> ডিলেট
            </Button>
          )}
          {!lockedForAdminApproval && (
            <Button type="submit" disabled={busy} variant="secondary">
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
              পরিবর্তন সংরক্ষণ
            </Button>
          )}
          {isAdmin && entry.status === "pending" && (
            <Button
              type="button"
              disabled={busy || !(Number(unitPrice) > 0)}
              onClick={() => setConfirmApprove(true)}
              className="bg-success text-success-foreground hover:bg-success/90"
            >
              <CheckCircle2 className="mr-2 h-4 w-4" /> কনফার্ম ও অনুমোদন
            </Button>
          )}
        </div>
      </form>


      <AlertDialog open={confirmApprove} onOpenChange={(o) => !o && setConfirmApprove(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>অনুমোদন নিশ্চিত করুন</AlertDialogTitle>
            <AlertDialogDescription>
              চালান <span className="font-semibold">{entry.challan_no}</span> অনুমোদিত হবে এবং টাকার পরিমান সংরক্ষিত হবে।
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>বাতিল</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); handleApprove(); }}
              disabled={busy}
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} অনুমোদন করুন
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmDelete} onOpenChange={(o) => !o && setConfirmDelete(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>চালান মুছে ফেলবেন?</AlertDialogTitle>
            <AlertDialogDescription>
              চালান নং <span className="font-semibold">{entry.challan_no}</span> স্থায়ীভাবে মুছে যাবে।
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>বাতিল</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); handleDelete(); }}
              disabled={busy}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} মুছে ফেলুন
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
