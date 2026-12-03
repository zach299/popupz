import type { NextRequest } from "next/server";
import { route } from "@/lib/http/api";
import { preflight } from "@/lib/http/cors";
import { handleSubmit } from "@/lib/public/submit";

export const OPTIONS = preflight;
export const POST = route((req: NextRequest, { requestId }) => handleSubmit(req, "widget", requestId), { headers: { "access-control-allow-origin": "*" } });
