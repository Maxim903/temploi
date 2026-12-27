/** Envoi d'e-mails par Resend. Les liens partent toujours de APP_URL, jamais de l'hôte de la requête (falsifiable). */
const REQUIRED = ["RESEND_API_KEY", "EMAIL_FROM", "APP_URL"] as const;

/** Variables manquantes pour envoyer des e-mails. */
export const missingEmailConfig = (): string[] => REQUIRED.filter((k) => !process.env[k]?.trim());

/** `intro` et `outro` sont des textes fixes : aucune saisie d'utilisateur n'entre dans un message. */
async function send(to: string, m: { subject: string; intro: string; button: string; path: string; outro: string }): Promise<void> {
  const missing = missingEmailConfig();
  if (missing.length) throw new Error(`Envoi d'e-mails non configuré : ${missing.join(", ")}`);
  const url = process.env.APP_URL!.trim().replace(/\/+$/, "") + m.path;
  const res = await fetch(`${process.env.RESEND_API_BASE || "https://api.resend.com"}/emails`, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`, "content-type": "application/json" },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM!.trim(),
      to: [to],
      subject: m.subject,
      text: `${m.intro}\n\n${m.button} : ${url}\n\n${m.outro}\n\nTemploi`,
      html: `<!DOCTYPE html><html lang="fr"><body style="margin:0;padding:32px 20px;font:16px/1.5 Arial,sans-serif;color:#1b2150">
<div style="max-width:480px"><p style="font-size:22px;font-weight:bold;margin:0 0 24px">Temploi</p><p>${m.intro}</p>
<p style="margin:28px 0"><a href="${url}" style="background:#2b3fc4;color:#ffffff;padding:13px 22px;border-radius:4px;text-decoration:none;font-weight:bold">${m.button}</a></p>
<p style="color:#555b80;font-size:14px">${m.outro}</p><p style="color:#555b80;font-size:14px;word-break:break-all">Si le bouton ne fonctionne pas, copiez ce lien : ${url}</p></div></body></html>`,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Resend ${res.status} : ${(await res.text()).slice(0, 300)}`);
}

export const sendVerification = (to: string, token: string) =>
  send(to, {
    subject: "Confirmez votre adresse e-mail",
    intro: "Confirmez votre adresse pour lancer des recherches et rédiger vos candidatures.",
    button: "Confirmer mon adresse",
    path: `/confirmer?token=${token}`,
    outro: "Ce lien est valable 48 heures. Si vous n'avez pas créé de compte Temploi, ignorez ce message : le compte sera supprimé.",
  });

export const sendReset = (to: string, token: string) =>
  send(to, {
    subject: "Choisissez un nouveau mot de passe",
    intro: "Vous avez demandé à changer le mot de passe de votre compte Temploi.",
    button: "Choisir un mot de passe",
    path: `/reinitialiser?token=${token}`,
    outro: "Ce lien est valable 1 heure et ne sert qu'une fois. Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.",
  });
