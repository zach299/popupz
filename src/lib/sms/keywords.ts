/**
 * Inbound keyword classification.
 *
 * Standard opt-out keywords follow CTIA guidance and Twilio's default
 * opt-out handling. Twilio (Default/Advanced Opt-Out) already replies to these
 * keywords, so the app never sends its own STOP/START/HELP confirmations when
 * the provider handles them — it only syncs suppression state.
 *
 * Free-form opt-out requests ("please stop texting me") are not handled by the
 * carrier/provider, so we suppress them automatically (conservative) and flag
 * them for review in the inbox.
 */
export const OPT_OUT_KEYWORDS = new Set(["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "REVOKE", "OPTOUT", "OPT OUT", "STOP ALL"]);
export const OPT_IN_KEYWORDS = new Set(["START", "UNSTOP", "SUBSCRIBE"]);
export const HELP_KEYWORDS = new Set(["HELP", "INFO"]);
export const CONFIRM_KEYWORDS = new Set(["Y", "YES", "YEP", "YEAH", "CONFIRM", "OK", "OKAY"]);

const FREE_FORM_OPT_OUT = [
  /\b(stop|quit|cease)\b.{0,20}\b(text|texting|messag|sms|contact)/i,
  /\b(unsubscribe|opt[\s-]?out|remove me|take me off|delete my (number|info))/i,
  /\bdon'?t (text|message|contact) me\b/i,
  /\bno more (texts|messages)\b/i,
  /\bleave me alone\b/i,
  /\bwrong number\b/i,
];

export type InboundIntent = "opt_out" | "opt_in" | "help" | "confirm" | "free_form_opt_out" | "other";

export function classifyInbound(body: string): InboundIntent {
  const normalized = body.trim().toUpperCase().replace(/[.!?\s]+$/g, "").replace(/\s+/g, " ");
  if (OPT_OUT_KEYWORDS.has(normalized)) return "opt_out";
  if (OPT_IN_KEYWORDS.has(normalized)) return "opt_in";
  if (HELP_KEYWORDS.has(normalized)) return "help";
  if (CONFIRM_KEYWORDS.has(normalized)) return "confirm";
  if (FREE_FORM_OPT_OUT.some((re) => re.test(body))) return "free_form_opt_out";
  return "other";
}
