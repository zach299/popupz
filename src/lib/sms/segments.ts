/**
 * SMS encoding and segment estimation.
 *
 * GSM-7 (3GPP TS 23.038): 160 chars single / 153 per segment when
 * concatenated. Extension-table characters count as two septets and cannot be
 * split across segments. Anything outside GSM-7 forces UCS-2: 70 single /
 * 67 per segment, counted in UTF-16 code units (surrogate pairs are not split).
 */

const GSM7_BASIC =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞ\u001bÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM7_EXTENDED = "^{}\\[~]|€\f";

const basic = new Set(Array.from(GSM7_BASIC));
const extended = new Set(Array.from(GSM7_EXTENDED));

/** Common "smart" characters that silently force UCS-2, with GSM-safe replacements. */
export const UNICODE_REPLACEMENTS: Record<string, string> = {
  "‘": "'",
  "’": "'",
  "“": '"',
  "”": '"',
  "–": "-",
  "—": "-",
  "…": "...",
  " ": " ",
  "•": "-",
};

export type SmsEncoding = "GSM-7" | "UCS-2";

export interface SegmentInfo {
  encoding: SmsEncoding;
  /** Characters as the recipient sees them. */
  characters: number;
  /** Septets (GSM-7) or UTF-16 code units (UCS-2) used. */
  units: number;
  segments: number;
  perSegment: number;
  remainingInSegment: number;
  /** Characters that force UCS-2 encoding. */
  unicodeCharacters: string[];
  /** Number of segments if smart characters were replaced. */
  segmentsIfReplaced: number | null;
}

export function isGsm7(text: string) {
  for (const ch of text) if (!basic.has(ch) && !extended.has(ch)) return false;
  return true;
}

function gsmSegments(text: string) {
  const chars = Array.from(text);
  let units = 0;
  for (const ch of chars) units += extended.has(ch) ? 2 : 1;
  if (units <= 160) return { units, segments: units === 0 ? 0 : 1, perSegment: 160 };
  // Pack per segment without splitting escape sequences.
  let segments = 1;
  let used = 0;
  for (const ch of chars) {
    const size = extended.has(ch) ? 2 : 1;
    if (used + size > 153) {
      segments++;
      used = 0;
    }
    used += size;
  }
  return { units, segments, perSegment: 153, lastUsed: used };
}

function ucs2Segments(text: string) {
  const units = text.length; // UTF-16 code units
  if (units <= 70) return { units, segments: units === 0 ? 0 : 1, perSegment: 70 };
  let segments = 1;
  let used = 0;
  for (const ch of Array.from(text)) {
    const size = ch.length; // 2 for astral characters (surrogate pair)
    if (used + size > 67) {
      segments++;
      used = 0;
    }
    used += size;
  }
  return { units, segments, perSegment: 67, lastUsed: used };
}

export function replaceSmartCharacters(text: string) {
  return Array.from(text)
    .map((ch) => UNICODE_REPLACEMENTS[ch] ?? ch)
    .join("");
}

export function analyzeSms(text: string): SegmentInfo {
  const unicodeCharacters = Array.from(new Set(Array.from(text).filter((ch) => !basic.has(ch) && !extended.has(ch))));
  const characters = Array.from(text).length;
  if (unicodeCharacters.length === 0) {
    const g = gsmSegments(text);
    const remaining = g.segments <= 1 ? 160 - g.units : 153 - (g as { lastUsed: number }).lastUsed;
    return {
      encoding: "GSM-7",
      characters,
      units: g.units,
      segments: g.segments,
      perSegment: g.perSegment,
      remainingInSegment: Math.max(0, remaining),
      unicodeCharacters: [],
      segmentsIfReplaced: null,
    };
  }
  const u = ucs2Segments(text);
  const remaining = u.segments <= 1 ? 70 - u.units : 67 - (u as { lastUsed: number }).lastUsed;
  const replaced = replaceSmartCharacters(text);
  const segmentsIfReplaced = isGsm7(replaced) ? gsmSegments(replaced).segments : null;
  return {
    encoding: "UCS-2",
    characters,
    units: u.units,
    segments: u.segments,
    perSegment: u.perSegment,
    remainingInSegment: Math.max(0, remaining),
    unicodeCharacters,
    segmentsIfReplaced,
  };
}
