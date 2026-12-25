import { createFileRoute } from "@tanstack/react-router";
import { BakiPage } from "@/components/baki-page";
import { bookOf, type BookKey } from "@/lib/baki";

export const Route = createFileRoute("/_authenticated/baki")({
  head: () => ({
    meta: [
      { title: "বাকির খাতা — CDB Bricks" },
      { name: "description", content: "বিকাশ/নগদ/রিচার্জ বাকি, ধার-দেনা আর দোকানের বাকি, তিনটি আলাদা বই।" },
    ],
  }),
  // ?b=<book>&p=<name>: a book and one name's statement have their own address
  validateSearch: (s: Record<string, unknown>): { b?: BookKey; p?: string } => {
    const b = bookOf(typeof s.b === "string" ? s.b : undefined)?.key;
    return { ...(b ? { b } : {}), ...(b && s.p != null && s.p !== "" ? { p: String(s.p) } : {}) };
  },
  component: BakiRoute,
});

function BakiRoute() {
  const { b, p } = Route.useSearch();
  return <BakiPage book={b ?? "mfs"} person={p} />;
}
