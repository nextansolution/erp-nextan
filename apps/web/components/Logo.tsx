/** Logo NEXTAN (sem o "Solution"), extraído do site. */
export function Logo({ className = 'h-8' }: { className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/logo-nextan.webp" alt="NEXTAN" className={`w-auto ${className}`} />;
}
