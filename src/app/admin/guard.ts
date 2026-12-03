import "server-only";
import { notFound, redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth/session";
import { isPlatformAdmin } from "@/lib/admin/service";

/** Platform admin pages 404 for everyone else, so their existence isn't revealed. */
export async function requirePlatformAdmin() {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=/admin");
  if (!(await isPlatformAdmin(user.id, user.email))) notFound();
  return user;
}
