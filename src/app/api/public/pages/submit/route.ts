import type { NextRequest } from "next/server";
import { route } from "@/lib/http/api";
import { handleSubmit } from "@/lib/public/submit";

export const POST = route((req: NextRequest, { requestId }) => handleSubmit(req, "signup_page", requestId));
