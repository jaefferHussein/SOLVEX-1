"use client";
import { useState } from "react";
import { sendReports } from "@/app/actions";
import { ActionButton } from "./client";

export function SendForm({ ids, repeat, name }: { ids: string[]; repeat: boolean; name: string }) {
  const [again, setAgain] = useState(false);
  return (
    <>
      {repeat && <label className="mb-4 flex items-center gap-2"><input type="checkbox" className="size-4.5" checked={again} onChange={(e) => setAgain(e.target.checked)} />Send again the reports that {name} already received</label>}
      <ActionButton className="btn btn-primary" disabled={repeat && !again} action={sendReports.bind(null, ids, again)} goTo="/reports">Send {ids.length} report{ids.length === 1 ? "" : "s"} to {name}</ActionButton>
    </>
  );
}
