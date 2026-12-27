# Temploi — Google Jobs via DataForSEO

Script + console de pilotage + tableau de bord pour collecter les offres d'emploi
**Google Jobs** avec l'API [DataForSEO](https://docs.dataforseo.com/v3/serp/google/jobs/overview/),
déposer les **réponses brutes dans un bucket Google Cloud Storage**, les exposer dans **BigQuery**
et les analyser dans un tableau de bord intégré.
Application Next.js prête à être déployée sur **Vercel**.

```
 Console / CLI ──task_post──▶ DataForSEO ──pingback / cron / bouton──▶ task_get/advanced
                                                                            │
          ┌─────────────────────────────────────────────────────────────────┤
          ▼                                                                 ▼
 gs://BUCKET/…/task_get/…/<task>.json   (réponse brute)        gs://BUCKET/…/items/…/<task>.ndjson
                                                                (1 ligne = 1 offre vue)
                                                                            │ insertion
                                                                            ▼
                                              BigQuery (US) temploi_google_jobs.sightings ─▶ vues v_sightings, v_offers
                                                                            │
                                                                            ▼
                                                     Tableau de bord, page Offres, export CSV

 Postgres : campagnes, exécutions, tâches ; base de parcours, contenu des offres, CV + lettres générés
```

## Fonctionnement

1. **Campagne** = une liste de mots-clés + **pays** (+ ville/région optionnelle), langue (par défaut celle du pays), profondeur (10–200 résultats),
   type de contrat, rayon, priorité et planification (manuel / horaire / quotidien / hebdo).
2. **Lancement** (bouton, CLI ou planification) : un `task_post` par mot-clé (par lots de 100).
   La réponse `task_post` est déposée dans `gs://$GCS_BUCKET/$GCS_PREFIX/task_post/AAAA-MM-JJ/run-<id>.json`.
3. **Collecte** : quand DataForSEO a terminé, la tâche est récupérée via `task_get/advanced` :
   - la réponse brute complète est déposée dans
     `gs://$GCS_BUCKET/$GCS_PREFIX/task_get/AAAA-MM-JJ/campaign-<id>/<task_id>.json` ;
   - les éléments `google_jobs_item` sont aplatis (1 ligne par offre, salaire normalisé en annuel)
     dans `…/items/AAAA-MM-JJ/campaign-<id>/<task_id>.ndjson` ;
   - ces lignes sont insérées dans BigQuery (`<projet>.temploi_google_jobs.sightings`).

   La collecte est déclenchée par : le **pingback** DataForSEO (`APP_URL` doit être défini — quasi temps réel),
   le bouton **« Collecter »** de la console, le **cron Vercel**, ou `npm run jobs -- sync|wait`.
   Si le dépôt GCS ou l'insertion BigQuery échoue, la tâche reste « en attente » (avec le message
   d'erreur) et sera retentée.

## BigQuery

Créés automatiquement (région `BQ_LOCATION`, `US` par défaut) au premier usage ou via `npm run jobs -- bq-setup` :

| Objet | Contenu |
|---|---|
| `sightings` | Table partitionnée par jour (`collected_at`), clusterisée par `campaign_id, job_id`. Une ligne par offre et par collecte : pays, titre, employeur, lieu, source, contrat, salaire brut + `salary_annual_min/max` estimés, rang, mot-clé, campagne, `raw_uri` vers le JSON brut. |
| `v_sightings` | Vue dédoublonnée par `(task_id, job_id)` — à utiliser pour toute requête. |
| `v_offers` | Une ligne par offre : dernier état connu, `first_seen_at`, `last_seen_at`, `days_seen`, `best_rank`, mots-clés, campagnes. |

