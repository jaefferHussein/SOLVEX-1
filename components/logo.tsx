import { LOGO_BOX, LOGO_FILLED, LOGO_LINES } from "@/lib/logo";

/** Takes the color of the text around it. Set the width with a class. */
export function Logo({ className = "" }: { className?: string }) {
  return (
    <svg viewBox={LOGO_BOX} role="img" aria-label="EXM Global" className={`block h-auto ${className}`}>
      {LOGO_FILLED.map((d) => <path key={d} d={d} fill="currentColor" />)}
      {LOGO_LINES.map((d) => <path key={d} d={d} fill="none" stroke="currentColor" strokeWidth={0.85} />)}
    </svg>
  );
}
