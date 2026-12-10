/**
 * Accès à Gemini (SDK @google/genai) pour les agents « contenu des offres », « import de parcours » et « CV + lettre ».
 *
 * Authentification, au choix :
 *   - GEMINI_API_KEY (clé Google AI Studio) → Gemini Developer API ;
 *   - sinon le compte de service GCP déjà configuré (GCP_SERVICE_ACCOUNT_KEY) → Gemini sur Google Cloud (ex-Vertex AI),
 *     projet BQ_PROJECT_ID / GEMINI_PROJECT, région GEMINI_LOCATION (défaut « global »). Rôle requis : « Vertex AI User ».
 * Modèle : GEMINI_MODEL (défaut gemini-3.8-flash).
 */
import { GoogleGenAI, ThinkingLevel, type GenerateContentResponse, type Part } from "@google/genai";
import * as z from "zod/v4";
import { gcpClientOptions } from "./gcp";
import type { Effort, StructuredInput, Usage, WebResearchInput } from "./llm-types";

let client: GoogleGenAI | null = null;

export function geminiModel(): string {
  return process.env.GEMINI_MODEL || "gemini-3.8-flash";
}

function gemini(): GoogleGenAI {
  if (client) return client;
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (apiKey) {
    client = new GoogleGenAI({ apiKey });
  } else {
    const { projectId, credentials } = gcpClientOptions();
    const project = process.env.GEMINI_PROJECT || projectId;
    if (!project) throw new Error("Gemini : définissez GEMINI_API_KEY, ou un compte de service GCP (GCP_SERVICE_ACCOUNT_KEY)");
    client = new GoogleGenAI({
      enterprise: true,
      project,
      location: process.env.GEMINI_LOCATION || "global",
      ...(credentials ? { googleAuthOptions: { credentials, scopes: ["https://www.googleapis.com/auth/cloud-platform"] } } : {}),
    });
  }
  return client;
}

const LEVEL: Record<Effort, ThinkingLevel> = {
  low: ThinkingLevel.LOW,
  medium: ThinkingLevel.MEDIUM,
  high: ThinkingLevel.HIGH,
};

function usageOf(r: GenerateContentResponse): Usage {
  const u = r.usageMetadata;
  return {
    input_tokens: (u?.promptTokenCount ?? 0) + (u?.toolUsePromptTokenCount ?? 0),
    output_tokens: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0),
  };
}

function checkFinish(r: GenerateContentResponse) {
  const block = r.promptFeedback?.blockReason;
  if (block) throw new Error(`Gemini a bloqué la demande (${block})`);
  const reason = r.candidates?.[0]?.finishReason;
  if (reason === "MAX_TOKENS") throw new Error("Réponse de Gemini tronquée (limite de tokens atteinte)");
  if (reason && !["STOP", "FINISH_REASON_UNSPECIFIED"].includes(reason)) {
    throw new Error(`Gemini a interrompu la réponse (${reason})`);
  }
}

/** JSON Schema accepté par Gemini (responseJsonSchema) à partir du schéma Zod. */
function jsonSchema(schema: z.ZodType): unknown {
  const s = z.toJSONSchema(schema, { target: "draft-2020-12" }) as Record<string, unknown>;
  delete s.$schema;
  return s;
}

export async function geminiStructured<S extends z.ZodType>(opts: StructuredInput<S>): Promise<{ data: z.infer<S>; usage: Usage }> {
  const parts: Part[] = [];
  if (opts.pdfBase64) parts.push({ inlineData: { mimeType: "application/pdf", data: opts.pdfBase64 } });
  parts.push({ text: opts.text });
  const r = await gemini().models.generateContent({
    model: geminiModel(),
    contents: [{ role: "user", parts }],
    config: {
      systemInstruction: opts.system,
      responseMimeType: "application/json",
      responseJsonSchema: jsonSchema(opts.schema),
      maxOutputTokens: opts.maxTokens ?? 32000,
      thinkingConfig: { thinkingLevel: LEVEL[opts.effort ?? "medium"] },
    },
  });
  checkFinish(r);
  const text = r.text ?? "";
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Réponse de Gemini illisible (JSON invalide)");
  }
  const res = opts.schema.safeParse(parsed);
  if (!res.success) throw new Error(`Réponse de Gemini non conforme : ${res.error.issues.slice(0, 3).map((i) => `${i.path.join(".")} ${i.message}`).join(" ; ")}`);
  return { data: res.data as z.infer<S>, usage: usageOf(r) };
}

/** Recherche web : ancrage Google Search + lecture des URL (url_context). Renvoie le texte final. */
export async function geminiWebResearch(opts: WebResearchInput): Promise<{ text: string; usage: Usage }> {
  const r = await gemini().models.generateContent({
    model: geminiModel(),
    contents: [{ role: "user", parts: [{ text: opts.prompt }] }],
    config: {
      systemInstruction: opts.system,
      tools: [{ urlContext: {} }, { googleSearch: {} }],
      maxOutputTokens: 32000,
      thinkingConfig: { thinkingLevel: LEVEL[opts.effort ?? "medium"] },
    },
  });
  checkFinish(r);
  return { text: r.text ?? "", usage: usageOf(r) };
}

export async function checkGemini(): Promise<{ ok: boolean; message: string }> {
  try {
    const r = await gemini().models.generateContent({
      model: geminiModel(),
      contents: "Réponds simplement : OK",
      config: { maxOutputTokens: 200, thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } },
    });
    return { ok: true, message: `${geminiModel()} (${(r.text ?? "").trim().slice(0, 20) || "réponse vide"})` };
  } catch (e) {
    return { ok: false, message: `${geminiModel()} : ${(e as Error).message}` };
  }
}
