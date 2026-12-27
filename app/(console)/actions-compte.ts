"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE } from "@/lib/auth";
import { PASSWORD_MIN, changePassword, deleteUser, requestVerification, requireUser, validPassword, verifyOwnPassword } from "@/lib/users";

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
