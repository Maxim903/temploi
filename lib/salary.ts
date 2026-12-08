/**
 * Normalisation des salaires Google Jobs (texte libre) en valeurs numériques.
 * Exemples : "35 k €–40 k € par an", "De 2 000 à 2 500 € par mois", "12 € de l'heure", "$50K–$60K a year".
 */
export type SalaryPeriod = "hour" | "day" | "week" | "month" | "year";

export interface ParsedSalary {
  salary_min: number | null;
  salary_max: number | null;
  salary_period: SalaryPeriod | null;
  salary_currency: string | null;
  salary_annual_min: number | null;
  salary_annual_max: number | null;
}

const EMPTY: ParsedSalary = {
  salary_min: null,
  salary_max: null,
  salary_period: null,
  salary_currency: null,
  salary_annual_min: null,
  salary_annual_max: null,
};

// Heures / jours ouvrés par an (base française : 35 h × 45,9 sem. ≈ 1 607 h ; 218 jours)
const ANNUAL_FACTOR: Record<SalaryPeriod, number> = { hour: 1607, day: 218, week: 47, month: 12, year: 1 };

function detectPeriod(s: string): SalaryPeriod | null {
  if (/heure|hour|\/\s*h\b|horaire|hr\b/.test(s)) return "hour";
  if (/jour|day|journ/.test(s)) return "day";
  if (/semaine|week/.test(s)) return "week";
  if (/mois|month|mensuel/.test(s)) return "month";
  if (/\ban\b|ann[ée]e|annuel|year|yr|\bpa\b/.test(s)) return "year";
  return null;
}

function detectCurrency(s: string): string | null {
  if (/€|eur/.test(s)) return "EUR";
  if (/£|gbp/.test(s)) return "GBP";
  if (/chf/.test(s)) return "CHF";
  if (/\$|usd/.test(s)) return "USD";
  return null;
}

export function parseSalary(input: unknown): ParsedSalary {
  if (typeof input !== "string" || !input.trim()) return EMPTY;
  const s = input.toLowerCase().replace(/[   ]/g, " ");
  const nums: number[] = [];
  const re = /(\d{1,3}(?:[ .,]\d{3})+|\d+(?:[.,]\d+)?)\s*(k\b)?/g;
  for (const m of s.matchAll(re)) {
    let raw = m[1];
    if (/^\d{1,3}([ .,]\d{3})+$/.test(raw) && !/^\d+[.,]\d{1,2}$/.test(raw)) raw = raw.replace(/[ .,]/g, "");
    else raw = raw.replace(",", ".");
    let v = Number(raw);
    if (!Number.isFinite(v)) continue;
    if (m[2]) v *= 1000;
    if (v > 0) nums.push(v);
  }
  if (!nums.length) return EMPTY;
  const min = Math.min(nums[0], nums[1] ?? nums[0]);
  const max = Math.max(nums[0], nums[1] ?? nums[0]);
  let period = detectPeriod(s);
  if (!period) period = max >= 10_000 ? "year" : max >= 500 ? "month" : null;
  const f = period ? ANNUAL_FACTOR[period] : null;
  const annualMin = f ? Math.round(min * f) : null;
  const annualMax = f ? Math.round(max * f) : null;
  // garde-fou contre les valeurs aberrantes
  const sane = annualMax === null || (annualMax >= 3_000 && annualMax <= 2_000_000);
  return {
    salary_min: min,
    salary_max: max,
    salary_period: period,
    salary_currency: detectCurrency(s),
    salary_annual_min: sane ? annualMin : null,
    salary_annual_max: sane ? annualMax : null,
  };
}
