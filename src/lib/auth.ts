import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createSessionClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";

export const PERMISSIONS = [
  "shipments.read",
  "shipments.write",
  "shipments.archive",
  "events.write",
  "customers.read",
  "customers.write",
  "inquiries.read",
  "inquiries.write",
  "services.write",
  "content.write",
  "translations.write",
  "logs.read",
  "admins.manage",
  "settings.write",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export type AdminContext = {
  id: string;
  email: string;
  full_name: string | null;
  role_code: string;
  role_name: string;
  permissions: Permission[];
  /** True only when this session passed two-step verification. */
  two_step: boolean;
};

export type SignInStage = "signed_out" | "not_admin" | "setup" | "verify" | "ready";

/**
 * Where this visitor is in the sign-in process. getUser validates the token
 * with Supabase Auth; the database decides whether the account is an active
 * administrator and whether the session passed two-step verification.
 */
export const getSignIn = cache(async (): Promise<{ stage: SignInStage; admin: AdminContext | null }> => {
  if (!isSupabaseConfigured()) return { stage: "signed_out", admin: null };
  const supabase = await createSessionClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { stage: "signed_out", admin: null };
  const { data, error } = await supabase.rpc("my_admin_context");
  if (error) return { stage: "not_admin", admin: null };
  const admin = data as AdminContext | null;
  if (admin?.two_step === true) return { stage: "ready", admin };
  if (user.factors?.some((f) => f.status === "verified")) return { stage: "verify", admin: null };
  return admin ? { stage: "setup", admin } : { stage: "not_admin", admin: null };
});

/** The signed-in, ACTIVE administrator — only after two-step verification. */
export const getAdmin = cache(async (): Promise<AdminContext | null> => {
  const { stage, admin } = await getSignIn();
  return stage === "ready" ? admin : null;
});

export function can(admin: AdminContext | null, permission: Permission): boolean {
  return !!admin && admin.permissions.includes(permission);
}

/** For pages: redirect to login if not an active administrator. */
export async function requireAdmin(): Promise<AdminContext> {
  const { stage, admin } = await getSignIn();
  if (stage === "setup") redirect("/admin/two-step/setup");
  if (stage === "verify") redirect("/admin/two-step");
  if (stage !== "ready" || !admin) redirect("/admin/login?reason=unauthorized");
  return admin;
}

/** For pages: require a specific permission. */
export async function requirePermission(permission: Permission): Promise<AdminContext> {
  const admin = await requireAdmin();
  if (!can(admin, permission)) redirect("/admin/dashboard?denied=1");
  return admin;
}

export class AuthorizationError extends Error {}

/** For server actions: throws instead of redirecting. */
export async function assertPermission(permission: Permission): Promise<AdminContext> {
  const admin = await getAdmin();
  if (!admin) throw new AuthorizationError("You are signed out. Please sign in again.");
  if (!can(admin, permission)) throw new AuthorizationError("Your role does not allow this action.");
  return admin;
}
