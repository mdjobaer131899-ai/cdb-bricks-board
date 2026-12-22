import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { CheckCircle2, Loader2, Mic, Save, Square, Truck, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NameCombo } from "@/components/ui/name-combo";
import { Skeleton } from "@/components/ui/skeleton";
import { OTHERS_NAME, sortBricks } from "@/lib/brick-units";
import { hearChallan, perTruck, similarNames } from "@/lib/challan-voice";
import { bn, bnDate, todayBD } from "@/lib/format";
import { bnSerial, challanSerial, enNumber, fetchManagerOptions, fetchMyChallan, saveMyChallan, shiftDate, unitOf } from "@/lib/manager";
import { useDictation } from "@/lib/use-dictation";

const key = (s: string) => s.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
const CHIP = "min-h-10 rounded-full border px-3 text-sm font-semibold transition active:scale-95";
/** a number further than this from the next one is asked about before it is saved */
const FAR = 20;

/**
 * The manager's challan: who, whose vehicle, which brick, how many. Price and cash/credit are
 * the owner's to set at approval, so nothing here mentions money. It can be said in one
 * sentence (the boxes fill, nothing is saved by itself). A name that is not in the list becomes
 * a new customer, after the names that look like it have been turned down.
 */
export function ManagerChallanForm({ challanId }: { challanId?: string }) {
  const navigate = useNavigate();
  const optsQ = useQuery({ queryKey: ["manager", "options"], queryFn: fetchManagerOptions });
  const oldQ = useQuery({ queryKey: ["manager", "challan", challanId], enabled: !!challanId, queryFn: () => fetchMyChallan(challanId!) });

  const [customer, setCustomer] = useState("");
  /** the typed name the manager said is a new person */
  const [newName, setNewName] = useState("");
  const [driver, setDriver] = useState("");
  const [address, setAddress] = useState("");
  // until the address is typed by hand it follows the picked customer
  const [ownAddress, setOwnAddress] = useState(false);
  const [brickId, setBrickId] = useState("");
  const [customBrick, setCustomBrick] = useState("");
  const [quantity, setQuantity] = useState("");
  const [date, setDate] = useState(todayBD());
  /** the number typed by hand; empty = the next one */
  const [serial, setSerial] = useState("");
  const [loaded, setLoaded] = useState(!challanId);
  const [saved, setSaved] = useState<{ no: string; line: string; isNew: boolean } | null>(null);
  const [heard, setHeard] = useState("");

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
    setDate(o.sale_date);
    setSerial(String(challanSerial(o.challan_no) ?? ""));
    setLoaded(true);
  }, [loaded, oldQ.data, optsQ.data, customers]);

  const known = customers.find((c) => key(c.value) === key(customer));
  useEffect(() => {
    if (loaded && !ownAddress) setAddress(known?.address ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [known?.id, ownAddress, loaded]);
  const alike = useMemo(() => (known || !key(customer) ? [] : similarNames(customer, customers)), [known, customer, customers]);
  const askWho = alike.length > 0 && newName !== key(customer);

  const brick = bricks.find((b) => b.id === brickId);
  const unit = unitOf(brick?.name);
  const qty = Number(quantity);
  const nextNo = optsQ.data?.next_no ?? null;
  const missing = (optsQ.data?.missing ?? []).slice(-6);
  const today = todayBD();

  const voice = useDictation((said) => {
    const h = hearChallan(said, customers, bricks);
    setHeard(said);
    if (h.customer) { setCustomer(h.customer); setNewName(""); setOwnAddress(false); }
    if (h.address) { setAddress(h.address); setOwnAddress(true); }
    if (h.driver) setDriver(h.driver);
    if (h.brickId) setBrickId(h.brickId);
    if (h.quantity) setQuantity(String(h.quantity));
    if (h.serial) setSerial(String(h.serial));
    if (h.daysAgo !== undefined) setDate(shiftDate(todayBD(), -h.daysAgo));
    const left = [!h.customer && "নাম", !h.brickId && "ইটের ধরন", !h.quantity && "পরিমাণ"].filter(Boolean);
    if (left.length) toast.message(`${left.join(", ")} বোঝা যায়নি, দেখে নিন`);
  });

  const save = useMutation({
    mutationFn: async () => {
      if (!key(customer)) throw new Error("গ্রাহকের নাম লিখুন");
      if (askWho) throw new Error("গ্রাহক কে, নামের নিচ থেকে বেছে নিন");
      if (!brick) throw new Error("ইটের ধরন বেছে নিন");
      if (brick.name === OTHERS_NAME && !customBrick.trim()) throw new Error("ইটের ধরনের নাম লিখুন");
      if (!(qty > 0)) throw new Error("পরিমাণ লিখুন");
      if (!Number.isInteger(qty)) throw new Error(unit === "ফুট" ? "আদলা পুরো ফুটে লিখুন (দশমিক নয়)" : "ইটের সংখ্যা পূর্ণ সংখ্যায় লিখুন");
      return saveMyChallan({
        id: challanId ?? null, customerId: known?.id ?? null, customerName: customer, driverName: driver, address,
        brickTypeId: brick.id, customBrickName: customBrick, quantity: qty,
        date, serial: serial ? Number(serial) : null,
      });
    },
    onSuccess: (r) => {
      toast.success(`চালান ${bnSerial(challanSerial(r.challan_no))} সেভ হয়েছে`);
      if (challanId) { navigate({ to: "/challans" }); return; }
      setSaved({ no: bnSerial(challanSerial(r.challan_no)), line: `${customer.trim()} · ${customBrick.trim() || brick?.name} ${bn(qty)} ${unit}`, isNew: r.new_customer });
      window.scrollTo({ top: 0 });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const submit = () => {
    if (save.isPending) return;
    // one wrong digit here would shift every number after it
    if (serial && nextNo && Math.abs(Number(serial) - nextNo) > FAR && Number(serial) !== challanSerial(oldQ.data?.challan_no)
      && !confirm(`পরের নম্বর ${bnSerial(nextNo)}, আপনি দিয়েছেন ${bnSerial(Number(serial))}। এটাই ঠিক?`)) return;
    save.mutate();
  };
  /** the next challan: of the same customer (only the quantity is asked again) or an empty form */
  const again = (same: boolean) => {
    setSaved(null); setSerial(""); setQuantity(""); setHeard("");
    if (same) return;
    setCustomer(""); setNewName(""); setDriver(""); setAddress(""); setOwnAddress(false); setBrickId(""); setCustomBrick("");
  };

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

  if (saved) {
    return (
      <div className="mx-auto max-w-xl space-y-4">
        <div className="space-y-1 rounded-2xl border border-success/40 bg-success/10 px-4 py-6 text-center" role="status">
          <CheckCircle2 className="mx-auto h-10 w-10 text-success" aria-hidden="true" />
          <h1 className="text-xl font-bold">চালান {saved.no} সেভ হয়েছে</h1>
          <p className="break-words text-[15px]">{saved.line}</p>
          <p className="text-sm text-muted-foreground">{bnDate(date)}{saved.isNew ? " · নতুন গ্রাহক যোগ হয়েছে" : ""}</p>
        </div>
        <div className="grid gap-2">
          <Button className="h-auto min-h-14 whitespace-normal text-base" onClick={() => again(true)}>{customer.trim()}-এর আরেকটা চালান</Button>
          <Button variant="outline" className="h-14 text-base" onClick={() => again(false)}>অন্য গ্রাহকের চালান</Button>
          <Button variant="ghost" className="h-12 text-base" onClick={() => navigate({ to: "/challans" })}>তালিকা দেখুন</Button>
        </div>
      </div>
    );
  }

  return (
    <form className="mx-auto max-w-xl space-y-5" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <h1 className="text-xl font-bold md:text-2xl">{challanId ? "চালান বদলান" : "নতুন চালান"}</h1>

      {!challanId && voice.supported && (
        <div className="space-y-2">
          <Button type="button" variant={voice.listening ? "destructive" : "outline"} onClick={voice.toggle}
            className={`h-14 w-full text-base ${voice.listening ? "animate-pulse" : "border-primary/50 text-primary"}`}>
            {voice.listening ? <Square className="mr-2 h-5 w-5" /> : <Mic className="mr-2 h-5 w-5" />}
            {voice.listening ? "শুনছি… থামাতে চাপুন" : "মুখে বলুন"}
          </Button>
          <p className="px-1 text-sm text-muted-foreground" aria-live="polite">
            {voice.listening ? (voice.text || "যেমন: আলী মুনসুর, চাপাত, পিকেট, দুই হাজার")
              : heard ? <>শুনেছি: “{heard}”। নিচে মিলিয়ে সেভ দিন।</>
              : "নাম, ঠিকানা, ইটের ধরন আর পরিমাণ একসাথে বলুন। ফর্ম নিজে ভরে যাবে।"}
          </p>
        </div>
      )}

      <div className="space-y-4 rounded-2xl border bg-card p-4">
        <div className="space-y-1.5">
          <Label htmlFor="mc-customer">গ্রাহকের নাম</Label>
          <NameCombo id="mc-customer" value={customer} onChange={setCustomer} options={customers} placeholder="নাম লিখুন"
            emptyText="তালিকায় নেই, নতুন গ্রাহক হিসেবে যোগ হবে" />
          {askWho ? (
            <div className="space-y-2 rounded-xl border border-warning/50 bg-warning/10 p-3">
              <p className="text-sm font-semibold">ইনি কি তালিকার কেউ?</p>
              <div className="flex flex-wrap gap-2">
                {alike.map((c) => (
                  <button key={c.id} type="button" className={`${CHIP} border-primary bg-card text-primary`} onClick={() => setCustomer(c.value)}>{c.value}</button>
                ))}
                <button type="button" className={`${CHIP} bg-card`} onClick={() => setNewName(key(customer))}>না, নতুন গ্রাহক</button>
              </div>
            </div>
          ) : key(customer) && !known ? (
            <p className="flex items-center gap-1.5 text-xs font-semibold text-info">
              <UserPlus className="h-3.5 w-3.5" aria-hidden="true" /> নতুন গ্রাহক হিসেবে যোগ হবে
            </p>
          ) : null}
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
              <button key={b.id} type="button" role="radio" aria-checked={b.id === brickId}
                onClick={() => {
                  // 2,000 pieces must not stay behind as 2,000 feet
                  if (unitOf(b.name) !== unit) setQuantity("");
                  setBrickId(b.id);
                }}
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
        <div className="space-y-2">
          <Label htmlFor="mc-qty">কত {unit}</Label>
          <div className="relative">
            <Input id="mc-qty" type="number" inputMode="numeric" min={1} step="1" className="h-14 pr-16 text-2xl font-bold" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
            <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center font-semibold text-muted-foreground">{unit}</span>
          </div>
          {brick && brick.name !== OTHERS_NAME && (
            <button type="button" onClick={() => setQuantity(String(perTruck(brick.name)))}
              className={`${CHIP} inline-flex items-center gap-1.5 ${qty === perTruck(brick.name) ? "border-primary bg-primary/10 text-primary" : "bg-background"}`}>
              <Truck className="h-4 w-4" aria-hidden="true" /> ১ গাড়ি = {bn(perTruck(brick.name))} {unit}
            </button>
          )}
        </div>
      </div>

      <div className="space-y-4 rounded-2xl border bg-card p-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="mc-no">চালান নং</Label>
            <Input id="mc-no" inputMode="numeric" autoComplete="off" className="h-11 text-lg font-bold placeholder:font-semibold"
              value={serial ? bnSerial(Number(serial)) : ""} placeholder={bnSerial(nextNo)}
              onChange={(e) => setSerial(enNumber(e.target.value).slice(0, 6))} />
          </div>
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="mc-date">তারিখ</Label>
            <Input id="mc-date" type="date" className="h-11" min={shiftDate(today, -7)} max={today} value={date}
              onChange={(e) => e.target.value && setDate(e.target.value)} />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {serial ? "খাতার নম্বরটাই বসবে।" : `খালি রাখলে ${bnSerial(nextNo)} নিজে বসবে।`}
          {date !== today && <b className="text-destructive"> তারিখ আজকের নয়: {bnDate(date)}</b>}
        </p>
        {!challanId && missing.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold">বাদ পড়া নম্বর:</span>
            {missing.map((n) => (
              <button key={n} type="button" onClick={() => setSerial(String(n))}
                className={`${CHIP} ${Number(serial) === n ? "border-primary bg-primary/10 text-primary" : "bg-background"}`}>{bnSerial(n)}</button>
            ))}
          </div>
        )}
      </div>

      <Button type="submit" className="h-14 w-full text-lg" disabled={save.isPending || !loaded || voice.listening}>
        {save.isPending ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <Save className="mr-2 h-5 w-5" />} সেভ
      </Button>
    </form>
  );
}
