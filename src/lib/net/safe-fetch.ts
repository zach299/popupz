import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { request as httpsRequest } from "node:https";
import { request as httpRequest, type IncomingMessage } from "node:http";

/**
 * SSRF-safe outbound fetch for user-supplied URLs (brand discovery, outbound
 * webhooks, site verification).
 *
 * - http(s) only, default ports only (80/443), no credentials in URLs.
 * - DNS is resolved once; every resolved address must be public. The
 *   connection is pinned to the validated address (no DNS rebinding window).
 * - Redirects are followed manually (max 3) and each hop is re-validated.
 * - Response size and time are capped.
 */

export class UnsafeUrlError extends Error {}

const BLOCKED_HOSTNAMES = [/^localhost$/i, /\.localhost$/i, /\.local$/i, /\.internal$/i, /^metadata\.google\.internal$/i, /\.home\.arpa$/i];

function ipv4ToInt(ip: string) {
  return ip.split(".").reduce((acc, o) => (acc << 8) + Number(o), 0) >>> 0;
}
function inV4(ip: string, cidr: string) {
  const [base, bits] = cidr.split("/");
  const mask = Number(bits) === 0 ? 0 : (~0 << (32 - Number(bits))) >>> 0;
  return (ipv4ToInt(ip) & mask) === (ipv4ToInt(base!) & mask);
}
const PRIVATE_V4 = [
  "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24",
  "192.88.99.0/24", "192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/4", "240.0.0.0/4", "255.255.255.255/32",
];

export function isPublicAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return !PRIVATE_V4.some((c) => inV4(ip, c));
  if (v === 6) {
    const lower = ip.toLowerCase();
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPublicAddress(mapped[1]!);
    if (lower === "::" || lower === "::1") return false;
    if (/^f[cd]/.test(lower)) return false; // unique local
    if (/^fe[89ab]/.test(lower)) return false; // link local
    if (/^ff/.test(lower)) return false; // multicast
    if (lower.startsWith("2001:db8") || lower.startsWith("64:ff9b") || lower.startsWith("100::")) return false;
    return true;
  }
  return false;
}

export function validateUrlShape(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new UnsafeUrlError("That doesn't look like a valid URL.");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new UnsafeUrlError("Only http and https URLs are allowed.");
  if (u.username || u.password) throw new UnsafeUrlError("URLs with credentials are not allowed.");
  if (u.port && !["80", "443"].includes(u.port)) throw new UnsafeUrlError("Only standard ports are allowed.");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (BLOCKED_HOSTNAMES.some((r) => r.test(host))) throw new UnsafeUrlError("That host is not allowed.");
  if (isIP(host) && !isPublicAddress(host)) throw new UnsafeUrlError("Private network addresses are not allowed.");
  if (!isIP(host) && !host.includes(".")) throw new UnsafeUrlError("That host is not allowed.");
  return u;
}

export async function resolvePublic(hostname: string): Promise<{ address: string; family: 4 | 6 }> {
  const host = hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) {
    if (!isPublicAddress(host)) throw new UnsafeUrlError("Private network addresses are not allowed.");
    return { address: host, family: isIP(host) as 4 | 6 };
  }
  const addrs = await lookup(host, { all: true, verbatim: true }).catch(() => {
    throw new UnsafeUrlError("We couldn't resolve that domain.");
  });
  if (!addrs.length) throw new UnsafeUrlError("We couldn't resolve that domain.");
  for (const a of addrs) if (!isPublicAddress(a.address)) throw new UnsafeUrlError("That domain points to a private network address.");
  return { address: addrs[0]!.address, family: addrs[0]!.family as 4 | 6 };
}

export interface SafeResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
  finalUrl: string;
  truncated: boolean;
}

export interface SafeFetchOptions {
  method?: "GET" | "POST" | "HEAD";
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
}

function once(url: URL, pinned: { address: string; family: 4 | 6 }, opts: SafeFetchOptions): Promise<{ res: IncomingMessage; body: string; truncated: boolean }> {
  const maxBytes = opts.maxBytes ?? 1_000_000;
  return new Promise((resolve, reject) => {
    const req = (url.protocol === "https:" ? httpsRequest : httpRequest)(
      {
        protocol: url.protocol,
        hostname: url.hostname.replace(/^\[|\]$/g, ""),
        port: url.port || (url.protocol === "https:" ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method: opts.method ?? "GET",
        headers: { "user-agent": "SignalBot/1.0 (+site-setup)", accept: "text/html,application/json;q=0.9,*/*;q=0.5", ...(opts.headers ?? {}) },
        // Pin the connection to the validated address; SNI still uses the hostname.
        lookup: (_h: string, _o: unknown, cb: (err: Error | null, address: string, family: number) => void) => cb(null, pinned.address, pinned.family),
        timeout: opts.timeoutMs ?? 8000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        let truncated = false;
        res.on("data", (c: Buffer) => {
          if (truncated) return;
          size += c.length;
          if (size > maxBytes) {
            truncated = true;
            chunks.push(c.subarray(0, c.length - (size - maxBytes)));
            res.destroy();
            resolve({ res, body: Buffer.concat(chunks).toString("utf8"), truncated });
            return;
          }
          chunks.push(c);
        });
        res.on("end", () => resolve({ res, body: Buffer.concat(chunks).toString("utf8"), truncated }));
        res.on("error", (e) => (truncated ? undefined : reject(e)));
      },
    );
    req.on("timeout", () => req.destroy(new Error("Request timed out")));
    req.on("error", reject);
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

export async function safeFetch(rawUrl: string, opts: SafeFetchOptions = {}): Promise<SafeResponse> {
  let url = validateUrlShape(rawUrl);
  const maxRedirects = opts.maxRedirects ?? 3;
  for (let hop = 0; ; hop++) {
    const pinned = await resolvePublic(url.hostname);
    const { res, body, truncated } = await once(url, pinned, opts);
    const status = res.statusCode ?? 0;
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(res.headers)) if (typeof v === "string") headers[k] = v;
    if (status >= 300 && status < 400 && headers.location && (opts.method ?? "GET") === "GET") {
      if (hop >= maxRedirects) throw new UnsafeUrlError("Too many redirects.");
      url = validateUrlShape(new URL(headers.location, url).toString());
      continue;
    }
    return { status, headers, body, finalUrl: url.toString(), truncated };
  }
}
