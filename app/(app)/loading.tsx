export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading" className="animate-pulse space-y-4">
      <div className="h-8 w-64 rounded bg-line" /><div className="h-28 rounded-xl bg-panel" /><div className="h-64 rounded-xl bg-panel" />
    </div>
  );
}