Le tableau de bord interroge ces vues (cache de 5 min, bouton « Rafraîchir », invalidé après chaque collecte).
Coût : quelques Mo par affichage, largement dans le palier gratuit (1 To de requêtes / mois).
L'insertion se fait en *streaming* (pas de quota de jobs de chargement) : la facturation doit être activée
sur le projet (le « bac à sable » BigQuery ne l'autorise pas) ; le coût est négligeable (~0,05 $/Go).

Pour recharger l'historique déjà présent dans le bucket :

```bash
npm run jobs -- backfill-bq            # 1 job de chargement de tous les NDJSON (gratuit)
npm run jobs -- backfill-bq --rebuild  # régénère les NDJSON depuis les réponses brutes puis insère
```

## Pays

Chaque campagne cible un pays (liste dans `lib/countries.ts`). Sans ville, la recherche couvre tout le pays
(`location_code` DataForSEO du pays = 2000 + code ISO numérique, ex. France 2250, États-Unis 2840).
Le pays est enregistré sur chaque offre (`country_code` dans BigQuery) : le tableau de bord, la page Offres
et l'export CSV se filtrent par pays, et sans filtre un classement « Pays » compare les volumes.
Les salaires (médiane, histogramme) sont affichés dans la devise la plus fréquente de la sélection
(ex. USD pour les États-Unis), pour ne jamais mélanger les devises.
Pour comparer un même métier entre pays, créez une campagne par pays avec les mêmes mots-clés
(dans la langue locale).

## Pages

| Page | Contenu |
|---|---|
| `/accueil` (ou `/` sans session) | Page publique et création de compte ; `/connexion` pour les clients, `/login` pour l'administrateur ; informations légales à `/confidentialite` |
| `/compte` | Compte client : mot de passe, suppression du compte et de ses données |
| `/utilisateurs` | Administration : comptes, pays, métiers et budgets déclarés, suppression |
| `/` (connecté) | Tableau de bord (BigQuery) : nouvelles offres vs période précédente, offres actives, employeurs, salaire médian ; courbes offres vues / nouvelles par jour ; top employeurs, sources, lieux, mots-clés, contrats ; durée de visibilité ; distribution des salaires. Filtres campagne / 7 j / 30 j / 90 j / 12 mois. Plus le suivi opérationnel (tâches, dépense, exécutions). |
| `/campaigns` | Console : liste des campagnes, lancement, création, vérification des connexions (DataForSEO, Postgres, GCS) |
| `/campaigns/:id` | Édition, lancement, historique des exécutions |
| `/runs` | Exécutions et tâches (statut, coût, lien vers le JSON dans le bucket), collecte manuelle |
| `/jobs` | Offres (BigQuery `v_offers`) avec recherche / filtres, pagination et **export CSV** |
| `/candidatures` | Offres + à côté de chacune un **CV** et une **lettre de motivation** adaptés (PDF imprimable et Word), générés par l'agent. Filtres pays, domaine, campagne, état. |
| `/candidatures/:id` | Analyse (adéquation, mots-clés ATS avec probabilité, pitch, entretien), options (langue, design, longueur, instructions), aperçu, couverture ATS, écarts avec l'offre |
| `/contenus` | **Contenu des offres** : annonce complète récupérée par l'agent + données structurées (missions, profil, compétences, mots-clés ATS, domaine, séniorité, langue) |
| `/parcours` | **Base de parcours** : identité et tout le parcours (expériences, formation, compétences, langues, réalisations, préférences…), import d'un CV PDF par l'agent |

## Comptes

- **Administrateur** : `/login` avec `ADMIN_PASSWORD`. Il voit la console et toutes les offres. Les données d'avant les comptes lui sont rattachées.
- **Clients** : compte créé sur la page publique (nom, e-mail, mot de passe). Chacun n'accède qu'à son parcours, ses recherches, les offres
  trouvées par ses recherches et ses candidatures. Le contenu des annonces, public, est mis en commun pour ne pas payer deux fois sa récupération.
- **Invitations** : depuis `/utilisateurs`, l'administrateur crée un lien (7 jours, usage unique) et le transmet lui-même, de même pour un mot de passe oublié. Exige seulement `LEGAL_NAME` et `LEGAL_EMAIL` ; ni domaine ni Resend.
- **E-mails** : adresse à confirmer sous 7 jours (sans quoi aucune action facturée, puis suppression du compte) ; lien de réinitialisation valable 1 heure.
- **Plafonds** par client et par 24 h : voir `lib/quota.ts`. Les collectes d'un client sont manuelles, 10 requêtes et 50 offres par requête au plus.
- Toute nouvelle page, action serveur ou route d'API doit appeler `requireUser` / `requireAdmin` / `currentUser` (`lib/users.ts`) :
  le middleware ne vérifie pas la session.

## Agent CV + lettre de motivation (Gemini)

1. **Base de parcours** (`/parcours`) : saisissez tout votre parcours, en détail et chiffré, ou importez un CV PDF / un
   profil LinkedIn (l'agent le range dans les rubriques). C'est la seule source de l'agent : il sélectionne, reformule et
   traduit, **mais n'invente jamais** (les exigences non couvertes sont listées dans « Écarts avec l'offre »).
2. **Contenu des offres** : pour chaque offre, l'agent télécharge la page source (données structurées `JobPosting` quand
   elles existent), et si elle est protégée ou incomplète, retrouve l'annonce sur le web (outils
   de l'IA : recherche Google et lecture d'URL de Gemini). Il la structure (missions, profil, compétences, mots-clés ATS, **domaine**, séniorité, langue) → table
   Postgres `offer_contents`. Déclenchement : bouton « Récupérer » (par offre ou par page) dans `/candidatures`, ou
   automatiquement à la génération.
