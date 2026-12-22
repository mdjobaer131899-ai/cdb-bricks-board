import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { CheckCircle2, Loader2, Save, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NameCombo } from "@/components/ui/name-combo";
import { Skeleton } from "@/components/ui/skeleton";
import { OTHERS_NAME, sortBricks } from "@/lib/brick-units";
import { bn } from "@/lib/format";
import { fetchManagerOptions, fetchMyChallan, saveMyChallan, unitOf } from "@/lib/manager";

const key = (s: string) => s.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * The manager's challan: who, whose vehicle, which brick, how many. Price and cash/credit are
 * the owner's to set at approval, so nothing here mentions money. A name that is not in the
 * list becomes a new customer when the challan is saved.
 */
export function ManagerChallanForm({ challanId }: { challanId?: string }) {
  const navigate = useNavigate();
  const optsQ = useQuery({ queryKey: ["manager", "options"], queryFn: fetchManagerOptions });
  const oldQ = useQuery({ queryKey: ["manager", "challan", challanId], enabled: !!challanId, queryFn: () => fetchMyChallan(challanId!) });

  const [customer, setCustomer] = useState("");
  const [driver, setDriver] = useState("");
  const [address, setAddress] = useState("");
  // until the address is typed by hand it follows the picked customer
  const [ownAddress, setOwnAddress] = useState(false);
  const [brickId, setBrickId] = useState("");
  const [customBrick, setCustomBrick] = useState("");
  const [quantity, setQuantity] = useState("");
  const [loaded, setLoaded] = useState(!challanId);
  const [last, setLast] = useState<string | null>(null);

  // two customers with one name are told apart by phone in the list
  const customers = useMemo(() => {
    const list = optsQ.data?.customers ?? [];
    const count = new Map<string, number>();
    for (const c of list) count.set(key(c.name), (count.get(key(c.name)) ?? 0) + 1);
    return list.map((c) => ({
      id: c.id,
      value: (count.get(key(c.name)) ?? 0) > 1 ? `${c.name} (${c.phone || c.id.slice(0, 4)})` : c.name,
      sub: c.phone,
      address: c.address,
    }));
  }, [optsQ.data]);
  const bricks = useMemo(() => sortBricks(optsQ.data?.bricks ?? []), [optsQ.data]);

  useEffect(() => {
    const o = oldQ.data;
    if (loaded || !o || !optsQ.data) return;
    setCustomer(customers.find((c) => c.id === o.customer_id)?.value ?? o.customer_name ?? "");
    setDriver(o.driver_name ?? "");
    setAddress(o.delivery_address ?? "");
    setOwnAddress(true);
    setBrickId(o.brick_type_id);
    setCustomBrick(o.custom_brick_name ?? "");
    setQuantity(String(o.quantity));
    setLoaded(true);
  }, [loaded, oldQ.data, optsQ.data, customers]);

  const known = customers.find((c) => key(c.value) === key(customer));
  useEffect(() => {
    if (loaded && !ownAddress) setAddress(known?.address ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [known?.id, ownAddress, loaded]);
  const brick = bricks.find((b) => b.id === brickId);
  const unit = unitOf(brick?.name);
  const qty = Number(quantity);

  const save = useMutation({
    mutationFn: async (_again: boolean) => {
      if (!key(customer)) throw new Error("গ্রাহকের নাম লিখুন");
      if (!brick) throw new Error("ইটের ধরন বেছে নিন");
      if (brick.name === OTHERS_NAME && !customBrick.trim()) throw new Error("ইটের ধরনের নাম লিখুন");
      if (!(qty > 0)) throw new Error("পরিমাণ লিখুন");
      if (!Number.isInteger(qty)) throw new Error(unit === "ফুট" ? "আদলা পুরো ফুটে লিখুন (দশমিক নয়)" : "ইটের সংখ্যা পূর্ণ সংখ্যায় লিখুন");
      return saveMyChallan({
        id: challanId ?? null, customerId: known?.id ?? null, customerName: customer, driverName: driver, address,
        brickTypeId: brick.id, customBrickName: customBrick, quantity: qty,
      });
    },
    onSuccess: (r, again) => {
      toast.success(`চালান ${r.challan_no} সেভ হয়েছে${r.new_customer ? " · নতুন গ্রাহক যোগ হয়েছে" : ""}`);
      if (!again) { navigate({ to: "/challans" }); return; }
      setLast(`${customer.trim()} · ${brick?.name} ${bn(qty)} ${unit}`);
      setCustomer(""); setDriver(""); setAddress(""); setOwnAddress(false); setQuantity(""); setCustomBrick("");
      window.scrollTo({ top: 0 });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (optsQ.isLoading || (challanId && oldQ.isLoading)) return <Skeleton className="mx-auto h-80 max-w-xl rounded-2xl" />;
  if (optsQ.error) return <p className="p-6 text-center text-sm text-destructive">{(optsQ.error as Error).message}</p>;
  if (challanId && (!oldQ.data || oldQ.data.status !== "pending")) {
    return (
      <div className="mx-auto max-w-xl space-y-3 p-6 text-center">
        <h1 className="text-lg font-semibold">এই চালান আর বদলানো যাবে না</h1>
        <p className="text-sm text-muted-foreground">অনুমোদন হয়ে গেলে শুধু মালিক বদলাতে পারেন।</p>
        <Button variant="outline" onClick={() => navigate({ to: "/challans" })}>চালান তালিকায় যান</Button>
      </div>
    );
  }

  return (
    <form className="mx-auto max-w-xl space-y-5" onSubmit={(e) => { e.preventDefault(); if (!save.isPending) save.mutate(false); }}>
      <div>
        <h1 className="text-xl font-bold md:text-2xl">{challanId ? "চালান বদলান" : "নতুন চালান"}</h1>
        {challanId && <p className="text-sm text-muted-foreground">{oldQ.data?.challan_no}</p>}
      </div>

      {last && (
        <p className="flex items-center gap-2 rounded-xl border border-success/40 bg-success/10 px-3 py-2 text-sm">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden="true" /> সেভ হয়েছে: {last}
        </p>
      )}

      <div className="space-y-4 rounded-2xl border bg-card p-4">
        <div className="space-y-1.5">
          <Label htmlFor="mc-customer">গ্রাহকের নাম</Label>
          <NameCombo id="mc-customer" value={customer} onChange={setCustomer} options={customers} placeholder="নাম লিখুন"
            emptyText="তালিকায় নেই, নতুন গ্রাহক হিসেবে যোগ হবে" />
          {key(customer) && !known && (
            <p className="flex items-center gap-1.5 text-xs font-semibold text-info">
              <UserPlus className="h-3.5 w-3.5" aria-hidden="true" /> নতুন গ্রাহক হিসেবে যোগ হবে
            </p>
          )}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="mc-address">ঠিকানা</Label>
          <Input id="mc-address" className="h-11" value={address} placeholder="কোথায় যাবে (না থাকলে খালি রাখুন)" autoComplete="off"
            onChange={(e) => { setOwnAddress(true); setAddress(e.target.value); }} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="mc-driver">গাড়ির মালিক/ড্রাইভার</Label>
          <NameCombo id="mc-driver" value={driver} onChange={setDriver} options={optsQ.data?.drivers ?? []} placeholder="নাম লিখুন (না থাকলে খালি রাখুন)" />
        </div>
      </div>

      <div className="space-y-4 rounded-2xl border bg-card p-4">
        <div className="space-y-2">
          <Label>ইটের ধরন</Label>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="ইটের ধরন">
            {bricks.map((b) => (
              <button key={b.id} type="button" role="radio" aria-checked={b.id === brickId} onClick={() => setBrickId(b.id)}
                className={`min-h-[52px] rounded-xl border px-2 text-[15px] font-bold transition active:scale-95 ${b.id === brickId ? "border-primary bg-primary/10 text-primary ring-1 ring-primary" : "bg-background"}`}>
                {b.name}
              </button>
            ))}
          </div>
        </div>
        {brick?.name === OTHERS_NAME && (
          <div className="space-y-1.5">
            <Label htmlFor="mc-custom">ইটের ধরনের নাম লিখুন</Label>
            <Input id="mc-custom" className="h-11" value={customBrick} onChange={(e) => setCustomBrick(e.target.value)} />
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="mc-qty">কত {unit}</Label>
          <div className="relative">
            <Input id="mc-qty" type="number" inputMode="numeric" min={1} step="1" className="h-14 pr-16 text-2xl font-bold" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
            <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center font-semibold text-muted-foreground">{unit}</span>
          </div>
        </div>
      </div>

      <div className="grid gap-2">
        <Button type="submit" className="h-12 text-base" disabled={save.isPending || !loaded}>
          {save.isPending ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <Save className="mr-2 h-5 w-5" />} সেভ
        </Button>
        {!challanId && (
          <Button type="button" variant="outline" className="h-12 text-base" disabled={save.isPending} onClick={() => save.mutate(true)}>সেভ, আরেকটা</Button>
        )}
      </div>
    </form>
  );
}
