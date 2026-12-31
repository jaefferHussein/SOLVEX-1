import type { Metadata } from "next";
import { Logo } from "@/components/logo";
import { SectionBody } from "@/components/report-body";
import { shownSections } from "@/lib/sections";
import { openShare } from "@/lib/share";
import { longDate } from "@/lib/time";
export const metadata: Metadata = { title: "Afropay rollout reports", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

/** The manager's page. It needs no login: the long secret address is the key. */
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const reports = await openShare(token);
  const current = reports?.filter((r) => r.current) ?? [];
  return (
    <>
    <header className="border-b border-line bg-side text-white"><div className="mx-auto max-w-3xl px-4 py-7"><h1><Logo className="w-40" /></h1><p className="mt-2 text-side-ink">Daily Rollout Reports for DHL IROs</p></div></header>
    <main className="mx-auto max-w-3xl px-4 py-8">
      {!reports?.length ? <div className="panel p-6"><h2>This link does not work any more</h2><p className="mt-1 text-muted">It has expired or was turned off. Please ask for a new link.</p></div> : (
        <div className="space-y-8">
          {current.length > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div><h2 className="text-xl">Team report</h2><p className="text-muted">{current.length} visits: {current.map((r) => r.content.iroName).join(", ")}</p></div>
              <a className="btn btn-primary" href={`/share/${token}/pdf/all`}>Open full report (PDF)</a>
            </div>
          )}
          {reports.map((r) => r.current ? (
            <article key={r.id} className="panel">
              <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line px-5 py-4">
                <div className="min-w-0"><h2 className="break-words">{r.content.iroName}</h2><p className="text-muted">{r.content.location}</p><p className="text-muted">{r.content.visitType}, {longDate(r.content.date)}.</p></div>
                <a className={`btn ${current.length > 1 ? "" : "btn-primary"}`} href={`/share/${token}/pdf/${r.id}`}>Open PDF</a>
              </header>
              <div className="space-y-5 px-5 py-5">
                {shownSections(r.content.sections).map(([key, title, text]) => <section key={key}><h3 className="text-brand">{title}</h3><SectionBody k={key} text={text} /></section>)}
              </div>
            </article>
          ) : <div key={r.id} className="panel p-5"><p className="font-semibold">A report is being updated</p><p className="text-muted">Please ask for a new link to see the final version.</p></div>)}
        </div>
      )}
    </main>
    </>
  );
}
