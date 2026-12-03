/** Minimal color utilities (hex/rgb parsing, WCAG contrast). Dependency-free. */

export function parseColor(input: string | undefined): [number, number, number, number] | null {
  if (!input) return null;
  const v = input.trim();
  if (v === "transparent") return [0, 0, 0, 0];
  let m = /^#([0-9a-f]{3,8})$/i.exec(v);
  if (m) {
    let h = m[1]!;
    if (h.length === 3 || h.length === 4) h = h.split("").map((c) => c + c).join("");
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
  }
  m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(v);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
  return null;
}

function channel(c: number) {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function luminance(rgb: [number, number, number, number]) {
  return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
}

/** WCAG contrast ratio, or null if either color is unparseable/transparent. */
export function contrastRatio(a: string | undefined, b: string | undefined): number | null {
  const ca = parseColor(a);
  const cb = parseColor(b);
  if (!ca || !cb || ca[3] < 0.5 || cb[3] < 0.5) return null;
  const la = luminance(ca);
  const lb = luminance(cb);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export function readableTextOn(background: string | undefined): string {
  const c = parseColor(background);
  if (!c) return "#111111";
  return luminance(c) > 0.45 ? "#111111" : "#ffffff";
}
