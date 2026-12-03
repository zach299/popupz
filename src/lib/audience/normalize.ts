import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";

export function normalizeEmail(input: string | null | undefined): string | null {
  if (!input) return null;
  const email = input.trim().toLowerCase();
  // Pragmatic validation: one @, non-empty local part, dotted domain, no spaces.
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return null;
  return email;
}

export interface NormalizedPhone {
  e164: string;
  country: string | undefined;
}

/**
 * Normalize a phone number to E.164. Defaults to US for national-format input.
 * Returns null for invalid numbers.
 */
export function normalizePhone(
  input: string | null | undefined,
  defaultCountry: CountryCode = "US",
): NormalizedPhone | null {
  if (!input) return null;
  const trimmed = input.trim();
  if (trimmed.length < 7 || trimmed.length > 32) return null;
  if (/[a-z]/i.test(trimmed.replace(/ext\.?|x/gi, ""))) return null;
  const parsed = parsePhoneNumberFromString(trimmed, defaultCountry);
  if (!parsed || !parsed.isValid()) return null;
  return { e164: parsed.number, country: parsed.country };
}

/** Initial release supports US messaging only (see docs/compliance.md). */
export const SUPPORTED_SMS_COUNTRIES = new Set(["US"]);

export function isSupportedSmsCountry(phone: NormalizedPhone) {
  return phone.country !== undefined && SUPPORTED_SMS_COUNTRIES.has(phone.country);
}

export function maskPhone(e164: string | null | undefined) {
  if (!e164) return "";
  const cc = e164.startsWith("+1") ? "+1" : e164.slice(0, 3);
  return `${cc} ••••••${e164.slice(-2)}`;
}

export function maskEmail(email: string | null | undefined) {
  if (!email) return "";
  const [local, domain] = email.split("@");
  if (!local || !domain) return "•••";
  return `${local[0]}${"•".repeat(Math.max(1, Math.min(local.length - 1, 5)))}@${domain}`;
}
