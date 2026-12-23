import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { signOut } from "@/actions/admin/auth";
import { AuthShell } from "@/components/admin/AuthShell";
import { TwoStepSetup } from "@/components/admin/TwoStepSetup";
import { getSignIn } from "@/lib/auth";

export const metadata: Metadata = { title: "Set up two-step verification" };

export default async function TwoStepSetupPage() {
  const { stage } = await getSignIn();
  if (stage === "verify") redirect("/admin/two-step");
  if (stage !== "setup" && stage !== "ready") redirect("/admin/login");

  return (
    <AuthShell
      title={stage === "ready" ? "Add a backup device" : "Protect your account"}
      subtitle="You'll need a free authenticator app, such as Google Authenticator."
    >
      <TwoStepSetup />
      {stage === "setup" && (
        <form action={signOut} className="mt-5 text-center">
          <button className="text-sm font-medium text-navy-700 hover:underline">Sign out</button>
        </form>
      )}
    </AuthShell>
  );
}
