/**
 * Fournisseur IA des agents (contenu des offres, import du parcours, CV + lettre).
 * LLM_PROVIDER = "gemini" (défaut) ou "claude".
 */
import type * as z from "zod/v4";
import type { StructuredInput, Usage, WebResearchInput } from "./llm-types";
import { checkGemini, geminiModel, geminiStructured, geminiWebResearch } from "./gemini";
import { checkClaude, claudeModel, claudeStructured, claudeWebResearch } from "./claude";

export type { Usage } from "./llm-types";

export function provider(): "gemini" | "claude" {
  return process.env.LLM_PROVIDER?.toLowerCase() === "claude" ? "claude" : "gemini";
}

export function model(): string {
  return provider() === "claude" ? claudeModel() : geminiModel();
}

export function structured<S extends z.ZodType>(opts: StructuredInput<S>): Promise<{ data: z.infer<S>; usage: Usage }> {
  return provider() === "claude" ? claudeStructured(opts) : geminiStructured(opts);
}

export function webResearch(opts: WebResearchInput): Promise<{ text: string; usage: Usage }> {
  return provider() === "claude" ? claudeWebResearch(opts) : geminiWebResearch(opts);
}

export async function checkLlm(): Promise<{ ok: boolean; message: string; label: string }> {
  const r = provider() === "claude" ? await checkClaude() : await checkGemini();
  return { ...r, label: provider() === "claude" ? "Claude" : "Gemini" };
}
