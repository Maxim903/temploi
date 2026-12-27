/** Requêtes analytiques du tableau de bord — lues dans BigQuery, mises en cache 5 min. */
import { unstable_cache } from "next/cache";
import { query, ref } from "./bigquery";

export const BQ_CACHE_TAG = "bigquery";
const CACHE = { revalidate: 300, tags: [BQ_CACHE_TAG] };

export interface Count {
  label: string;
  value: number;
}

function base() {
  return `
    s AS (
      SELECT * FROM ${ref("v_sightings")}
      WHERE (@campaign = 0 OR campaign_id = @campaign)
        AND (@country = '' OR country_code = @country)
    ),
    o AS (
      SELECT job_id, MIN(collected_at) AS first_seen, MAX(collected_at) AS last_seen,
        ARRAY_AGG(STRUCT(employer_name, source_name, location, contract_type, salary_annual_min,
          salary_annual_max, salary_currency, country_code) ORDER BY collected_at DESC LIMIT 1)[OFFSET(0)] AS l
      FROM s GROUP BY job_id
    ),
    p AS (SELECT TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY) AS start),
    -- devise de référence des salaires : la plus fréquente parmi les offres actives filtrées
    cur AS (
      SELECT IFNULL(ANY_VALUE(c HAVING MAX n), 'EUR') AS c FROM (
        SELECT l.salary_currency AS c, COUNT(*) AS n FROM o CROSS JOIN p
        WHERE last_seen >= p.start AND l.salary_currency IS NOT NULL AND l.salary_annual_min IS NOT NULL
        GROUP BY 1)
    )`;
}

export interface Kpi {
  total: number;
  new_period: number;
  new_prev: number;
  active_7d: number;
  employers: number;
  sources: number;
  median_salary: number | null;
  salary_share: number | null;
  salary_currency: string;
}

export interface Analytics {
  kpi: Kpi;
  daily: { day: string; seen: number; new: number }[];
  tops: Record<"employer" | "source" | "location" | "contract" | "keyword" | "country", Count[]>;
  salary: Count[];
  lifetime: Count[];
  refreshedAt: string;
}

const LIFETIME_BUCKETS = ["1 jour", "2–3 jours", "4–7 jours", "8–14 jours", "15–30 jours", "> 30 jours"];

