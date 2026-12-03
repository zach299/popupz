export function formatNumber(n: number | null | undefined) {
  return new Intl.NumberFormat("en-US").format(n ?? 0);
}
export function formatPercent(n: number, digits = 1) {
  return `${(n * 100).toFixed(digits)}%`;
}
export function formatMoneyMicros(micros: number | bigint | null | undefined) {
  const v = Number(micros ?? 0) / 1_000_000;
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: v > 0 && v < 1 ? 3 : 2 }).format(v);
}
export function formatDate(d: Date | string | null | undefined, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" }) {
  if (!d) return "—";
  return new Intl.DateTimeFormat("en-US", opts).format(new Date(d));
}
export function formatDateTime(d: Date | string | null | undefined) {
  return formatDate(d, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
export function relativeTime(d: Date | string | null | undefined) {
  if (!d) return "—";
  const diff = (Date.now() - new Date(d).getTime()) / 1000;
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  if (abs < 60) return "just now";
  if (abs < 3600) return rtf.format(-Math.round(diff / 60), "minute");
  if (abs < 86400) return rtf.format(-Math.round(diff / 3600), "hour");
  if (abs < 86400 * 30) return rtf.format(-Math.round(diff / 86400), "day");
  return formatDate(d);
}
