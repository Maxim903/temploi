/**
 * Script CLI : requêtes Google Jobs via DataForSEO, dépôt des réponses dans GCS, indexation Postgres.
 *
 *   npm run jobs -- list                              liste les campagnes
 *   npm run jobs -- launch <campaignId>               lance une campagne
 *   npm run jobs -- launch --keyword "data analyst" [--keyword ...] [--country FR]
 *                          [--location "Paris,Ile-de-France,France"] [--language fr] [--depth 50] [--type fulltime] [--radius 30]
 *                                                    crée une campagne ad hoc puis la lance
 *   npm run jobs -- sync                              collecte les tâches en attente (une passe)
 *   npm run jobs -- wait [--timeout 900]              collecte en boucle jusqu'à ce qu'il n'y ait plus de tâches
 *   npm run jobs -- due                               lance les campagnes planifiées échues
 *   npm run jobs -- check                             vérifie DataForSEO, Postgres, le bucket GCS et BigQuery
 *   npm run jobs -- bq-setup                          crée / met à jour le dataset, la table et les vues BigQuery
 *   npm run jobs -- backfill-bq [--rebuild]           recharge dans BigQuery les NDJSON du bucket
 *                                                    (--rebuild : régénère depuis les réponses brutes)
 */
import "./env";
import { parseArgs } from "node:util";
import { getSql, ensureSchema } from "../lib/db";
import { getCountry, inferCountry } from "../lib/countries";
import { getUserData } from "../lib/dataforseo";
import { checkBucket } from "../lib/storage";
import { checkBigQuery, ensureBigQuery, ref } from "../lib/bigquery";
import { ADMIN_ID } from "../lib/db";
import { backfillBigQuery, createCampaign, launchCampaign, launchDueCampaigns, listCampaigns, syncPendingTasks } from "../lib/jobs";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    keyword: { type: "string", multiple: true },
    location: { type: "string" },
    "location-code": { type: "string" },
    language: { type: "string" },
    country: { type: "string" },
    depth: { type: "string", default: "10" },
    type: { type: "string", multiple: true },
    radius: { type: "string" },
    name: { type: "string" },
    timeout: { type: "string", default: "900" },
    rebuild: { type: "boolean", default: false },
  },
});

const [cmd = "help", arg] = positionals;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  switch (cmd) {
    case "list": {
      const cs = await listCampaigns();
      console.table(
        cs.map((c) => ({
          id: c.id,
          nom: c.name,
          mots_cles: c.keywords.length,
          pays: c.country_code,
          lieu: c.location_name ?? c.location_code ?? "(pays)",
          planif: c.schedule,
          actif: c.active,
          dernier: c.last_run_at?.toISOString() ?? "-",
        })),
      );
      break;
    }
    case "launch": {
      let id = arg ? Number(arg) : NaN;
      if (Number.isNaN(id)) {
        const keywords = values.keyword ?? [];
        if (!keywords.length) throw new Error("Indiquez un id de campagne ou au moins un --keyword");
        const locationCode = values["location-code"] ? Number(values["location-code"]) : null;
        const country = (values.country ?? inferCountry(values.location, locationCode) ?? "FR").toUpperCase();
        id = await createCampaign(ADMIN_ID, {
          name: values.name ?? `CLI : ${keywords.join(", ").slice(0, 60)}`,
          keywords,
          country_code: country,
          location_name: values.location ?? null,
          location_code: locationCode,
          language_code: values.language ?? getCountry(country)?.lang ?? "fr",
          depth: Number(values.depth ?? 10),
          employment_type: values.type ?? [],
          location_radius: values.radius ? Number(values.radius) : null,
          priority: 1,
          schedule: "manual",
          active: true,
        });
        console.log(`Campagne #${id} créée`);
      }
      const r = await launchCampaign(id, "cli");
      console.log(`Run #${r.runId} : ${r.tasksCreated} tâche(s) créée(s), ${r.tasksFailed} échec(s), coût $${r.cost}`);
      if (r.gcsUri) console.log(`Réponse task_post déposée : ${r.gcsUri}`);
      break;
    }
    case "sync": {
      console.log(await syncPendingTasks(100, 10 * 60_000));
      break;
    }
    case "wait": {
      const deadline = Date.now() + Number(values.timeout) * 1000;
      for (;;) {
        const s = await syncPendingTasks(100, 10 * 60_000);
        console.log(`[${new Date().toLocaleTimeString()}]`, s);
        if (s.checked === 0 || s.pending === 0) break;
        if (Date.now() > deadline) {
          console.log("Délai dépassé, des tâches restent en attente.");
          break;
        }
        await sleep(30_000);
      }
      break;
    }
    case "due": {
      console.log(JSON.stringify(await launchDueCampaigns(), null, 2));
      break;
    }
    case "check": {
      try {
        const u = await getUserData();
        const d = u.tasks?.[0]?.result?.[0];
        console.log(`DataForSEO : OK (${d?.login}, solde $${d?.money?.balance ?? "?"})`);
      } catch (e) {
        console.log(`DataForSEO : ERREUR ${(e as Error).message}`);
      }
      try {
        await ensureSchema();
        console.log("Postgres   : OK");
      } catch (e) {
        console.log(`Postgres   : ERREUR ${(e as Error).message}`);
      }
      const b = await checkBucket();
      console.log(`GCS        : ${b.ok ? "OK" : "ERREUR"} ${b.message}`);
      const q = await checkBigQuery();
      console.log(`BigQuery   : ${q.ok ? "OK" : "ERREUR"} ${q.message}`);
      break;
    }
    case "bq-setup": {
      await ensureBigQuery(true);
      console.log(`OK : ${ref("sightings")}, ${ref("v_sightings")}, ${ref("v_offers")}`);
      break;
    }
    case "backfill-bq": {
      await backfillBigQuery(values.rebuild ? "rebuild" : "load");
      break;
    }
    default:
      console.log("Commandes : list | launch | sync | wait | due | check | bq-setup | backfill-bq (voir l'en-tête du script)");
  }
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => getSql().end().catch(() => {}));