/** SQL du tableau de bord (paramètres : @campaign INT64, 0 = toutes ; @days INT64). */
export function analyticsSql() {
  const top = (dim: string, expr: string, from = "a") => `
    SELECT '${dim}' AS dim, label, value FROM (
      SELECT IFNULL(NULLIF(TRIM(${expr}), ''), '(non renseigné)') AS label, COUNT(DISTINCT job_id) AS value
      FROM ${from} GROUP BY 1 ORDER BY value DESC, label LIMIT 10)`;
  return {
    kpi: `WITH ${base()}
     SELECT
       COUNT(*) AS total,
       COUNTIF(first_seen >= p.start) AS new_period,
       COUNTIF(first_seen >= TIMESTAMP_SUB(p.start, INTERVAL @days DAY) AND first_seen < p.start) AS new_prev,
       COUNTIF(last_seen >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 7 DAY)) AS active_7d,
       COUNT(DISTINCT IF(last_seen >= p.start, l.employer_name, NULL)) AS employers,
       COUNT(DISTINCT IF(last_seen >= p.start, l.source_name, NULL)) AS sources,
       APPROX_QUANTILES(IF(last_seen >= p.start AND l.salary_currency = cur.c,
         (l.salary_annual_min + l.salary_annual_max) / 2, NULL), 2 IGNORE NULLS)[SAFE_OFFSET(1)] AS median_salary,
       SAFE_DIVIDE(COUNTIF(last_seen >= p.start AND l.salary_annual_min IS NOT NULL), COUNTIF(last_seen >= p.start)) AS salary_share,
       ANY_VALUE(cur.c) AS salary_currency
     FROM o CROSS JOIN p CROSS JOIN cur`,
    daily: `WITH ${base()},
     cal AS (SELECT dt FROM UNNEST(GENERATE_DATE_ARRAY(
       DATE_SUB(CURRENT_DATE('Europe/Paris'), INTERVAL (@days - 1) DAY), CURRENT_DATE('Europe/Paris'))) AS dt),
     seen_d AS (SELECT DATE(collected_at, 'Europe/Paris') AS dt, COUNT(DISTINCT job_id) AS n FROM s GROUP BY 1),
     new_d AS (SELECT DATE(first_seen, 'Europe/Paris') AS dt, COUNT(*) AS n FROM o GROUP BY 1)
     SELECT FORMAT_DATE('%F', cal.dt) AS day, IFNULL(seen_d.n, 0) AS seen_count, IFNULL(new_d.n, 0) AS new_count
     FROM cal LEFT JOIN seen_d USING (dt) LEFT JOIN new_d USING (dt)
     ORDER BY day`,
    tops: `WITH ${base()},
     a AS (SELECT o.* FROM o CROSS JOIN p WHERE last_seen >= p.start),
     sp AS (SELECT s.* FROM s CROSS JOIN p WHERE collected_at >= p.start)
     ${[
       top("employer", "l.employer_name"),
       top("source", "l.source_name"),
       top("location", "l.location"),
       top("contract", "l.contract_type"),
       top("keyword", "keyword", "sp"),
       top("country", "l.country_code"),
     ].join(" UNION ALL ")}`,
    salary: `WITH ${base()}
     SELECT CAST(LEAST(GREATEST(FLOOR((l.salary_annual_min + l.salary_annual_max) / 2 / 5000) * 5, 15), 100) AS INT64) AS k,
       COUNT(*) AS value
     FROM o CROSS JOIN p CROSS JOIN cur
     WHERE last_seen >= p.start AND l.salary_currency = cur.c AND l.salary_annual_min IS NOT NULL
     GROUP BY k ORDER BY k`,
    lifetime: `WITH ${base()}
     SELECT CASE
         WHEN n <= 1 THEN '${LIFETIME_BUCKETS[0]}' WHEN n <= 3 THEN '${LIFETIME_BUCKETS[1]}'
         WHEN n <= 7 THEN '${LIFETIME_BUCKETS[2]}' WHEN n <= 14 THEN '${LIFETIME_BUCKETS[3]}'
         WHEN n <= 30 THEN '${LIFETIME_BUCKETS[4]}' ELSE '${LIFETIME_BUCKETS[5]}' END AS label,
       COUNT(*) AS value
     FROM (
       SELECT DATE_DIFF(DATE(last_seen), DATE(first_seen), DAY) + 1 AS n
       FROM o CROSS JOIN p WHERE first_seen >= p.start
     ) GROUP BY label`,
  };
}

async function fetchAnalytics(campaignId: number, days: number, country = ""): Promise<Analytics> {
  const params = { campaign: campaignId, days, country };
  const q = analyticsSql();
  const kpiQ = query<Kpi>(q.kpi, params);
  const dailyQ = query<{ day: string; seen_count: number; new_count: number }>(q.daily, params);
  const topsQ = query<Count & { dim: keyof Analytics["tops"] }>(q.tops, params);
  const salaryQ = query<{ k: number; value: number }>(q.salary, params);
  const lifetimeQ = query<Count>(q.lifetime, params);

  const [[kpi], daily, tops, salaryRows, lifetimeRows] = await Promise.all([kpiQ, dailyQ, topsQ, salaryQ, lifetimeQ]);

  const grouped: Analytics["tops"] = { employer: [], source: [], location: [], contract: [], keyword: [], country: [] };
  for (const r of tops) grouped[r.dim].push({ label: r.label, value: Number(r.value) });
  for (const k of Object.keys(grouped) as (keyof Analytics["tops"])[]) grouped[k].sort((a, b) => b.value - a.value);

  const salaryMap = new Map(salaryRows.map((r) => [Number(r.k), Number(r.value)]));
  const salary: Count[] = [];
  const unit = `k ${currencySymbol(kpi?.salary_currency ?? "EUR")}`;
  for (let k = 15; k <= 100; k += 5) {
    const label = k === 15 ? `< 20 ${unit}` : k === 100 ? `≥ 100 ${unit}` : `${k}–${k + 5} ${unit}`;
    salary.push({ label, value: salaryMap.get(k) ?? 0 });
  }
  const lifeMap = new Map(lifetimeRows.map((r) => [r.label, Number(r.value)]));

  return {
    kpi: {
      ...(Object.fromEntries(
        Object.entries(kpi ?? {}).map(([k, v]) => [k, v === null || typeof v === "string" ? v : Number(v)]),
      ) as unknown as Kpi),
      salary_currency: kpi?.salary_currency ?? "EUR",
    },
    daily: daily.map((d) => ({ day: d.day, seen: Number(d.seen_count), new: Number(d.new_count) })),
    tops: grouped,
    salary,
    lifetime: LIFETIME_BUCKETS.map((label) => ({ label, value: lifeMap.get(label) ?? 0 })),
    refreshedAt: new Date().toISOString(),
  };
}

