import { cn } from "@/lib/cn";

export function Section({ className, children, id }: { className?: string; children: React.ReactNode; id?: string }) {
  return (
    <section id={id} className={cn("mx-auto max-w-6xl px-6 py-20", className)}>
      {children}
    </section>
  );
}

export function Eyebrow({ children }: { children: React.ReactNode }) {
  return <div className="mb-3 text-xs font-semibold tracking-[0.14em] text-accent uppercase">{children}</div>;
}

export function H2({ children, className }: { children: React.ReactNode; className?: string }) {
  return <h2 className={cn("max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl", className)}>{children}</h2>;
}

export function Lead({ children, className }: { children: React.ReactNode; className?: string }) {
  return <p className={cn("mt-4 max-w-2xl text-lg text-text-2 text-pretty", className)}>{children}</p>;
}

export function Prose({ children }: { children: React.ReactNode }) {
  return <div className="prose-signal mx-auto max-w-3xl px-6 py-16 [&_h1]:mb-2 [&_h1]:text-3xl [&_h1]:font-semibold [&_h2]:mt-10 [&_h2]:mb-3 [&_h2]:text-xl [&_h2]:font-semibold [&_li]:ml-5 [&_li]:list-disc [&_p]:my-3 [&_p]:leading-relaxed [&_p]:text-text-2 [&_ul]:my-3 [&_ul]:space-y-1 [&_ul]:text-text-2 [&_code]:rounded [&_code]:bg-surface-2 [&_code]:px-1 [&_code]:text-[0.9em] [&_pre]:my-4 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-text [&_pre]:p-4 [&_pre]:text-xs [&_pre]:text-white [&_pre_code]:bg-transparent">{children}</div>;
}

export function LegalNotice() {
  return (
    <div className="my-6 rounded-lg border border-warning/30 bg-warning-soft p-4 text-sm">
      <strong>Placeholder — not legal advice.</strong> This template must be reviewed and completed by qualified counsel before {`it's`} relied on or published for a live service.
    </div>
  );
}
