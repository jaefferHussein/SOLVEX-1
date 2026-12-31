/** The EXM name in its own lettering, for page titles. */
export const Wordmark = ({ className = "" }: { className?: string }) => <span className={`font-brand leading-none font-bold tracking-tight ${className}`}>EXM</span>;

export function Logo({ light, className = "" }: { light?: boolean; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 font-brand text-lg leading-none font-bold tracking-tight ${className}`}>
      <svg viewBox="0 0 32 32" className="size-8" aria-hidden>
        <rect width="32" height="32" rx="8" className={light ? "fill-white" : "fill-brand"} />
        <path d="M21.5 8.5h-11v15h11M10.5 16h9" fill="none" className={light ? "stroke-brand" : "stroke-white"} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      EXM
    </span>
  );
}
