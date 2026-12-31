"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Bell, ClipboardList, FileText, FlaskConical, LayoutDashboard, LogOut, MapPin, Menu, Settings, Users, X } from "lucide-react";
import { signOut } from "@/app/login/actions";

const ITEMS = [
  ["/", "Dashboard", LayoutDashboard], ["/assignments", "Assignments", ClipboardList], ["/reports", "Reports", FileText], ["/iros", "IROs", MapPin],
  ["/members", "Team Members", Users], ["/notifications", "Notifications", Bell], ["/settings", "Settings", Settings],
] as const;

export function Nav({ unread, name, simulator }: { unread: number; name: string; simulator: boolean }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const items = simulator ? [...ITEMS, ["/simulator", "Simulator", FlaskConical] as const] : ITEMS;
  const count = unread > 99 ? "99+" : unread;
  return (
    <>
      <div className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-surface px-4 py-2 lg:hidden">
        <button className="btn btn-small" aria-expanded={open} aria-controls="menu" onClick={() => setOpen(!open)}>{open ? <X size={18} aria-hidden /> : <Menu size={18} aria-hidden />}Menu</button>
        <span className="font-bold">AFORS</span>
        <Link href="/notifications" className="btn btn-small" aria-label={`Notifications, ${unread} unread`}><Bell size={18} aria-hidden />{unread > 0 && <span className="rounded-full bg-bad px-1.5 text-xs text-white">{count}</span>}</Link>
      </div>
      <nav id="menu" aria-label="Main" className={`${open ? "block" : "hidden"} border-b border-line bg-panel p-3 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-60 lg:shrink-0 lg:flex-col lg:border-r lg:border-b-0 lg:p-4`}>
        <p className="mb-5 hidden px-3 pt-1 text-lg font-bold lg:block">AFORS</p>
        <ul className="space-y-0.5">
          {items.map(([href, label, Icon]) => {
            const active = href === "/" ? path === "/" : path.startsWith(href) || (href === "/reports" && path.startsWith("/submissions"));
            return (
              <li key={href}>
                <Link href={href} aria-current={active ? "page" : undefined} className={`flex min-h-11 items-center gap-3 rounded-lg px-3 font-medium transition-colors ${active ? "bg-brand text-white" : "hover:bg-line/60"}`}>
                  <Icon size={19} aria-hidden /><span className="flex-1">{label}</span>
                  {href === "/notifications" && unread > 0 && <span className={`rounded-full px-2 text-xs leading-5 font-bold ${active ? "bg-white text-brand" : "bg-bad text-white"}`}>{count}</span>}
                </Link>
              </li>
            );
          })}
        </ul>
        <form action={signOut} className="mt-4 border-t border-line pt-3 lg:mt-auto">
          <p className="truncate px-3 text-sm text-muted">{name}</p>
          <button className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 font-medium hover:bg-line/60"><LogOut size={19} aria-hidden />Log out</button>
        </form>
      </nav>
    </>
  );
}
