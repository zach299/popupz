import { describe, expect, it } from "vitest";
import { classifyTraffic, detectDevice, evaluateTargeting, matchPages, resolveConflicts } from "@/lib/widget/targeting";
import { frequencyAllows } from "@/lib/widget/frequency";
import { defaultDisplay } from "@/lib/widget/templates";

const u = (s: string) => new URL(s);
const visitor = { firstVisitAt: null, sessionPageViews: 1, returning: false };

describe("page targeting", () => {
  it("matches all pages by default", () => {
    expect(matchPages({ mode: "all", rules: [] }, u("https://a.com/x"))).toBe(true);
  });
  it("only on /pricing", () => {
    const pages = { mode: "rules" as const, rules: [{ op: "path_equals" as const, value: "/pricing" }] };
    expect(matchPages(pages, u("https://a.com/pricing"))).toBe(true);
    expect(matchPages(pages, u("https://a.com/pricing/"))).toBe(true);
    expect(matchPages(pages, u("https://a.com/pricing-faq"))).toBe(false);
  });
  it("blog pages but exclude /book-demo", () => {
    const pages = {
      mode: "rules" as const,
      rules: [
        { op: "path_starts_with" as const, value: "/blog" },
        { op: "not_contains" as const, value: "/book-demo" },
      ],
    };
    expect(matchPages(pages, u("https://a.com/blog/post"))).toBe(true);
    expect(matchPages(pages, u("https://a.com/blogger"))).toBe(false);
    expect(matchPages(pages, u("https://a.com/blog/book-demo"))).toBe(false);
  });
  it("exclusion-only rules apply everywhere else", () => {
    const pages = { mode: "rules" as const, rules: [{ op: "not_path_starts_with" as const, value: "/book-demo" }] };
    expect(matchPages(pages, u("https://a.com/"))).toBe(true);
    expect(matchPages(pages, u("https://a.com/book-demo"))).toBe(false);
  });
  it("contains /resources", () => {
    const pages = { mode: "rules" as const, rules: [{ op: "contains" as const, value: "/resources" }] };
    expect(matchPages(pages, u("https://a.com/resources/guide"))).toBe(true);
    expect(matchPages(pages, u("https://a.com/about"))).toBe(false);
  });
});

describe("traffic and devices", () => {
  it("classifies sources", () => {
    expect(classifyTraffic(u("https://a.com/?gclid=1"), "")).toBe("paid");
    expect(classifyTraffic(u("https://a.com/?utm_medium=cpc"), "https://www.google.com/")).toBe("paid");
    expect(classifyTraffic(u("https://a.com/"), "https://www.google.com/")).toBe("organic_search");
    expect(classifyTraffic(u("https://a.com/"), "https://www.linkedin.com/feed")).toBe("social");
    expect(classifyTraffic(u("https://a.com/"), "https://news.ycombinator.com/")).toBe("referral");
    expect(classifyTraffic(u("https://a.com/"), "")).toBe("direct");
    expect(classifyTraffic(u("https://a.com/x"), "https://a.com/y")).toBe("direct");
  });
  it("detects devices", () => {
    expect(detectDevice(390, true)).toBe("mobile");
    expect(detectDevice(820, true)).toBe("tablet");
    expect(detectDevice(1440, false)).toBe("desktop");
  });
  it("evaluates utm and device filters", () => {
    const d = defaultDisplay("modal");
    d.targeting.traffic.utmSource = ["linkedin"];
    d.targeting.devices = ["desktop"];
    const ctx = { url: "https://a.com/?utm_source=LinkedIn", referrer: "", viewportWidth: 1400, touch: false };
    expect(evaluateTargeting(d, ctx, visitor).eligible).toBe(true);
    expect(evaluateTargeting(d, { ...ctx, viewportWidth: 390, touch: true }, visitor).reason).toBe("device");
    expect(evaluateTargeting(d, { ...ctx, url: "https://a.com/" }, visitor).reason).toBe("traffic");
  });
  it("evaluates visitor rules", () => {
    const d = defaultDisplay("modal");
    d.targeting.visitors = { type: "returning", minPageViewsThisSession: 2, minDaysSinceFirstVisit: 0 };
    const ctx = { url: "https://a.com/", referrer: "", viewportWidth: 1400, touch: false };
    expect(evaluateTargeting(d, ctx, visitor).eligible).toBe(false);
    expect(evaluateTargeting(d, ctx, { firstVisitAt: 1, sessionPageViews: 2, returning: true }).eligible).toBe(true);
  });
});

describe("conflict resolution", () => {
  it("keeps one blocking modal, deterministic by priority", () => {
    const out = resolveConflicts([
      { id: "b", type: "modal", priority: 100, publishedAt: "2026-01-02", position: "center" },
      { id: "a", type: "modal", priority: 10, publishedAt: "2026-01-01", position: "center" },
      { id: "c", type: "slide_in", priority: 100, publishedAt: "2026-01-01", position: "bottom-right" },
      { id: "d", type: "fullscreen", priority: 5, publishedAt: "2026-01-01", position: "fullscreen" },
    ]);
    expect(out.map((x) => x.id)).toEqual(["d", "c"]);
  });
});

describe("frequency", () => {
  const now = Date.parse("2026-06-01T00:00:00Z");
  const f = defaultDisplay("modal").frequency;
  it("hides after submit", () => {
    expect(frequencyAllows(f, { submittedAt: now - 1 }, "s", now)).toEqual({ show: false, reason: "submitted" });
  });
  it("respects dismissal window", () => {
    expect(frequencyAllows(f, { lastDismissedAt: now - 86_400_000 }, "s", now).show).toBe(false);
    expect(frequencyAllows(f, { lastDismissedAt: now - 8 * 86_400_000 }, "s", now).show).toBe(true);
  });
  it("once per session / day / 7 days", () => {
    expect(frequencyAllows({ ...f, type: "once_per_session" }, { lastShownAt: now - 1000, shownSessionId: "s" }, "s", now).show).toBe(false);
    expect(frequencyAllows({ ...f, type: "once_per_session" }, { lastShownAt: now - 1000, shownSessionId: "old" }, "s", now).show).toBe(true);
    expect(frequencyAllows({ ...f, type: "once_per_day" }, { lastShownAt: now - 3_600_000 }, "s", now).show).toBe(false);
    expect(frequencyAllows({ ...f, type: "once_per_7_days" }, { lastShownAt: now - 8 * 86_400_000 }, "s", now).show).toBe(true);
    expect(frequencyAllows({ ...f, type: "custom", customDays: 3 }, { lastShownAt: now - 2 * 86_400_000 }, "s", now).show).toBe(false);
  });
});
