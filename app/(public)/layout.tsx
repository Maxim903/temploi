import type { Metadata } from "next";
import { Schibsted_Grotesk } from "next/font/google";
import "./public.css";

const font = Schibsted_Grotesk({ subsets: ["latin", "latin-ext"], display: "swap" });

export const metadata: Metadata = {
  title: "Temploi : une candidature aux usages de chaque pays",
  description:
    "Trouvez des offres d'emploi à l'étranger et adaptez votre CV et votre lettre à l'annonce et aux usages du pays. Inscrivez-vous à la liste d'attente.",
};

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body className={font.className}>{children}</body>
    </html>
  );
}
