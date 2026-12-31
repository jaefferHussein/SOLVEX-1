"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@supabase/ssr";
import type { ActionResult } from "@/lib/action";

type Toast = { text: string; bad: boolean } | null;
const ToastContext = createContext<(t: Toast) => void>(() => {});

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<Toast>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.bad ? 9000 : 4500);
    return () => clearTimeout(t);
  }, [toast]);
  return (
    <ToastContext value={setToast}>
      {children}
      <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-20 z-50 lg:bottom-6 flex justify-center">
        {toast && (
          <div className={`pointer-events-auto flex max-w-lg items-start gap-3 rounded-lg px-4 py-3 font-medium shadow-[0_8px_24px_oklch(0_0_0/0.5)] ${toast.bad ? "bg-alert text-white" : "bg-ink text-canvas"}`}>
            <span>{toast.text}</span>
            <button className="underline underline-offset-2" onClick={() => setToast(null)}>Close</button>
          </div>
        )}
      </div>
    </ToastContext>
  );
}

/** Runs a server action, shows its message, and tells the caller when it worked. */
export function useAction() {
  const [pending, start] = useTransition();
  const toast = useContext(ToastContext);
  const router = useRouter();
  const run = useCallback((fn: () => Promise<ActionResult>, onOk?: (r: Extract<ActionResult, { ok: true }>) => void, onError?: (e: string) => void) => {
    start(async () => {
      let r: ActionResult;
      try { r = await fn(); } catch { r = { ok: false, error: "No connection to the server. Please check your internet and try again." }; }
      if (r.ok) {
        if (r.message) toast({ text: r.message, bad: false });
        onOk?.(r);
        router.refresh();
      } else {
        if (onError) onError(r.error); else toast({ text: r.error, bad: true });
      }
    });
  }, [router, toast]);
  return { pending, run };
}

export function ActionButton({ action, children, confirm, className = "btn", goTo, disabled }: {
  action: () => Promise<ActionResult>; children: React.ReactNode; confirm?: string; className?: string; goTo?: string; disabled?: boolean;
}) {
  const { pending, run } = useAction();
  const router = useRouter();
  return (
    <button type="button" className={className} disabled={pending || disabled} aria-busy={pending}
      onClick={() => { if (!confirm || window.confirm(confirm)) run(action, () => { if (goTo) router.push(goTo); }); }}>
      {pending ? "Working…" : children}
    </button>
  );
}

/** Refreshes the page when the database changes. Data still comes from the server, never from the event itself. */
export function Live({ url, apiKey }: { url: string; apiKey: string }) {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    const supabase = createBrowserClient(url, apiKey);
    const refresh = () => { clearTimeout(timer.current); timer.current = setTimeout(() => router.refresh(), 250); };
    let channel: ReturnType<typeof supabase.channel> | undefined;
    let closed = false;
    void (async () => {
      const { data } = await supabase.auth.getSession();
      if (closed) return;
      await supabase.realtime.setAuth(data.session?.access_token);
      channel = supabase.channel("afors");
      for (const table of ["notifications", "assignment_members", "reports", "messages"]) channel.on("postgres_changes", { event: "*", schema: "public", table }, refresh);
      channel.subscribe((status) => { if (status === "SUBSCRIBED") document.documentElement.dataset.live = "on"; });
    })();
    // Phones suspend connections in the background, so catch up when the app is opened again.
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { closed = true; clearTimeout(timer.current); document.removeEventListener("visibilitychange", onVisible); if (channel) void supabase.removeChannel(channel); };
  }, [url, apiKey, router]);
  return null;
}
