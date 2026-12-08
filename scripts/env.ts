// Charge .env.local puis .env (Node >= 20.12) pour l'usage en ligne de commande.
for (const f of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(f);
  } catch {
    /* fichier absent */
  }
}
