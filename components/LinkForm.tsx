"use client";
import { useActionState } from "react";
import { SubmitButton } from "./SubmitButton";

export type LinkState = { path?: string; note?: string; error?: string };

/** Formulaire dont l'action renvoie un lien à transmettre soi-même. Le lien n'est affiché qu'une fois : seule son empreinte est stockée. */
export function LinkForm({ action, label, children }: { action: (s: LinkState, f: FormData) => Promise<LinkState>; label: string; children: React.ReactNode }) {
  const [state, run] = useActionState(action, {});
  return (
    <form action={run} className="link-form">
      <div className="form-row">
        {children}
        <SubmitButton className="btn btn-sm">{label}</SubmitButton>
      </div>
      {state.error && <p className="flash flash-err" role="alert">{state.error}</p>}
      {state.path && (
        <div role="status">
          <p className="small">{state.note}</p>
          <input readOnly aria-label="Lien à transmettre" value={window.location.origin + state.path} onFocus={(e) => e.target.select()} />
        </div>
      )}
    </form>
  );
}
