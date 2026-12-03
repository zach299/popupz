/** CORS for public SDK endpoints. Credentials are never allowed. */
export function corsHeaders(origin: string | null, methods = "GET, POST, OPTIONS"): Record<string, string> {
  return {
    "access-control-allow-origin": origin && /^https?:\/\//.test(origin) ? origin : "*",
    "access-control-allow-methods": methods,
    "access-control-allow-headers": "content-type",
    "access-control-max-age": "86400",
    vary: "origin",
  };
}

export function preflight(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req.headers.get("origin")) });
}
