import Link from "next/link";
export default function NotFound() {
  return <main className="grid min-h-dvh place-items-center p-6 text-center"><div><h1>Page not found</h1><p className="mt-2 mb-5 text-muted">It may have been moved or merged.</p><Link className="btn btn-primary" href="/">Go to the dashboard</Link></div></main>;
}
