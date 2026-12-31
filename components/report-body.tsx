import { Star } from "lucide-react";
import { factRows, stars, type SectionKey } from "@/lib/sections";

/** One section of a report, the same for the administrator and the manager. */
export function SectionBody({ k, text }: { k: SectionKey; text: string }) {
  const rows = factRows(k, text), n = k === "rating" ? stars(text) : 0;
  if (rows) {
    return <dl className="mt-1 divide-y divide-line border-y border-line">{rows.map(([l, v]) => <div key={l} className="grid gap-x-4 py-2 sm:grid-cols-2"><dt className="text-muted">{l}</dt><dd className={`break-words ${v === "Not provided" ? "text-muted" : "font-semibold"}`}>{v}</dd></div>)}</dl>;
  }
  if (n) return <p className="mt-1 flex items-center gap-3"><span className="flex gap-0.5" aria-hidden>{[1, 2, 3, 4, 5].map((i) => <Star key={i} size={20} className={i <= n ? "fill-brand text-brand" : "fill-line text-line"} />)}</span>{text}</p>;
  return <p className={`max-w-[70ch] break-words whitespace-pre-line ${text === "Not provided" ? "text-muted" : ""}`}>{text}</p>;
}
