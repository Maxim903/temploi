import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Temploi — Console Google Jobs",
  description: "Pilotage des requêtes Google Jobs DataForSEO et tableau de bord des offres",
  robots: { index: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>
        <header className="topbar">
          <Link href="/" className="brand">
            Temploi <span>· Google Jobs</span>
          </Link>
          <nav>
            <Link href="/">Tableau de bord</Link>
            <Link href="/campaigns">Campagnes</Link>
            <Link href="/runs">Exécutions</Link>
            <Link href="/jobs">Offres</Link>
            <Link href="/recherche">Recherche</Link>
            <Link href="/candidatures">Candidatures</Link>
            <Link href="/contenus">Contenu des offres</Link>
            <Link href="/parcours">Base de parcours</Link>
            <Link href="/inscriptions">Liste d'attente</Link>
          </nav>
          <form action="/api/logout" method="post">
            <button className="btn btn-ghost btn-sm">Déconnexion</button>
          </form>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
