/**
 * Pays proposés pour les campagnes.
 * Code de localisation DataForSEO d'un pays = 2000 + code numérique ISO 3166 (ex. France 250 → 2250).
 * `dfs` = nom anglais utilisé par DataForSEO dans location_name (« Paris,Ile-de-France,France »).
 */
export interface Country {
  code: string; // ISO 3166-1 alpha-2
  name: string; // libellé FR
  dfs: string; // nom DataForSEO (anglais)
  numeric: number;
  lang: string; // langue par défaut
  currency: string;
}

export const COUNTRIES: Country[] = [
  { code: "FR", name: "France", dfs: "France", numeric: 250, lang: "fr", currency: "EUR" },
  { code: "BE", name: "Belgique", dfs: "Belgium", numeric: 56, lang: "fr", currency: "EUR" },
  { code: "CH", name: "Suisse", dfs: "Switzerland", numeric: 756, lang: "fr", currency: "CHF" },
  { code: "LU", name: "Luxembourg", dfs: "Luxembourg", numeric: 442, lang: "fr", currency: "EUR" },
  { code: "CA", name: "Canada", dfs: "Canada", numeric: 124, lang: "en", currency: "CAD" },
  { code: "MA", name: "Maroc", dfs: "Morocco", numeric: 504, lang: "fr", currency: "MAD" },
  { code: "TN", name: "Tunisie", dfs: "Tunisia", numeric: 788, lang: "fr", currency: "TND" },
  { code: "SN", name: "Sénégal", dfs: "Senegal", numeric: 686, lang: "fr", currency: "XOF" },
  { code: "CI", name: "Côte d'Ivoire", dfs: "Cote d'Ivoire", numeric: 384, lang: "fr", currency: "XOF" },
  { code: "CM", name: "Cameroun", dfs: "Cameroon", numeric: 120, lang: "fr", currency: "XAF" },
  { code: "US", name: "États-Unis", dfs: "United States", numeric: 840, lang: "en", currency: "USD" },
  { code: "GB", name: "Royaume-Uni", dfs: "United Kingdom", numeric: 826, lang: "en", currency: "GBP" },
  { code: "IE", name: "Irlande", dfs: "Ireland", numeric: 372, lang: "en", currency: "EUR" },
  { code: "DE", name: "Allemagne", dfs: "Germany", numeric: 276, lang: "de", currency: "EUR" },
  { code: "AT", name: "Autriche", dfs: "Austria", numeric: 40, lang: "de", currency: "EUR" },
  { code: "NL", name: "Pays-Bas", dfs: "Netherlands", numeric: 528, lang: "nl", currency: "EUR" },
  { code: "ES", name: "Espagne", dfs: "Spain", numeric: 724, lang: "es", currency: "EUR" },
  { code: "PT", name: "Portugal", dfs: "Portugal", numeric: 620, lang: "pt", currency: "EUR" },
  { code: "IT", name: "Italie", dfs: "Italy", numeric: 380, lang: "it", currency: "EUR" },
  { code: "PL", name: "Pologne", dfs: "Poland", numeric: 616, lang: "pl", currency: "PLN" },
  { code: "SE", name: "Suède", dfs: "Sweden", numeric: 752, lang: "sv", currency: "SEK" },
  { code: "AE", name: "Émirats arabes unis", dfs: "United Arab Emirates", numeric: 784, lang: "en", currency: "AED" },
  { code: "IN", name: "Inde", dfs: "India", numeric: 356, lang: "en", currency: "INR" },
  { code: "SG", name: "Singapour", dfs: "Singapore", numeric: 702, lang: "en", currency: "SGD" },
  { code: "AU", name: "Australie", dfs: "Australia", numeric: 36, lang: "en", currency: "AUD" },
  { code: "BR", name: "Brésil", dfs: "Brazil", numeric: 76, lang: "pt", currency: "BRL" },
  { code: "MX", name: "Mexique", dfs: "Mexico", numeric: 484, lang: "es", currency: "MXN" },
  { code: "ZA", name: "Afrique du Sud", dfs: "South Africa", numeric: 710, lang: "en", currency: "ZAR" },
  { code: "JP", name: "Japon", dfs: "Japan", numeric: 392, lang: "ja", currency: "JPY" },
];

const BY_CODE = new Map(COUNTRIES.map((c) => [c.code, c]));

export function getCountry(code: string | null | undefined): Country | undefined {
  return code ? BY_CODE.get(code.toUpperCase()) : undefined;
}

export function countryName(code: string | null | undefined): string {
  return getCountry(code)?.name ?? code ?? "—";
}

export function countryLocationCode(code: string): number | undefined {
  const c = getCountry(code);
  return c ? 2000 + c.numeric : undefined;
}

/** Déduit le pays d'un location_name DataForSEO ou d'un location_code de pays (2xxx). */
export function inferCountry(locationName?: string | null, locationCode?: number | null): string | null {
  if (locationName) {
    const last = locationName.split(",").pop()?.trim().toLowerCase();
    const hit = COUNTRIES.find((c) => c.dfs.toLowerCase() === last || c.name.toLowerCase() === last);
    if (hit) return hit.code;
  }
  if (locationCode && locationCode >= 2000 && locationCode < 3000) {
    const hit = COUNTRIES.find((c) => c.numeric === locationCode - 2000);
    if (hit) return hit.code;
  }
  return null;
}
