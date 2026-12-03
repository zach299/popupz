import { brand } from "@/lib/config/brand";

export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-semibold tracking-tight ${className}`}>
      <svg viewBox="0 0 24 24" className="size-6" aria-hidden>
        <rect width="24" height="24" rx="7" fill="var(--text)" />
        <path d="M7 15.5c2.6 0 4.2-1.2 4.2-3.3 0-3.5-4.2-2.4-4.2-4.1 0-.8.7-1.3 1.9-1.3 1 0 1.9.3 2.7.9" stroke="#fff" strokeWidth="1.7" fill="none" strokeLinecap="round" />
        <circle cx="16.5" cy="15" r="2.2" fill="var(--accent)" />
      </svg>
      <span>{brand.name}</span>
    </span>
  );
}
