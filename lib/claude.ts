/**
 * Fournisseur optionnel (LLM_PROVIDER=claude) : API Anthropic.
 * Variables : ANTHROPIC_API_KEY, ANTHROPIC_MODEL (défaut claude-opus-5-5).
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type * as z from "zod/v4";
import type { StructuredInput, Usage, WebResearchInput } from "./llm-types";

let client: Anthropic | null = null;

export function claude(): Anthropic {
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    throw new Error("ANTHROPIC_API_KEY n'est pas configuré (variables d'environnement Vercel)");
  }
  if (!client) client = new Anthropic({ maxRetries: 2, timeout: 280_000 });
  return client;
}

export function claudeModel(): string {
  return process.env.ANTHROPIC_MODEL || "claude-opus-5-5";
}


/** Repli automatique côté serveur si le modèle refuse (politique) : uniquement pour les modèles qui le gèrent. */
function fallbackParams() {
  return /^claude-(opus-5|fable-5|sonnet-5-5)/.test(claudeModel())
    ? { betas: ["server-side-fallback-2026-07-01"] as Anthropic.Beta.AnthropicBeta[], fallbacks: "default" as const }
    : {};
}

function usageOf(msg: Anthropic.Beta.BetaMessage): Usage {
  return {
    input_tokens:
      (msg.usage.input_tokens ?? 0) +
      (msg.usage.cache_read_input_tokens ?? 0) +
      (msg.usage.cache_creation_input_tokens ?? 0),
    output_tokens: msg.usage.output_tokens ?? 0,
  };
}

function checkStop(msg: Anthropic.Beta.BetaMessage) {
  if (msg.stop_reason === "refusal") {
    throw new Error(`Claude a refusé la demande${msg.stop_details?.explanation ? ` : ${msg.stop_details.explanation}` : ""}`);
  }
  if (msg.stop_reason === "max_tokens") throw new Error("Réponse de Claude tronquée (max_tokens atteint)");
}

/** Appel unique avec sortie JSON validée par un schéma Zod (structured outputs). */
export async function claudeStructured<S extends z.ZodType>(opts: StructuredInput<S>): Promise<{ data: z.infer<S>; usage: Usage }> {
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (opts.pdfBase64) {
    content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: opts.pdfBase64 } });
  }
  content.push({ type: "text", text: opts.text });
  const stream = claude().beta.messages.stream({
    model: claudeModel(),
    max_tokens: opts.maxTokens ?? 32000,
    system: [{ type: "text", text: opts.system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content }],
    output_config: { effort: opts.effort ?? "medium", format: betaZodOutputFormat(opts.schema) },
    ...fallbackParams(),
  });
  const msg = await stream.finalMessage();
  checkStop(msg);
  if (msg.parsed_output == null) throw new Error("Réponse de Claude illisible (JSON non conforme)");
  return { data: msg.parsed_output as z.infer<S>, usage: usageOf(msg) };
}

/**
 * Recherche web côté Anthropic (web_search + web_fetch) : renvoie le texte final de Claude.
 * Gère `pause_turn` (boucle serveur interrompue) en relançant avec la réponse telle quelle.
 */
export async function claudeWebResearch(opts: WebResearchInput): Promise<{ text: string; usage: Usage }> {
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: opts.prompt }];
  const usage: Usage = { input_tokens: 0, output_tokens: 0 };
  let container: string | undefined;
  for (let i = 0; i < 4; i++) {
    const stream = claude().beta.messages.stream({
      model: claudeModel(),
      max_tokens: 32000,
      system: opts.system,
      messages,
      ...(container ? { container } : {}),
      tools: [
        { type: "web_search_20260318", name: "web_search", max_uses: 4 },
        { type: "web_fetch_20260318", name: "web_fetch", max_uses: 5, max_content_tokens: 40000 },
      ],
      output_config: { effort: opts.effort ?? "medium" },
      ...fallbackParams(),
    });
    const msg = await stream.finalMessage();
    const u = usageOf(msg);
    usage.input_tokens += u.input_tokens;
    usage.output_tokens += u.output_tokens;
    if (msg.container?.id) container = msg.container.id;
    if (msg.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: msg.content });
      continue;
    }
    checkStop(msg);
    const text = msg.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("");
    return { text, usage };
  }
  throw new Error("Recherche web interrompue (trop de reprises)");
}

export async function checkClaude(): Promise<{ ok: boolean; message: string }> {
  try {
    const m = await claude().models.retrieve(claudeModel());
    return { ok: true, message: `${m.display_name ?? m.id}` };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}