export function currencySymbol(code: string): string {
  try {
    return (
      new Intl.NumberFormat("fr-FR", { style: "currency", currency: code, currencyDisplay: "narrowSymbol" })
        .formatToParts(0)
        .find((p) => p.type === "currency")?.value ?? code
    );
  } catch {
    return code;
  }
}

export const getAnalytics = unstable_cache(fetchAnalytics, ["analytics-v2"], CACHE);

// ------------------------------------------------------------------ offres

export interface OfferRow {
  job_id: string;
  title: string | null;
  employer_name: string | null;
  location: string | null;
  source_name: string | null;
  source_url: string | null;
  salary: string | null;
  salary_annual_min: number | null;
  salary_annual_max: number | null;
  salary_currency: string | null;
  contract_type: string | null;
  time_ago: string | null;
  keyword: string | null;
  campaign_name: string | null;
  country_code: string | null;
  sightings: number;
  days_seen: number;
  best_rank: number | null;
  first_seen_at: string;
  last_seen_at: string;
}

export interface OfferFilters {
  q?: string;
  country?: string;
  campaignId?: number | null;
  /** Restreint aux offres vues par ces campagnes ; null ou absent = toutes (administrateur). */
  campaignIds?: number[] | null;
  source?: string;
  since?: number;
  /** Restreint aux offres listées ("in") ou les exclut ("out"). */
  ids?: string[];
  idsMode?: "in" | "out";
  /** Tri par score d'adéquation décroissant (offres non analysées ensuite, des plus récentes aux plus anciennes). */
  scores?: { ids: string[]; values: number[] };
}

const IN_SCOPE = "(@scoped = 0 OR EXISTS (SELECT 1 FROM UNNEST(campaign_ids) AS cid WHERE cid IN UNNEST(@scope_ids)))";
/** Le dernier mot-clé et la dernière campagne d'une offre peuvent être ceux d'un autre client : masqués hors administration. */
const OWN_LABELS = "IF(@scoped = 0, keyword, NULL) AS keyword, IF(@scoped = 0, campaign_name, NULL) AS campaign_name";

