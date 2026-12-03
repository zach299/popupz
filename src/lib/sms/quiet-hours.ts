/**
 * Quiet hours. Federal TCPA guidance and several state laws (e.g. Florida,
 * Oklahoma, Maryland, Washington) restrict marketing texts by the
 * RECIPIENT's local time, with differing windows. Rules change; this module
 * is deliberately conservative and configurable:
 *
 * - If the recipient's timezone is known, the send must fall inside the
 *   allowed window in that timezone.
 * - If unknown, the send must fall inside the window in EVERY US timezone
 *   (including Alaska and Hawaii) — producing a narrow afternoon window.
 *
 * See docs/compliance.md for the review required before production use.
 */
export const US_TIMEZONES = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Phoenix",
  "America/Los_Angeles",
  "America/Anchorage",
  "Pacific/Honolulu",
];

export interface QuietHoursConfig {
  /** Earliest allowed local time, "HH:MM" (default 08:00). */
  allowedStart: string;
  /** Latest allowed local time (exclusive), "HH:MM" (default 20:00 — stricter than 21:00 for margin). */
  allowedEnd: string;
  /** Whether quiet hours apply (cannot be disabled for marketing sends in production). */
  enabled: boolean;
}

export const DEFAULT_QUIET_HOURS: QuietHoursConfig = { allowedStart: "08:00", allowedEnd: "20:00", enabled: true };

/** Workspace settings may narrow the window but never widen it beyond 08:00–21:00. */
export function effectiveQuietHours(custom: Partial<QuietHoursConfig> | null | undefined): QuietHoursConfig {
  const valid = (v: unknown) => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
  const start = valid(custom?.allowedStart) ? custom!.allowedStart! : DEFAULT_QUIET_HOURS.allowedStart;
  const end = valid(custom?.allowedEnd) ? custom!.allowedEnd! : DEFAULT_QUIET_HOURS.allowedEnd;
  return { allowedStart: start < "08:00" ? "08:00" : start, allowedEnd: end > "21:00" ? "21:00" : end, enabled: true };
}

function minutes(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function localMinutes(date: Date, tz: string) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    fmtCache.set(tz, f);
  }
  const parts = f.formatToParts(date);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return h * 60 + m;
}

function validTz(tz: string | null | undefined) {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function candidateTimezones(recipientTz: string | null | undefined) {
  return validTz(recipientTz) ? [recipientTz!] : US_TIMEZONES;
}

export function isWithinAllowedHours(date: Date, recipientTz: string | null | undefined, cfg: QuietHoursConfig = DEFAULT_QUIET_HOURS) {
  if (!cfg.enabled) return true;
  const start = minutes(cfg.allowedStart);
  const end = minutes(cfg.allowedEnd);
  return candidateTimezones(recipientTz).every((tz) => {
    const m = localMinutes(date, tz);
    return m >= start && m < end;
  });
}

/** The earliest time >= `from` that is allowed, scanning in 5-minute steps for up to 3 days. */
export function nextAllowedTime(from: Date, recipientTz: string | null | undefined, cfg: QuietHoursConfig = DEFAULT_QUIET_HOURS): Date | null {
  if (isWithinAllowedHours(from, recipientTz, cfg)) return from;
  const step = 5 * 60_000;
  const start = Math.ceil(from.getTime() / step) * step;
  for (let t = start; t < from.getTime() + 3 * 86_400_000; t += step) {
    const d = new Date(t);
    if (isWithinAllowedHours(d, recipientTz, cfg)) return d;
  }
  return null;
}
