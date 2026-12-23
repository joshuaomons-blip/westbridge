import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { signOut } from "@/actions/admin/auth";
import { verifyTwoStep } from "@/actions/admin/two-step";
import { ActionForm, SubmitButton } from "@/components/admin/ActionForm";
import { AuthShell } from "@/components/admin/AuthShell";
import { CodeField } from "@/components/admin/CodeField";
import { getSignIn } from "@/lib/auth";
import { safeAdminPath } from "@/lib/two-step";

export const metadata: Metadata = { title: "Two-step verification" };

export default async function TwoStepPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeAdminPath((await searchParams).next);
  const { stage } = await getSignIn();
  if (stage === "ready") redirect(next);
  if (stage === "setup") redirect("/admin/two-step/setup");
  if (stage !== "verify") redirect("/admin/login");

  return (
    <AuthShell title="Enter your code" subtitle="Open your authenticator app and enter the 6-digit code for Norvane Express.">
      <ActionForm action={verifyTwoStep} className="space-y-4">
        <input type="hidden" name="next" value={next} />
        <CodeField />
        <SubmitButton className="btn-primary w-full py-3" pendingText="Checking…">
          Continue
        </SubmitButton>
      </ActionForm>
      <form action={signOut} className="mt-5 text-center">
        <button className="text-sm font-medium text-navy-700 hover:underline">Use a different account</button>
      </form>
    </AuthShell>
  );
}
