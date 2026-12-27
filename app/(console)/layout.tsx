import type { Metadata } from "next";
import Link from "next/link";
import { SubmitButton } from "@/components/SubmitButton";
import { currentUser } from "@/lib/users";
import { resendVerificationAction } from "./actions-compte";
import "./globals.css";

export const metadata: Metadata = {
  title: "Temploi",
  description: "Recherche d'offres et candidatures",
  robots: { index: false },
};

const CLIENT_NAV = [
  ["/recherche", "Recherche"],
  ["/candidatures", "Candidatures"],
  ["/parcours", "Mon parcours"],
];
const ADMIN_NAV = [
  ["/", "Tableau de bord"],
  ["/campaigns", "Campagnes"],
  ["/runs", "Exécutions"],
  ["/jobs", "Offres"],
  ["/recherche", "Recherche"],
  ["/candidatures", "Candidatures"],
  ["/contenus", "Contenu des offres"],
  ["/parcours", "Base de parcours"],
  ["/utilisateurs", "Utilisateurs"],
];

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  const nav = !user ? [] : user.role === "admin" ? ADMIN_NAV : CLIENT_NAV;
  return (
    <html lang="fr">
      <body>
        <header className="topbar">
          <Link href={user?.role === "user" ? "/recherche" : "/"} className="brand" prefetch={false}>
            Temploi {user?.role === "admin" && <span>· Google Jobs</span>}
          </Link>
          <nav>
            {nav.map(([href, label]) => (
              <Link key={href} href={href}>
                {label}
              </Link>
            ))}
          </nav>
          {user?.role === "user" && (
            <Link href="/compte" className="btn btn-ghost btn-sm">
              {user.first_name} {user.last_name}
            </Link>
          )}
          {user && (
            <form action="/api/logout" method="post">
              <button className="btn btn-ghost btn-sm">Déconnexion</button>
            </form>
          )}
        </header>
        <main>
          {user && !user.verified && (
            <form action={resendVerificationAction} className="flash flash-warn page-head">
              <span>Confirmez votre adresse {user.email} avec le lien reçu par e-mail pour lancer des recherches et rédiger vos candidatures.</span>
              <SubmitButton className="btn btn-sm" pendingText="Envoi…">
                Renvoyer le lien
              </SubmitButton>
            </form>
          )}
          {children}
        </main>
      </body>
    </html>
  );
}
