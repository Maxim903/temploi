import type * as z from "zod/v4";

export type Effort = "low" | "medium" | "high";

export interface Usage {
  input_tokens: number;
  output_tokens: number;
}

export interface StructuredInput<S extends z.ZodType> {
  system: string;
  text: string;
  pdfBase64?: string;
  schema: S;
  effort?: Effort;
  maxTokens?: number;
}

export interface WebResearchInput {
  system: string;
  prompt: string;
  effort?: Effort;
}
