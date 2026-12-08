# Temploi — Google Jobs via DataForSEO

Script + console de pilotage + tableau de bord pour collecter les offres d'emploi
**Google Jobs** avec l'API [DataForSEO](https://docs.dataforseo.com/v3/serp/google/jobs/overview/),
déposer les **réponses brutes dans un bucket Google Cloud Storage** et analyser les offres.
Application Next.js prête à être déployée sur **Vercel**.

```
┌────────────┐ task_post ┌────────────┐  pingback / cron / bouton  ┌─────────────┐
│  Console / │──────────▶│ DataForSEO │──────────────────────────▶ │ task_get    │
│  CLI       │           └────────────┘                            │ /advanced   │
└────────────┘                                                     └──────┬──────┘
                                                                          │
                      ┌──────────────────────────┬───────────────────────┘
                      ▼                          ▼
          gs://BUCKET/…/task_get/…json   Postgres (offres, runs, tâches)
          (réponse brute, intégrale)      → tableau de bord, export CSV
```

## Fonctionnement

1. **Campagne** = une liste de mots-clés + localisation, langue, profondeur (10–200 résultats),
   type de contrat, rayon, priorité et planification (manuel / horaire / quotidien / hebdo).
2. **Lancement** (bouton, CLI ou planification) : un `task_post` par mot-clé (par lots de 100).
   La réponse `task_post` est déposée dans `gs://$GCS_BUCKET/$GCS_PREFIX/task_post/AAAA-MM-JJ/run-<id>.json`.
3. **Collecte** : quand DataForSEO a terminé, la tâche est récupérée via `task_get/advanced` :
   - la réponse brute complète est déposée dans
     `gs://$GCS_BUCKET/$GCS_PREFIX/task_get/AAAA-MM-JJ/campaign-<id>/<task_id>.json` ;
   - les éléments `google_jobs_item` sont indexés (dédoublonnés par `job_id`) dans Postgres.

   La collecte est déclenchée par : le **pingback** DataForSEO (`APP_URL` doit être défini — quasi temps réel),
   le bouton **« Collecter »** de la console, le **cron Vercel**, ou `npm run jobs -- sync|wait`.
   Si le dépôt GCS échoue, la tâche reste « en attente » et sera retentée.

## Pages

| Page | Contenu |
|---|---|
| `/` | Tableau de bord : KPI, nouvelles offres/jour, top employeurs, sources, lieux, mots-clés, contrats, dépense |
| `/campaigns` | Console : liste des campagnes, lancement, création, vérification des connexions (DataForSEO, Postgres, GCS) |
| `/campaigns/:id` | Édition, lancement, historique des exécutions |
| `/runs` | Exécutions et tâches (statut, coût, lien vers le JSON dans le bucket), collecte manuelle |
| `/jobs` | Offres avec recherche / filtres, pagination et **export CSV** |

## Configuration

Copiez `.env.example` en `.env.local` et remplissez :

| Variable | Rôle |
|---|---|
| `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD` | Identifiants API DataForSEO |
| `DATABASE_URL` | Postgres (Neon via le Marketplace Vercel, Supabase…). Les tables sont créées automatiquement. |
| `GCS_BUCKET`, `GCS_PREFIX` | Bucket et préfixe de dépôt des réponses |
| `GCP_SERVICE_ACCOUNT_KEY` | Clé JSON d'un compte de service (brute ou **base64**). Rôle minimum : *Storage Object Creator* sur le bucket. Sans cette variable, les Application Default Credentials sont utilisées (pratique en local avec `gcloud auth application-default login`). |
| `ADMIN_PASSWORD`, `SESSION_SECRET` | Protection de la console (la console refuse de s'ouvrir sans `ADMIN_PASSWORD`) |
| `APP_URL`, `PINGBACK_SECRET` | URL publique + secret pour le pingback DataForSEO |
| `CRON_SECRET` | Secret envoyé par Vercel Cron (`Authorization: Bearer …`) |

### Préparer le bucket GCS

```bash
gcloud storage buckets create gs://mon-bucket-temploi --location=europe-west1
gcloud iam service-accounts create temploi-writer
gcloud storage buckets add-iam-policy-binding gs://mon-bucket-temploi \
  --member=serviceAccount:temploi-writer@PROJET.iam.gserviceaccount.com --role=roles/storage.objectCreator
gcloud iam service-accounts keys create key.json --iam-account=temploi-writer@PROJET.iam.gserviceaccount.com
base64 -w0 key.json   # → valeur de GCP_SERVICE_ACCOUNT_KEY
```

## En local

```bash
npm install
npm run db:migrate        # optionnel : le schéma est aussi créé au premier accès
npm run dev               # http://localhost:3000
```

### Script CLI

```bash
npm run jobs -- check                                   # teste DataForSEO, Postgres, GCS
npm run jobs -- list                                    # liste les campagnes
npm run jobs -- launch 3                                # lance la campagne #3
npm run jobs -- launch --keyword "data analyst" --keyword "développeur react" \
  --location "Paris,Ile-de-France,France" --depth 50 --type fulltime   # campagne ad hoc
npm run jobs -- wait                                    # collecte en boucle jusqu'à la fin
npm run jobs -- sync                                    # une passe de collecte
npm run jobs -- due                                     # lance les campagnes planifiées échues
```

## Déploiement Vercel

1. Importez le dépôt dans Vercel (framework Next.js détecté automatiquement).
2. Ajoutez une base Postgres (Storage → Neon) : `DATABASE_URL` est injectée.
3. Renseignez les autres variables d'environnement, dont `APP_URL=https://<votre-app>.vercel.app`.
4. Déployez, ouvrez `/campaigns`, cliquez **Vérifier les connexions**.

**Cron** : `vercel.json` déclare `/api/cron` une fois par jour (06:00 UTC), seule fréquence
autorisée sur le plan Hobby. Sur le plan Pro, passez par ex. à `"0 * * * *"` pour que les
planifications horaires soient respectées. Le cron collecte les tâches en attente puis lance les
campagnes échues ; la collecte normale se fait par le pingback.

## Notes

- Coût : chaque mot-clé = une tâche facturée par DataForSEO selon la profondeur et la priorité ;
  le coût réel renvoyé par l'API est affiché par exécution et dans le tableau de bord.
- Une tâche qui reste en file d'attente au-delà de 50 vérifications passe en erreur.
- `DATAFORSEO_API_BASE` permet de pointer vers un serveur de test.
