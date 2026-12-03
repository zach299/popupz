import { describe, expect, it } from "vitest";
import { analyzeSms } from "@/lib/sms/segments";
import { maskPhone, normalizeEmail, normalizePhone } from "@/lib/audience/normalize";

describe("SMS segments", () => {
  it("GSM-7 single and multi-part boundaries", () => {
    expect(analyzeSms("a".repeat(160))).toMatchObject({ encoding: "GSM-7", segments: 1 });
    expect(analyzeSms("a".repeat(161))).toMatchObject({ encoding: "GSM-7", segments: 2 });
    expect(analyzeSms("a".repeat(306))).toMatchObject({ segments: 2 });
    expect(analyzeSms("a".repeat(307))).toMatchObject({ segments: 3 });
    expect(analyzeSms("")).toMatchObject({ segments: 0 });
  });
  it("extension characters count double", () => {
    expect(analyzeSms("€".repeat(80))).toMatchObject({ encoding: "GSM-7", units: 160, segments: 1 });
    expect(analyzeSms("€".repeat(81))).toMatchObject({ segments: 2 });
  });
  it("does not split escape sequences across segments", () => {
    // 152 basic chars + "€" (2 septets) cannot fit in the first 153-septet part.
    const r = analyzeSms("a".repeat(152) + "€" + "a".repeat(10));
    expect(r.segments).toBe(2);
  });
  it("UCS-2 boundaries and surrogate pairs", () => {
    expect(analyzeSms("é".repeat(10) + "ł")).toMatchObject({ encoding: "UCS-2" });
    expect(analyzeSms("ł".repeat(70))).toMatchObject({ segments: 1 });
    expect(analyzeSms("ł".repeat(71))).toMatchObject({ segments: 2 });
    expect(analyzeSms("😀".repeat(35))).toMatchObject({ units: 70, segments: 1 });
    expect(analyzeSms("😀".repeat(36))).toMatchObject({ segments: 2 });
  });
  it("flags smart quotes and suggests a GSM-safe alternative", () => {
    const r = analyzeSms("We’re live — join us");
    expect(r.encoding).toBe("UCS-2");
    expect(r.unicodeCharacters).toEqual(expect.arrayContaining(["’", "—"]));
    expect(r.segmentsIfReplaced).toBe(1);
  });
});

describe("normalization", () => {
  it("normalizes US phones to E.164", () => {
    expect(normalizePhone("(415) 555-2671")?.e164).toBe("+14155552671");
    expect(normalizePhone("+1 415 555 2671")?.e164).toBe("+14155552671");
    expect(normalizePhone("415.555.2671")?.country).toBe("US");
    expect(normalizePhone("12345")).toBeNull();
    expect(normalizePhone("call me")).toBeNull();
    expect(normalizePhone("+44 20 7946 0958")?.country).toBe("GB");
  });
  it("normalizes email", () => {
    expect(normalizeEmail("  Jane@Example.COM ")).toBe("jane@example.com");
    expect(normalizeEmail("not-an-email")).toBeNull();
  });
  it("masks phone", () => {
    expect(maskPhone("+14155552671")).toMatch(/^\+1 •+71$/);
  });
});
