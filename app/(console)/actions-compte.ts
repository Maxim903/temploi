"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { LinkState } from "@/components/LinkForm";
import { SESSION_COOKIE } from "@/lib/auth";
import {
  INVITATION_DAYS, PASSWORD_MIN, cancelInvitation, changePassword, createInvitation, createResetLink, deleteUser, parseEmail, publisher,
  requestVerification, requireAdmin, requireUser, validPassword, verifyOwnPassword,
} from "@/lib/users";

function fail(msg: string): never {
  redirect(`/compte?err=${encodeURIComponent(msg)}`);
}

export async function resendVerificationAction() {
  const user = await requireUser();
  if (user.verified || !user.email) redirect("/compte");
  let sent: boolean;
  try {
    sent = await requestVerification(user.id, user.email);
  } catch (e) {
    console.error("E-mail de confirmation :", e);
    fail("L'e-mail n'a pas pu être envoyé. Réessayez dans quelques minutes.");
  }
  if (!sent) fail("Plusieurs liens ont déjà été envoyés. Regardez vos courriers indésirables ou réessayez dans une heure.");
  redirect(`/compte?ok=${encodeURIComponent(`Lien envoyé à ${user.email}`)}`);
}

export async function changePasswordAction(form: FormData) {
  const user = await requireUser();
  if (user.role === "admin") redirect("/");
  const next = String(form.get("new_password") ?? "");
  if (!(await verifyOwnPassword(user.id, String(form.get("password") ?? "")))) fail("Mot de passe actuel incorrect");
  if (!validPassword(next)) fail(`Le nouveau mot de passe doit contenir au moins ${PASSWORD_MIN} caractères`);
  await changePassword(user.id, next);
  redirect(`/compte?ok=${encodeURIComponent("Mot de passe modifié. Vos autres appareils ont été déconnectés.")}`);
}

export async function deleteAccountAction(form: FormData) {
  const user = await requireUser();
  if (user.role === "admin") redirect("/");
  if (!(await verifyOwnPassword(user.id, String(form.get("password") ?? "")))) fail("Mot de passe incorrect : le compte n'a pas été supprimé");
  await deleteUser(user.id);
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/accueil");
}

// ------------------------------------------------------------------ administration

export async function inviteAction(_: LinkState, form: FormData): Promise<LinkState> {
  await requireAdmin();
  if (!publisher()) return { error: "Renseignez d'abord LEGAL_NAME et LEGAL_EMAIL dans les variables d'environnement." };
  const email = parseEmail(String(form.get("email") ?? ""));
  if (!email) return { error: "Cette adresse e-mail n'est pas valide." };
  const token = await createInvitation(email);
  if (!token) return { error: `Un compte existe déjà pour ${email}.` };
  revalidatePath("/utilisateurs");
  return { path: `/invitation?token=${token}`, note: `Copiez ce lien et envoyez-le à ${email}. Il sert une fois, pendant ${INVITATION_DAYS} jours, et ne sera plus affiché.` };
}

export async function cancelInvitationAction(form: FormData) {
  await requireAdmin();
  await cancelInvitation(String(form.get("email") ?? ""));
  redirect(`/utilisateurs?ok=${encodeURIComponent("Invitation annulée")}`);
}

export async function resetLinkAction(_: LinkState, form: FormData): Promise<LinkState> {
  await requireAdmin();
  const token = await createResetLink(Number(form.get("id")));
  if (!token) return { error: "Limite de 3 liens par heure atteinte pour ce compte." };
  return { path: `/reinitialiser?token=${token}`, note: "À envoyer à cette personne. Valable 1 heure, une seule fois." };
}
