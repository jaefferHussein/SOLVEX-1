"use client";
import { X } from "lucide-react";
import { hideReminder } from "@/app/actions";
import { useAction } from "./client";

export function HideReminder({ id, phase }: { id: string; phase: "pending" | "done" }) {
  const { pending, run } = useAction();
  return <button type="button" aria-label="Hide this reminder" title="Hide this reminder" disabled={pending} onClick={() => run(() => hideReminder(id, phase))} className="absolute top-2 right-2 grid size-11 place-items-center rounded-lg text-muted hover:bg-white/10 hover:text-ink"><X size={20} aria-hidden /></button>;
}
