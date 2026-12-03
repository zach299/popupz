import Link from "next/link";
import { Logo } from "@/components/app/logo";
import { Button } from "@/components/ui/button";
import { brand } from "@/lib/config/brand";

const NAV = [
  ["/features", "Features"],
  ["/use-cases", "Use cases"],
  ["/integrations", "Integrations"],
  ["/pricing", "Pricing"],
  ["/docs", "Docs"],
] as const;

export default function MarketingLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen flex-col bg-bg">
      <header className="sticky top-0 z-40 border-b border-border/70 bg-bg/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-8 px-6">
          <Link href="/" aria-label={`${brand.name} home`}><Logo className="text-lg" /></Link>
          <nav className="hidden gap-6 text-sm text-text-2 md:flex">
            {NAV.map(([href, label]) => (
              <Link key={href} href={href} className="hover:text-text">{label}</Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <Button asChild variant="ghost" size="sm"><Link href="/login">Sign in</Link></Button>
            <Button asChild size="sm"><Link href="/login">Start free</Link></Button>
          </div>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t border-border">
        <div className="mx-auto grid max-w-6xl gap-8 px-6 py-12 text-sm sm:grid-cols-4">
          <div>
            <Logo />
            <p className="mt-3 text-text-2">{brand.tagline}</p>
          </div>
          <div className="space-y-2">
            <div className="font-medium">Product</div>
            {NAV.map(([href, label]) => (
              <Link key={href} href={href} className="block text-text-2 hover:text-text">{label}</Link>
            ))}
          </div>
          <div className="space-y-2">
            <div className="font-medium">Legal</div>
            <Link href="/privacy" className="block text-text-2 hover:text-text">Privacy</Link>
            <Link href="/terms" className="block text-text-2 hover:text-text">Terms</Link>
            <Link href="/sms-terms" className="block text-text-2 hover:text-text">SMS terms</Link>
          </div>
          <div className="space-y-2">
            <div className="font-medium">Contact</div>
            <a href={`mailto:${brand.supportEmail}`} className="block text-text-2 hover:text-text">{brand.supportEmail}</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