3. **Analyse de l'offre** (bouton « Analyser l'offre », ou automatique avant la génération) → table `offer_analyses` :
   - **matrice d'adéquation** : chaque exigence classée (technique, expérience, savoir-être, contexte, éliminatoire), avec son
     importance et son statut face au parcours (couverte / partielle / non couverte + preuve) → **score d'adéquation** pondéré ;
   - **hypothèse** sur ce que cherche le recruteur et **3 à 5 arguments** les plus forts, autour desquels tout est rédigé ;
   - **mots-clés ATS** dans la forme exacte de l'annonce, avec une **probabilité** = 55 % estimation de l'IA + 45 % preuves
     comptées dans le texte (occurrences, présence dans l'intitulé et dans les exigences) ; ≥ 80 % = « très probable » ;
     un terme absent du texte est pénalisé (les ATS cherchent des correspondances littérales) ;
   - **pitch de 30 secondes** et **préparation d'entretien** (questions probables + histoire STAR à raconter).
   La rédaction impose chaque mot-clé très probable justifié par le parcours, littéralement, sans bourrage ; la page affiche
   ensuite la **couverture ATS** du CV et de la lettre (mot-clé présent ✓ / absent ✗).
4. **Génération** : un appel à l'IA rédige le CV et la lettre à partir de l'annonce et du parcours, selon les règles de
   `lib/conventions.ts` :
   - **pays** → langue par défaut, format (A4 / Letter), rubriques, données personnelles autorisées (pas de photo ni d'âge aux
     États-Unis, Lebenslauf tabulaire signé en Allemagne, clause RGPD en Italie / Pologne…), formules de la lettre ;
   - **domaine** → mise en valeur (stack technique, résultats chiffrés, publications…) et design ;
   - **design** : classique, moderne (colonne latérale), compact ATS, tabulaire.
   Langue, design, longueur et instructions sont modifiables par offre. Résultat stocké dans `applications` (JSON) et rendu
   à la demande en **PDF** (page imprimable) et **Word** (`/api/documents/:id?doc=cv|letter&format=html|docx`).

IA : **Gemini** par défaut (`GEMINI_MODEL`, défaut `gemini-3.8-flash`), via une clé `GEMINI_API_KEY` ou, sans clé,
via le compte de service GCP déjà configuré (rôle « Vertex AI User », API Vertex AI activée).
Claude reste disponible avec `LLM_PROVIDER=claude` + `ANTHROPIC_API_KEY`. Le code des agents passe par `lib/llm.ts`.
Les générations durent 1 à 3 minutes : les pages concernées déclarent `maxDuration = 300` (plafond Vercel avec Fluid compute).

## Configuration

Copiez `.env.example` en `.env.local` et remplissez :

| Variable | Rôle |
|---|---|
| `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD` | Identifiants API DataForSEO |
| `DATABASE_URL` | Postgres (Neon via le Marketplace Vercel, Supabase…). Les tables sont créées automatiquement. |
| `GCS_BUCKET`, `GCS_PREFIX` | Bucket et préfixe de dépôt des réponses |
| `GCP_SERVICE_ACCOUNT_KEY` | Clé JSON d'un compte de service (brute ou **base64**). Sans cette variable, les Application Default Credentials sont utilisées (pratique en local avec `gcloud auth application-default login`). |
| `BQ_PROJECT_ID`, `BQ_DATASET`, `BQ_LOCATION` | Projet (défaut : celui de la clé), dataset (`temploi_google_jobs`), région (`US`) |
| `LLM_PROVIDER` | IA des agents : `gemini` (défaut) ou `claude` |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Clé Google AI Studio (sinon compte de service GCP via `GEMINI_PROJECT` / `GEMINI_LOCATION`) ; modèle (défaut `gemini-3.8-flash`) |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | Seulement avec `LLM_PROVIDER=claude` |
| `ADMIN_PASSWORD` | Connexion administrateur (désactivée sans cette variable) ; la changer ferme les sessions administrateur |
| `LEGAL_NAME`, `LEGAL_EMAIL`, `LEGAL_ADDRESS` | Éditeur du site, **affichés publiquement**. Sans nom ni e-mail, la création de compte et les invitations restent fermées. |
| `RESEND_API_KEY`, `EMAIL_FROM` | E-mails de confirmation et de mot de passe oublié ([Resend](https://resend.com), domaine expéditeur vérifié). Avec `APP_URL`, obligatoires pour ouvrir les inscriptions. |
| `QUOTA_GLOBAL_USERS` | Plafond de dépense : par 24 h, tous les clients réunis consomment au plus l'équivalent de N clients à leur plafond (défaut 10) |
| `APP_URL`, `PINGBACK_SECRET` | URL publique + secret pour le pingback DataForSEO |
| `CRON_SECRET` | Secret envoyé par Vercel Cron (`Authorization: Bearer …`) |

### Préparer Google Cloud (bucket + BigQuery)

```bash
PROJET=test-barometre-juridique
SA=temploi@$PROJET.iam.gserviceaccount.com
gcloud services enable bigquery.googleapis.com storage.googleapis.com --project=$PROJET
# (bucket déjà créé : gs://temploijob)
gcloud iam service-accounts create temploi --project=$PROJET
gcloud storage buckets add-iam-policy-binding gs://temploijob --member=serviceAccount:$SA --role=roles/storage.objectCreator
gcloud storage buckets add-iam-policy-binding gs://temploijob --member=serviceAccount:$SA --role=roles/storage.objectViewer
gcloud projects add-iam-policy-binding $PROJET --member=serviceAccount:$SA --role=roles/bigquery.dataEditor
gcloud projects add-iam-policy-binding $PROJET --member=serviceAccount:$SA --role=roles/bigquery.jobUser
# Gemini sans clé API (facultatif) : API Vertex AI + rôle « Vertex AI User »
gcloud services enable aiplatform.googleapis.com --project=$PROJET
gcloud projects add-iam-policy-binding $PROJET --member=serviceAccount:$SA --role=roles/aiplatform.user
gcloud iam service-accounts keys create key.json --iam-account=$SA
base64 -w0 key.json   # → valeur de GCP_SERVICE_ACCOUNT_KEY
```

Le bucket en `US` évite les transferts inter-régions lors des chargements vers le dataset `US`.

## En local

```bash
npm install
npm run db:migrate        # optionnel : le schéma est aussi créé au premier accès
npm run dev               # http://localhost:3000
```

### Script CLI

```bash
npm run jobs -- check                                   # teste DataForSEO, Postgres, GCS, BigQuery
npm run jobs -- bq-setup                                # crée le dataset, la table et les vues BigQuery
npm run jobs -- list                                    # liste les campagnes
npm run jobs -- launch 3                                # lance la campagne #3
npm run jobs -- launch --keyword "data analyst" --keyword "développeur react" \
  --country FR --location "Paris,Ile-de-France,France" --depth 50 --type fulltime   # campagne ad hoc
npm run jobs -- launch --keyword "data analyst" --country US          # tout le pays, langue auto
npm run jobs -- wait                                    # collecte en boucle jusqu'à la fin
npm run jobs -- sync                                    # une passe de collecte
npm run jobs -- due                                     # lance les campagnes planifiées échues
```

## Déploiement Vercel

1. Importez le dépôt dans Vercel (framework Next.js détecté automatiquement).
2. Ajoutez une base Postgres (Storage → Neon) : `DATABASE_URL` est injectée.
3. Renseignez les autres variables d'environnement, dont `APP_URL=https://<votre-app>.vercel.app`.
4. Déployez, ouvrez `/campaigns`, cliquez **Vérifier les connexions** (crée aussi les objets BigQuery).

**Cron** : `vercel.json` déclare `/api/cron` une fois par jour (06:00 UTC), seule fréquence
autorisée sur le plan Hobby. Sur le plan Pro, passez par ex. à `"0 * * * *"` pour que les
planifications horaires soient respectées. Le cron collecte les tâches en attente puis lance les
campagnes échues ; la collecte normale se fait par le pingback.

## Notes

- Coût : chaque mot-clé = une tâche facturée par DataForSEO selon la profondeur et la priorité ;
  le coût réel renvoyé par l'API est affiché par exécution et dans le tableau de bord.
- Une tâche qui reste en file d'attente au-delà de 50 vérifications passe en erreur.
- `DATAFORSEO_API_BASE` permet de pointer vers un serveur de test.