async function fetchOffers(f: OfferFilters, limit: number, offset: number) {
  const rows = await query<OfferRow & { total: number }>(
    `SELECT job_id, title, employer_name, location, source_name, source_url, salary, salary_annual_min,
       salary_annual_max, salary_currency, contract_type, time_ago, ${OWN_LABELS}, country_code, sightings,
       days_seen, best_rank,
       FORMAT_TIMESTAMP('%FT%TZ', first_seen_at) AS first_seen_at,
       FORMAT_TIMESTAMP('%FT%TZ', last_seen_at) AS last_seen_at,
       COUNT(*) OVER () AS total
     FROM ${ref("v_offers")}
     LEFT JOIN (
       SELECT sid, sval FROM UNNEST(@score_ids) AS sid WITH OFFSET i
       JOIN UNNEST(@score_vals) AS sval WITH OFFSET j ON i = j
     ) sc ON sc.sid = job_id
     WHERE ${IN_SCOPE}
       AND (@campaign = 0 OR @campaign IN UNNEST(campaign_ids))
       AND (@country = '' OR @country IN UNNEST(countries))
       AND (@q = '' OR STRPOS(LOWER(CONCAT(IFNULL(title, ''), ' ', IFNULL(employer_name, ''), ' ', IFNULL(location, ''))), LOWER(@q)) > 0)
       AND (@source = '' OR source_name = @source)
       AND (@since = 0 OR first_seen_at >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @since DAY))
       AND (@ids_mode = '' OR (@ids_mode = 'in' AND job_id IN UNNEST(@ids)) OR (@ids_mode = 'out' AND job_id NOT IN UNNEST(@ids)))
     ORDER BY sc.sval IS NULL, sc.sval DESC, first_seen_at DESC, job_id
     LIMIT @limit OFFSET @offset`,
    {
      scoped: f.campaignIds ? 1 : 0,
      scope_ids: f.campaignIds ?? [],
      campaign: f.campaignId ?? 0,
      country: (f.country ?? "").toUpperCase(),
      q: f.q ?? "",
      source: f.source ?? "",
      since: f.since ?? 0,
      ids_mode: f.idsMode ?? "",
      ids: f.ids ?? [],
      score_ids: f.scores?.ids ?? [],
      score_vals: f.scores?.values ?? [],
      limit,
      offset,
    },
    { scope_ids: ["INT64"], ids: ["STRING"], score_ids: ["STRING"], score_vals: ["INT64"] },
  );
  return { rows: rows.map(({ total: _t, ...r }) => r as OfferRow), total: Number(rows[0]?.total ?? 0) };
}

export const searchOffers = unstable_cache(fetchOffers, ["offers-v4"], CACHE);

/** Une offre (dernier état connu), sans cache. `campaignIds` : voir OfferFilters. */
export async function getOffer(jobId: string, campaignIds: number[] | null = null): Promise<(OfferRow & { keywords: string[]; employer_url: string | null }) | null> {
  const rows = await query<OfferRow & { keywords: string[]; employer_url: string | null }>(
    `SELECT job_id, title, employer_name, employer_url, location, source_name, source_url, salary, salary_annual_min,
       salary_annual_max, salary_currency, contract_type, time_ago, ${OWN_LABELS},
       IF(@scoped = 0, keywords, []) AS keywords, country_code,
       sightings, days_seen, best_rank,
       FORMAT_TIMESTAMP('%FT%TZ', first_seen_at) AS first_seen_at,
       FORMAT_TIMESTAMP('%FT%TZ', last_seen_at) AS last_seen_at
     FROM ${ref("v_offers")} WHERE job_id = @id AND ${IN_SCOPE} LIMIT 1`,
    { id: jobId, scoped: campaignIds ? 1 : 0, scope_ids: campaignIds ?? [] },
    { scope_ids: ["INT64"] },
  );
  return rows[0] ?? null;
}
export { fetchOffers as searchOffersUncached };

export const listSources = unstable_cache(
  async (): Promise<string[]> => {
    const rows = await query<{ s: string }>(
      `SELECT DISTINCT source_name AS s FROM ${ref("v_offers")} WHERE source_name IS NOT NULL AND source_name != '' ORDER BY s LIMIT 500`,
    );
    return rows.map((r) => r.s);
  },
  ["sources-v1"],
  CACHE,
);

/** Pays présents dans les données (pour les filtres). */
export const listDataCountries = unstable_cache(
  async (): Promise<string[]> => {
    const rows = await query<{ c: string }>(
      `SELECT DISTINCT country_code AS c FROM ${ref("v_sightings")} WHERE country_code IS NOT NULL ORDER BY c`,
    );
    return rows.map((r) => r.c);
  },
  ["countries-v1"],
  CACHE,
);
