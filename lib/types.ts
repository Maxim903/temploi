export type Schedule = "manual" | "hourly" | "daily" | "weekly";

export interface Campaign {
  id: number;
  user_id: number;
  name: string;
  keywords: string[];
  country_code: string | null;
  location_name: string | null;
  location_code: number | null;
  language_code: string;
  depth: number;
  employment_type: string[];
  location_radius: number | null;
  priority: number;
  schedule: Schedule;
  active: boolean;
  last_run_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface CampaignInput {
  name: string;
  keywords: string[];
  country_code: string | null;
  location_name: string | null;
  location_code: number | null;
  language_code: string;
  depth: number;
  employment_type: string[];
  location_radius: number | null;
  priority: number;
  schedule: Schedule;
  active: boolean;
}

export const SCHEDULE_INTERVAL_HOURS: Record<Schedule, number | null> = {
  manual: null,
  hourly: 1,
  daily: 24,
  weekly: 24 * 7,
};

export const SCHEDULE_LABELS: Record<Schedule, string> = {
  manual: "Manuel",
  hourly: "Toutes les heures",
  daily: "Quotidien",
  weekly: "Hebdomadaire",
};

export const EMPLOYMENT_TYPES = [
  { value: "fulltime", label: "Temps plein" },
  { value: "partime", label: "Temps partiel" },
  { value: "contractor", label: "Freelance / contrat" },
  { value: "intern", label: "Stage" },
] as const;
