"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Bell, ChartColumn, ClipboardList, FileText, FlaskConical, House, LogOut, MapPin, Menu, Settings, Users, X } from "lucide-react";
import { signOut } from "@/app/login/actions";
import { Logo } from "./logo";

const DAILY = [["/", "Home", House], ["/assignments", "Assignments", ClipboardList], ["/reports", "Reports", FileText], ["/members", "Team Members", Users]] as const;
const MORE = [["/overview", "Overall report", ChartColumn], ["/iros", "IROs", MapPin], ["/notifications", "Notifications", Bell], ["/settings", "Settings", Settings]] as const;
type Item = (typeof DAILY)[number] | (typeof MORE)[number] | readonly ["/simulator", "Simulator", typeof FlaskConical];

export function Nav({ unread, name, simulator }: { unread: number; name: string; simulator: boolean }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const count = unread > 99 ? "99+" : unread;
  const isActive = (href: string) => (href === "/" ? path === "/" : path.startsWith(href) || (href === "/reports" && path.startsWith("/submissions")) || (href === "/assignments" && path.startsWith("/my-report")));
  const list = (items: readonly Item[]) => (
    <ul className="space-y-1">
      {items.map(([href, label, Icon]) => {
        const active = isActive(href);
        return (
          <li key={href}>
            <Link href={href} aria-current={active ? "page" : undefined} className={`flex min-h-11 items-center gap-3 rounded-lg px-3 font-medium transition-colors ${active ? "bg-brand text-on-brand" : "text-side-ink hover:bg-white/10 hover:text-white"}`}>
              <Icon size={19} aria-hidden /><span className="flex-1">{label}</span>
              {href === "/notifications" && unread > 0 && <span className="rounded-full bg-alert px-2 text-xs leading-5 font-bold text-white">{count}</span>}
            </Link>
          </li>
        );
      })}
    </ul>
  );
  return (
    <>
      <div className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-side px-4 py-2.5 text-white lg:hidden">
        <Link href="/" aria-label="EXM, home"><Logo className="w-24" /></Link>
        <Link href="/notifications" className="flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg hover:bg-white/10" aria-label={`Notifications, ${unread} unread`}><Bell size={21} aria-hidden />{unread > 0 && <span className="rounded-full bg-alert px-1.5 text-xs leading-5 font-bold">{count}</span>}</Link>
      </div>
      <nav id="menu" aria-label="Main" className={`${open ? "flex" : "hidden"} fixed inset-x-0 top-16 bottom-16 z-20 flex-col overflow-y-auto border-line bg-side p-4 text-white lg:sticky lg:border-r lg:inset-auto lg:top-0 lg:flex lg:h-dvh lg:w-60 lg:shrink-0`}>
        <Link href="/" aria-label="EXM, home" className="mb-8 hidden px-3 pt-2 lg:block"><Logo className="w-36" /></Link>
        {list(DAILY)}
        <div className="my-4 border-t border-white/15" />
        {list(simulator ? [...MORE, ["/simulator", "Simulator", FlaskConical]] : MORE)}
        <form action={signOut} className="mt-auto pt-6">
          <p className="truncate px-3 text-sm text-side-ink">{name}</p>
          <button className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 font-medium text-side-ink hover:bg-white/10 hover:text-white"><LogOut size={19} aria-hidden />Log out</button>
        </form>
      </nav>
      <nav aria-label="Quick" className="fixed inset-x-0 bottom-0 z-30 grid h-16 grid-cols-5 border-t border-line bg-surface lg:hidden">
        {DAILY.map(([href, label, Icon]) => {
          const active = !open && isActive(href);
          return <Link key={href} href={href} onClick={() => setOpen(false)} aria-current={active ? "page" : undefined} className={`flex flex-col items-center justify-center gap-0.5 text-xs font-semibold ${active ? "text-brand" : "text-muted"}`}><Icon size={22} aria-hidden />{label === "Assignments" ? "Visits" : label === "Team Members" ? "Team" : label}</Link>;
        })}
        <button aria-expanded={open} aria-controls="menu" onClick={() => setOpen(!open)} className={`flex flex-col items-center justify-center gap-0.5 text-xs font-semibold ${open ? "text-brand" : "text-muted"}`}>{open ? <X size={22} aria-hidden /> : <Menu size={22} aria-hidden />}{open ? "Close" : "More"}</button>
      </nav>
    </>
  );
}
