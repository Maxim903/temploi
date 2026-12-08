/**
 * Client minimal pour l'API DataForSEO v3 — SERP Google Jobs.
 * Google Jobs ne fonctionne qu'en mode "Standard" (task_post puis task_get).
 */
const BASE = process.env.DATAFORSEO_API_BASE ?? "https://api.dataforseo.com/v3";

export type EmploymentType = "fulltime" | "partime" | "contractor" | "intern";

export interface GoogleJobsTaskInput {
  keyword: string;
  location_name?: string;
  location_code?: number;
  language_code?: string;
  depth?: number;
  employment_type?: EmploymentType[];
  location_radius?: number;
  priority?: 1 | 2;
  tag?: string;
  pingback_url?: string;
}

export interface DfsTask<R = unknown> {
  id: string;
  status_code: number;
  status_message: string;
  time?: string;
  cost?: number;
  result_count?: number;
  path?: string[];
  data?: Record<string, unknown>;
  result?: R[] | null;
}

export interface DfsResponse<R = unknown> {
  version: string;
  status_code: number;
  status_message: string;
  time: string;
  cost: number;
  tasks_count: number;
  tasks_error: number;
  tasks: DfsTask<R>[];
}

export interface GoogleJobsItem {
  type: string;
  rank_group?: number;
  rank_absolute?: number;
  position?: string;
  job_id?: string;
  title?: string;
  employer_name?: string;
  employer_url?: string;
  employer_image_url?: string;
  location?: string;
  source_name?: string;
  source_url?: string;
  salary?: string;
  contract_type?: string;
  time_ago?: string;
  timestamp?: string;
  [k: string]: unknown;
}

export interface GoogleJobsResult {
  keyword: string;
  location_code?: number;
  language_code?: string;
  check_url?: string;
  datetime?: string;
  items_count?: number;
  items?: GoogleJobsItem[] | null;
}

/** Codes "tâche pas encore prête". */
export const STATUS_IN_QUEUE = new Set([40601, 40602]);
export const STATUS_OK = 20000;
export const STATUS_TASK_CREATED = 20100;

function authHeader(): string {
  const login = process.env.DATAFORSEO_LOGIN;
  const password = process.env.DATAFORSEO_PASSWORD;
  if (!login || !password) throw new Error("DATAFORSEO_LOGIN / DATAFORSEO_PASSWORD non définis");
  return "Basic " + Buffer.from(`${login}:${password}`).toString("base64");
}

async function call<R>(method: "GET" | "POST", path: string, body?: unknown): Promise<DfsResponse<R>> {
  const res = await fetch(BASE + path, {
    method,
    headers: { Authorization: authHeader(), "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const text = await res.text();
  let json: DfsResponse<R>;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`DataForSEO ${res.status}: réponse non JSON: ${text.slice(0, 200)}`);
  }
  if (!res.ok || (json.status_code && json.status_code >= 40000)) {
    throw new Error(`DataForSEO ${json.status_code ?? res.status}: ${json.status_message ?? res.statusText}`);
  }
  return json;
}

/** Poste jusqu'à 100 tâches par appel. */
export function postGoogleJobsTasks(tasks: GoogleJobsTaskInput[]) {
  if (tasks.length > 100) throw new Error("100 tâches maximum par appel task_post");
  return call<unknown>("POST", "/serp/google/jobs/task_post", tasks);
}

export function getGoogleJobsTask(id: string) {
  return call<GoogleJobsResult>("GET", `/serp/google/jobs/task_get/advanced/${encodeURIComponent(id)}`);
}

export function getUserData() {
  return call<{ login: string; money?: { balance?: number } }>("GET", "/appendix/user_data");
}
