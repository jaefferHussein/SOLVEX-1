import type { Metadata } from "next";
import Link from "next/link";
import { enableRetries, testIntegration } from "@/app/actions";
import { ActionButton } from "@/components/client";
import { ConnectManager } from "@/components/manager-chat";
import { PasswordForm } from "@/components/password-form";
import { requireAdmin } from "@/lib/auth";
import { ManagerForm } from "@/components/manager-form";
import { AdminChannelForm } from "@/components/settings-form";
import { Badge, PageHead } from "@/components/ui";
import { missingEnv, whatsappOn, type Provider } from "@/lib/channels/config";
import { sql } from "@/lib/db";
import { getManager } from "@/lib/deliver";
import { getManagerChat } from "@/lib/manager";
import { retriesOn } from "@/lib/setup";
import { dateTime } from "@/lib/time";
export const metadata: Metadata = { title: "Settings" };

const PROVIDERS: [Provider, string, string][] = [
  ["whatsapp", "WhatsApp", "Sends questionnaires through the WhatsApp Business Cloud API."], ["telegram", "Telegram", "Sends questionnaires through your Telegram bot."],
  ["email", "Email", "Optional. Sends approved PDFs to your manager. You can also share a link instead."], ["ai", "AI writing (optional, paid)", "You do not need this. EXM already writes every report from the answers, for free."],
];
export default async function Page() {
  const admin = await requireAdmin();
  const [manager, [channel], integrations, retries, chat] = await Promise.all([
    getManager(), sql<{ channel: "whatsapp" | "telegram" | null }[]>`select value->>'channel' as channel from settings where key = 'admin_channel'`,
    sql<{ provider: Provider; verified_at: Date | null; last_error: string | null }[]>`select * from integrations`,
    retriesOn(), getManagerChat(),
  ]);
  return (
    <>
      <PageHead title="Settings" />
      <section className="panel mb-6 p-5"><h2 className="mb-4">Your manager</h2><ManagerForm initial={{ name: manager?.name ?? "", email: manager?.email ?? "", telegram: manager?.telegram ?? "" }} /><div className="mt-5 border-t border-line pt-5"><ConnectManager chat={chat} simulated={missingEnv("telegram").length > 0} /></div></section>
      <section className="panel p-5"><AdminChannelForm channel={channel?.channel === "whatsapp" && !whatsappOn() ? null : channel?.channel ?? null} whatsapp={whatsappOn()} /></section>
      <h2 className="mt-10 mb-3">Connections</h2>
      <ul className="panel divide-y divide-line">
        {PROVIDERS.filter(([p]) => p !== "whatsapp" || whatsappOn()).map(([p, name, about]) => {
          const missing = missingEnv(p), i = integrations.find((x) => x.provider === p), partly = missing.length > 0 && missing.length < { whatsapp: 4, telegram: 3, email: 2, ai: 1 }[p];
          return (
            <li key={p} className="flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-4">
              <div className="min-w-60 flex-1"><p className="font-semibold">{name}</p><p className="hint">{about}</p>
                {missing.length > 0 && p !== "ai" && <p className="hint">Missing on the server: <span className="break-all">{missing.join(", ")}</span></p>}
                {!missing.length && i?.last_error && <p className="text-sm text-bad">Last test failed: {i.last_error}</p>}</div>
              {missing.length ? <span className="flex gap-2">{partly && <Badge tone="bad">Not fully configured</Badge>}{p === "ai" ? <Badge>Off</Badge> : <Badge tone="wait">SIMULATED</Badge>}</span>
                : i?.verified_at ? <Badge tone="good">Verified {dateTime(i.verified_at)}</Badge> : <Badge tone="wait">Configured but not tested</Badge>}
              {!missing.length && <ActionButton className="btn btn-small" action={testIntegration.bind(null, p)}>Send a test</ActionButton>}
            </li>
          );
        })}
        <li className="flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-4">
          <div className="min-w-60 flex-1"><p className="font-semibold">Automatic retries</p><p className="hint">Every minute, EXM tries failed messages again, even when nobody has it open. Free.</p></div>
          {retries ? <Badge tone="good">On</Badge> : <><Badge tone="wait">Off</Badge><ActionButton className="btn btn-small" action={enableRetries}>Turn on</ActionButton></>}
        </li>
      </ul>
      <p className="hint mt-2">A connection is only Verified after a real test succeeds. A SIMULATED connection sends nothing to real people.</p>
      <h2 className="mt-10 mb-2">Questionnaires</h2>
      <p className="mb-3 text-muted">Change how questions are worded. Finished reports keep the wording that was used.</p>
      <Link className="btn" href="/settings/questions">Edit questions</Link>
      <section className="panel mt-10 p-5"><h2>Login password</h2><p className="mt-1 mb-4 text-muted">You log in as {admin.email}.</p><PasswordForm email={admin.email} /></section>
    </>
  );
}
