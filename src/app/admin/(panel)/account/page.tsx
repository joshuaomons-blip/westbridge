import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { PageHeader, Panel, Badge } from "@/components/admin/ui";
import { ActionForm, FieldError, SubmitButton } from "@/components/admin/ActionForm";
import { TextField } from "@/components/admin/fields";
import { updateMyName } from "@/actions/admin/site";
import { updatePassword } from "@/actions/admin/auth";
import { removeAuthenticator } from "@/actions/admin/two-step";
import { createSessionClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "My account" };

export default async function AccountPage() {
  const admin = await requireAdmin();
  const { data: user } = await (await createSessionClient()).auth.getUser();
  const devices = (user.user?.factors ?? []).filter((f) => f.status === "verified");
  return (
    <>
      <PageHeader title="My account" description={<span className="flex items-center gap-2">{admin.email} <Badge tone="navy">{admin.role_name}</Badge></span>} />
      <div className="grid max-w-4xl gap-6 md:grid-cols-2">
        <Panel title="Profile">
          <ActionForm action={updateMyName} className="space-y-4">
            <TextField name="full_name" label="Display name" defaultValue={admin.full_name} maxLength={120} />
            <SubmitButton pendingText="Saving…">Save</SubmitButton>
          </ActionForm>
        </Panel>
        <Panel title="Change password">
          <ActionForm action={updatePassword} resetOnSuccess className="space-y-4">
            <div>
              <label htmlFor="password" className="label">New password</label>
              <input id="password" name="password" type="password" autoComplete="new-password" className="input" />
              <p className="mt-1 text-xs text-slate-500">At least 12 characters, with letters and numbers.</p>
              <FieldError name="password" />
            </div>
            <div>
              <label htmlFor="confirm" className="label">Confirm new password</label>
              <input id="confirm" name="confirm" type="password" autoComplete="new-password" className="input" />
              <FieldError name="confirm" />
            </div>
            <SubmitButton pendingText="Saving…">Update password</SubmitButton>
          </ActionForm>
        </Panel>
        <Panel title="Two-step verification">
          <p className="text-sm text-slate-600">
            On. Signing in needs your password and a code from your authenticator app. Add a second device so you can still get in if you lose your phone.
          </p>
          <ul className="my-4 divide-y divide-slate-100 border-y border-slate-100">
            {devices.map((d) => (
              <li key={d.id} className="py-3 text-sm text-slate-700">
                <span>{d.friendly_name || "Authenticator"}</span>
                {devices.length > 1 && (
                  <ActionForm action={removeAuthenticator} className="mt-2">
                    <input type="hidden" name="factor_id" value={d.id} />
                    <SubmitButton className="btn-outline px-3 py-1.5" pendingText="Removing…">Remove</SubmitButton>
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
          <Link href="/admin/two-step/setup" className="btn-outline">Add backup device</Link>
        </Panel>
      </div>
    </>
  );
}
