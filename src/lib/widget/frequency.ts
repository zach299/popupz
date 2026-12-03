import type { Frequency } from "./schema";

/** Per-widget visitor history stored by the SDK (when storage is permitted). */
export interface WidgetHistory {
  lastShownAt?: number;
  lastDismissedAt?: number;
  submittedAt?: number;
  /** Session id in which the widget was last shown. */
  shownSessionId?: string;
}

const DAY = 86_400_000;

export type FrequencyDecision = { show: true } | { show: false; reason: "submitted" | "dismissed" | "frequency" };

export function frequencyAllows(freq: Frequency, history: WidgetHistory, sessionId: string, now = Date.now()): FrequencyDecision {
  if (freq.hideAfterSubmit && history.submittedAt) return { show: false, reason: "submitted" };
  if (history.lastDismissedAt && freq.hideAfterDismissDays > 0 && now - history.lastDismissedAt < freq.hideAfterDismissDays * DAY) {
    return { show: false, reason: "dismissed" };
  }
  const last = history.lastShownAt;
  if (!last) return { show: true };
  switch (freq.type) {
    case "every_page_view":
      return { show: true };
    case "once_per_session":
      return history.shownSessionId === sessionId ? { show: false, reason: "frequency" } : { show: true };
    case "once_per_day":
      return now - last < DAY ? { show: false, reason: "frequency" } : { show: true };
    case "once_per_7_days":
      return now - last < 7 * DAY ? { show: false, reason: "frequency" } : { show: true };
    case "once_per_30_days":
      return now - last < 30 * DAY ? { show: false, reason: "frequency" } : { show: true };
    case "custom":
      return now - last < freq.customDays * DAY ? { show: false, reason: "frequency" } : { show: true };
  }
}
