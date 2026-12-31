"use client";
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="panel p-8 text-center">
      <h1>This page could not be loaded</h1>
      <p className="mt-2 text-muted">Your data is safe. Check your connection and try again.</p>
      <button className="btn btn-primary mt-5" onClick={reset}>Try again</button>
    </div>
  );
}
