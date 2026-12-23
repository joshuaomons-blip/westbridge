"use client";

import { useState, useTransition } from "react";
import { finishTwoStepSetup, startTwoStepSetup } from "@/actions/admin/two-step";
import type { ActionResult } from "@/actions/admin/_util";
import { ActionForm, FormMessage, SubmitButton } from "./ActionForm";
import { CodeField } from "./CodeField";
import { CopyText } from "./CopyText";

export function TwoStepSetup() {
  const [state, setState] = useState<ActionResult>({});
  const [pending, start] = useTransition();
  const d = state.data;

  if (!d) {
    return (
      <>
        <FormMessage state={state} />
        <p className="mb-4 text-sm text-slate-600">Install the app first, then continue here.</p>
        <button
          type="button"
          disabled={pending}
          className="btn-primary w-full py-3"
          onClick={() => start(async () => setState(await startTwoStepSetup()))}
        >
          {pending ? "Preparing…" : "I have the app"}
        </button>
      </>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm font-medium text-slate-700">On this phone</p>
        <p className="mt-1 text-sm text-slate-600">In the app, choose to enter a setup key, name it Norvane Express and paste this key:</p>
        <code className="my-2 block rounded-md bg-slate-100 px-3 py-2 text-sm break-all text-navy-950">{d.secret}</code>
        <div className="flex flex-wrap gap-2">
          <CopyText value={d.secret} label="Copy key" />
          <a href={d.uri} className="btn-outline px-3 py-2">
            Open in app
          </a>
        </div>
      </div>
      <div>
        <p className="text-sm font-medium text-slate-700">Or scan from another device</p>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={d.qr} alt="QR code for your authenticator app" width={176} height={176} className="mx-auto mt-2 bg-white" />
      </div>
      <p className="text-xs text-slate-500">Keep this key private. Anyone who has it can create your codes.</p>
      <ActionForm action={finishTwoStepSetup} className="space-y-4">
        <input type="hidden" name="factor_id" value={d.factorId} />
        <CodeField />
        <SubmitButton className="btn-primary w-full py-3" pendingText="Checking…">
          Turn on
        </SubmitButton>
      </ActionForm>
    </div>
  );
}
