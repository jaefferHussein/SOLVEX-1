/** The SOLVEX name in its own lettering, for page titles. */
export const Wordmark = ({ className = "" }: { className?: string }) => <span className={`font-brand leading-none font-bold tracking-tight ${className}`}>SOLVEX</span>;

export function Logo({ light, className = "" }: { light?: boolean; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 font-brand text-lg leading-none font-bold tracking-tight ${className}`}>
      <svg viewBox="0 0 32 32" className="size-8" aria-hidden>
        <rect width="32" height="32" rx="8" className={light ? "fill-white" : "fill-brand"} />
        <path d="M22 10.5C20.8 8.6 18.6 7.5 16 7.5c-3.4 0-6 1.6-6 4.2 0 5.6 12.2 3 12.2 8.6 0 2.6-2.7 4.2-6.2 4.2-2.9 0-5.2-1.2-6.5-3.2" fill="none" className={light ? "stroke-brand" : "stroke-white"} strokeWidth="3" strokeLinecap="round" />
      </svg>
      SOLVEX
    </span>
  );
}
