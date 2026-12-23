"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getSignIn } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { createSessionClient } from "@/lib/supabase/server";
import { parseCode, safeAdminPath } from "@/lib/two-step";
import type { ActionResult } from "./_util";

const BAD_CODE = "That code is not correct or has expired. Enter the newest code from your app.";
const TOO_MANY = "Too many attempts. Please wait 15 minutes and try again.";

/** Creates a new, not yet active authenticator and returns what the app needs to scan. */
export async function startTwoStepSetup(): Promise<ActionResult> {
  const { stage } = await getSignIn();
  if (stage !== "setup" && stage !== "ready") return { error: "Please sign in again." };
  const supabase = await createSessionClient();

  // Remove abandoned set-up attempts.
  const { data: list } = await supabase.auth.mfa.listFactors();
  for (const f of list?.all ?? []) {
    if (f.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: f.id });
  }
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    issuer: "Norvane Express",
    friendlyName: `Authenticator added ${new Date().toISOString().slice(0, 19).replace("T", " ")} UTC`,
  });
  if (error || !data) {
    console.error("two-step enroll failed", error?.code);
    return { error: "Set-up could not be started. Please try again." };
  }
  return { ok: true, data: { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret, uri: data.totp.uri } };
}

/** Confirms the first code, which activates the authenticator. */
export async function finishTwoStepSetup(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  const { stage, admin } = await getSignIn();
  if ((stage !== "setup" && stage !== "ready") || !admin) return { error: "Please sign in again." };
  const code = parseCode(fd.get("code"));
  const factorId = z.string().uuid().safeParse(fd.get("factor_id"));
  if (!code || !factorId.success) return { error: "Enter the 6-digit code from your app." };
  if (!(await checkRateLimit("twoStep", admin.id))) return { error: TOO_MANY };

  const supabase = await createSessionClient();
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factorId.data, code });
  if (error) return { error: BAD_CODE };
  await supabase.rpc("write_audit_event", { p_action: "auth.two_step_added", p_summary: "Added an authenticator device" });
  redirect(stage === "setup" ? "/admin/dashboard" : "/admin/account");
}

/** Second step of signing in. */
export async function verifyTwoStep(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  const code = parseCode(fd.get("code"));
  if (!code) return { error: "Enter the 6-digit code from your app." };
  const supabase = await createSessionClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/admin/login");
  if (!(await checkRateLimit("twoStep", user.id))) return { error: TOO_MANY };

  // Any of the account's devices may be used.
  let passed = false;
  for (const f of (user.factors ?? []).filter((x) => x.status === "verified" && x.factor_type === "totp")) {
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: f.id, code });
    if (!error) {
      passed = true;
      break;
    }
  }
  if (!passed) return { error: BAD_CODE };

  const { data: ctx } = await supabase.rpc("my_admin_context");
  if (!ctx) {
    await supabase.auth.signOut();
    redirect("/admin/login?reason=unauthorized");
  }
  await supabase.rpc("write_audit_event", { p_action: "auth.sign_in", p_summary: "Signed in with two-step verification" });
  redirect(safeAdminPath(fd.get("next")));
}

/** Removes one device; the last one can never be removed here. */
export async function removeAuthenticator(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  if ((await getSignIn()).stage !== "ready") return { error: "Please sign in again." };
  const supabase = await createSessionClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const devices = (user?.factors ?? []).filter((f) => f.status === "verified");
  const target = devices.find((f) => f.id === fd.get("factor_id"));
  if (!target) return { error: "Device not found." };
  if (devices.length < 2) return { error: "Add another device before removing this one." };
  const { error } = await supabase.auth.mfa.unenroll({ factorId: target.id });
  if (error) return { error: "The device could not be removed. Please try again." };
  await supabase.rpc("write_audit_event", { p_action: "auth.two_step_removed", p_summary: "Removed an authenticator device" });
  revalidatePath("/admin/account");
  return { ok: true, message: "Device removed." };
}
