import { ADLA_NAMES } from "@/lib/brick-units";

/**
 * The manager's challan by voice, and names that look alike. Everything is worked out on the
 * phone from the customer and brick lists the form already has: no AI call, so nothing about
 * money can come back to a manager, and nothing is saved until he reads the form and taps সেভ.
 */

/** bricks (pieces) or adla (feet) on one truck */
export const PER_TRUCK = { ইট: 2000, আদলা: 100 } as const;
export const perTruck = (brickName: string | null | undefined) => (ADLA_NAMES.has(brickName ?? "") ? PER_TRUCK.আদলা : PER_TRUCK.ইট);

const enDigits = (s: string) => s.replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d)));
// NFC keeps ড়, ঢ়, য় as letter + dot; phones also type them as one code
const tidy = (s: string) =>
  enDigits(s.normalize("NFC").toLowerCase()).replace(/(\d),(?=\d)/g, "$1").replace(/[।,;:!?"'“”‘’()[\]–—\-./|]/g, " ").replace(/\s+/g, " ").trim();

// ---------- names ----------
const TITLES = new Set(["মোঃ", "মো", "মোহাম্মদ", "মোহাম্মাদ", "মুহাম্মদ", "মিয়া", "জনাব", "ভাই", "সাহেব", "হাজী", "হাজি"].map((t) => t.normalize("NFC")));

/** spellings that sound the same become one: ী=ি, ণ=ন, শ=ষ=স, য=জ, ওয়া=অ … */
const fold = (w: string) =>
  w.normalize("NFC").replace(/^ওয়া/u, "অ").replace(/^ও/, "অ")
    .replace(/[ীৃ]/g, "ি").replace(/ূ/g, "ু").replace(/ণ/g, "ন").replace(/[শষ]/g, "স").replace(/য(?!়)/g, "জ")
    .replace(/[ড়ঢ়]়?|ড়|ঢ়/gu, (m) => (m.length > 1 || /[ড়ঢ়]/.test(m) ? "র" : m))
    .replace(/[ঁঃ়্]/g, "").replace(/(.)\1/g, "$1");

function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
const sameWord = (a: string, b: string) => {
  const x = fold(a), y = fold(b);
  return x === y || (Math.min(x.length, y.length) >= 4 && distance(x, y) <= 1);
};
/** a spoken name can carry an ending: রহিমের, রহিমকে, আলীর */
const sameSpoken = (said: string, name: string) =>
  sameWord(said, name) || [/(ের|কে)$/, /র$/].some((end) => end.test(said) && fold(said.replace(end, "")) === fold(name));
const words = (s: string) => tidy(s).split(" ").filter(Boolean);
const nameWords = (s: string) => {
  const all = words(s);
  const own = all.filter((w) => !TITLES.has(w));
  return own.length ? own : all;
};

/** customers whose name shares its first or any whole word with the typed one ("নজরুল" → "নজরুল ইসলাম") */
export function similarNames<T extends { value: string }>(typed: string, list: T[], max = 4): T[] {
  const t = nameWords(typed);
  if (!t.length || t.join("").length < 3) return [];
  const common = new Set(["ইসলাম", "আলী", "হোসেন", "আহমেদ", "মিয়া", "শেখ", "মোল্লা", "উদ্দিন", "রহমান", "মাস্টার"].map((w) => fold(w)));
  return list
    .map((c) => {
      const n = nameWords(c.value);
      const hits = t.filter((w) => n.some((x) => sameWord(w, x)));
      const telling = hits.filter((w) => !common.has(fold(w))).length;
      return { c, score: hits.length === t.length ? 2 + hits.length : telling };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map((x) => x.c);
}

// ---------- numbers ----------
const ONES: Record<string, number> = {
  শূন্য: 0, এক: 1, একটা: 1, একটি: 1, দুই: 2, দু: 2, দুইটা: 2, তিন: 3, চার: 4, পাঁচ: 5, পাচ: 5, ছয়: 6, ছয: 6, সাত: 7, আট: 8, নয়: 9, দশ: 10,
  এগারো: 11, এগার: 11, বারো: 12, বার: 12, তেরো: 13, চৌদ্দ: 14, পনেরো: 15, পনের: 15, ষোলো: 16, ষোল: 16, সতেরো: 17, আঠারো: 18, উনিশ: 19,
  বিশ: 20, কুড়ি: 20, পঁচিশ: 25, ত্রিশ: 30, তিরিশ: 30, পঁয়ত্রিশ: 35, চল্লিশ: 40, পঁয়তাল্লিশ: 45, পঞ্চাশ: 50, ষাট: 60, সত্তর: 70, পঁচাত্তর: 75, আশি: 80, নব্বই: 90,
};
const NUM = new Map(Object.entries(ONES).map(([k, v]) => [k.normalize("NFC"), v]));
const HUNDRED = /^(শ|শো|শত|শ'|একশ|একশো)$/;
const TRUCK = new Set(["গাড়ি", "গাড়ী", "ট্রাক", "টিপ", "ট্রিপ"].map((w) => w.normalize("NFC")));

/** one number starting at word i: "২ হাজার ৫০০", "নয়শ", "দেড় হাজার", "সাড়ে তিন হাজার", "এক গাড়ি" */
function readNumber(w: string[], i: number): { n: number; trucks: number | null; next: number } | null {
  let at = i, total = 0, cur: number | null = null, add = 0;
  const half: Record<string, [number, number]> = { "দেড়": [1.5, 0], "আড়াই": [2.5, 0], "আধা": [0.5, 0], "হাফ": [0.5, 0], "সাড়ে": [0, 0.5], "সোয়া": [0, 0.25] };
  const halves = new Map(Object.entries(half).map(([k, v]) => [k.normalize("NFC"), v]));
  for (; at < w.length; at++) {
    const x = w[at];
    const joined = /^(.+?)(শো|শত|শ|হাজার)$/.exec(x);
    const h = halves.get(x);
    if (h) { if (cur !== null || total) break; if (h[0]) cur = h[0]; else add = h[1]; continue; }
    if (/^\d+(হাজার)?$/.test(x)) {
      if (cur !== null) break;
      const v = parseInt(x, 10);
      if (x.endsWith("হাজার")) total += v * 1000; else cur = v + add;
      add = 0; continue;
    }
    if (NUM.has(x)) { if (cur !== null) break; cur = NUM.get(x)! + add; add = 0; continue; }
    if (x === "হাজার") { total += (cur ?? 1) * 1000; cur = null; continue; }
    if (HUNDRED.test(x)) { if (x.startsWith("এক") && cur !== null) break; total += (x.startsWith("এক") ? 1 : cur ?? 1) * 100; cur = null; continue; }
    if (joined && (NUM.has(joined[1]) || /^\d+$/.test(joined[1]))) {
      if (cur !== null) break;
      const v = NUM.get(joined[1]) ?? Number(joined[1]);
      total += (v + add) * (joined[2] === "হাজার" ? 1000 : 100); add = 0; continue;
    }
    break;
  }
  if (cur === null && !total) return null;
  const n = total + (cur ?? 0);
  if (TRUCK.has(w[at])) return { n, trucks: n, next: at + 1 };
  return { n, trucks: null, next: at };
}

// ---------- the whole sentence ----------
export type HeardChallan = {
  customerId?: string; customer?: string; address?: string; driver?: string;
  brickId?: string; quantity?: number; serial?: number; daysAgo?: number;
};

const BREAK = "|";
const FILLER = new Set(["চালান", "নতুন", "একটা", "একটি", "লেখো", "লিখো", "লেখ", "লিখুন", "করো", "করেন", "দাও", "দেন", "দিলাম", "গেছে", "গেল", "যাবে", "নিয়েছে", "নিছে", "নিল", "নামে", "গ্রাহক", "গ্রাহকের", "নাম", "হবে", "পিস", "পিছ", "ফুট", "ফিট", "টা", "টি", "ইট", "ইটা", "ইটের", "আর", "হলো", "হল", "জন্য"].map((w) => w.normalize("NFC")));

/** "আলী মুনসুর চাপাত পিকেট দুই হাজার" → customer, address, brick, quantity; what was not said stays undefined */
export function hearChallan(
  text: string,
  customers: { id: string; value: string }[],
  bricks: { id: string; name: string }[],
): HeardChallan {
  const out: HeardChallan = {};
  let t = ` ${tidy(text)} `;
  const cut = (re: RegExp, use: (m: RegExpExecArray) => void) => {
    const m = re.exec(t);
    if (!m) return false;
    use(m);
    t = `${t.slice(0, m.index)} ${BREAK} ${t.slice(m.index + m[0].length)}`;
    return true;
  };

  cut(/ চালান (?:নং|নম্বর|নাম্বার|নাম্বর)? ?(\d{1,6}) /, (m) => { out.serial = Number(m[1]); });
  cut(/ (গতকালের|গতকাল|গত কাল|গত পরশু|পরশু|আজকের|আজকে|আজ) /, (m) => { out.daysAgo = m[1].includes("পরশু") ? 2 : m[1].startsWith("আজ") ? 0 : 1; });

  // brick type first, so "এক নম্বর" is not read as a quantity
  const brick = (name: string) => bricks.find((b) => b.name.normalize("NFC") === name.normalize("NFC"))?.id;
  cut(/ (?:মিক্সার|মিকচার|মিক্স|মিক্সড|মিশ্র)(?: আদলা| আধলা)? /, () => { out.brickId = brick("মিক্সার আদলা"); })
    || cut(/ (?:পিকেট|পিকেটের|পিকিট|পিকেড|পিকট|টিকেট|picket) /, () => { out.brickId = brick("পিকেট"); })
    || cut(/ (?:(1|এক|২|2|দুই|দু) ?(?:নং|নম্বর|নাম্বার|নাম্বর|নম্বরের|নাম্বারি|নম্বরি))(?: (আদলা|আধলা|ইটের আদলা|ইট|ইটা))? /, (m) => {
      const second = !["1", "এক"].includes(m[1]);
      out.brickId = brick(`${second ? "২" : "১"} নং ${/আদলা|আধলা/.test(m[2] ?? "") ? "আদলা" : "ইট"}`);
    });
  const isAdla = ADLA_NAMES.has(bricks.find((b) => b.id === out.brickId)?.name ?? "") || (!out.brickId && / (আদলা|আধলা) /.test(t));

  // the last number said is the quantity
  const w = t.trim().split(" ").filter(Boolean);
  let best: { from: number; to: number; q: number } | null = null;
  for (let i = 0; i < w.length; ) {
    const r = readNumber(w, i);
    if (!r) { i++; continue; }
    const q = r.trucks !== null ? r.trucks * (isAdla ? PER_TRUCK.আদলা : PER_TRUCK.ইট) : r.n;
    if (q > 0 && Number.isInteger(q)) best = { from: i, to: r.next, q };
    i = r.next;
  }
  if (best) { out.quantity = best.q; w.splice(best.from, best.to - best.from, BREAK); }

  // names and places: labels first, then what is left (customer, then address)
  const parts: { kind: "" | "address" | "driver"; words: string[] }[] = [{ kind: "", words: [] }];
  for (let i = 0; i < w.length; i++) {
    const x = w[i];
    if (x === BREAK) parts.push({ kind: "", words: [] });
    else if (/^(ঠিকানা|ঠিকানায়|গ্রাম)$/.test(x)) parts.push({ kind: "address", words: [] });
    else if (/^(ড্রাইভার|চালক|ড্রাইভারের)$/.test(x) || (TRUCK.has(x.replace(/র$/, "")) && /^(মালিক|ড্রাইভার)$/.test(w[i + 1] ?? ""))) {
      if (TRUCK.has(x.replace(/র$/, ""))) i++;
      if (/^(মালিক|ড্রাইভার)$/.test(w[i + 1] ?? "")) i++;
      parts.push({ kind: "driver", words: [] });
    } else if (!FILLER.has(x) && !/^(আদলা|আধলা)$/.test(x)) parts[parts.length - 1].words.push(x);
  }
  const said = (k: string) => parts.find((p) => p.kind === k && p.words.length)?.words.join(" ");
  if (said("address")) out.address = said("address");
  if (said("driver")) out.driver = said("driver");

  const free = parts.filter((p) => !p.kind && p.words.length).map((p) => p.words);
  const first = free.shift();
  if (first) {
    // the longest name wins, then the one said exactly (মোস্তা and মোস্তফা are two people);
    // two equally good ones are left for the form to ask about
    let hit = null as { id: string; value: string; used: number; score: number } | null;
    let tie = false;
    for (const c of customers) {
      const full = words(c.value), short = nameWords(c.value);
      for (const n of [full, short]) {
        if (n.length > first.length || !n.every((x, i) => sameSpoken(first[i], x))) continue;
        const score = n.length * 10 + n.filter((x, i) => x === first[i]).length;
        if (score === hit?.score && hit.id !== c.id) tie = true;
        if (score > (hit?.score ?? 0)) { hit = { id: c.id, value: c.value, used: n.length, score }; tie = false; }
      }
    }
    if (hit && !tie) {
      out.customerId = hit.id;
      out.customer = hit.value;
      const rest = first.slice(hit.used);
      if (rest.length && !out.address) out.address = rest.join(" ");
    } else {
      // part of a known name ("নজরুল"): keep the said word, the form asks who it is; the rest is the place
      const like = customers.some((c) => nameWords(c.value).some((x) => sameSpoken(first[0], x)));
      out.customer = like && first.length > 1 && !customers.some((c) => nameWords(c.value).some((x) => sameSpoken(first[1], x))) ? first[0] : first.join(" ");
      if (like && out.customer === first[0] && first.length > 1 && !out.address) out.address = first.slice(1).join(" ");
    }
  }
  if (free.length && !out.address) out.address = free[0].join(" ");
  return out;
}
