export const RADIOLOGY_MODEL = "openai/gpt-5.4-mini";

export type VisionContent = Array<{ type: "input_text"; text: string } | { type: "input_image"; image_url: string; detail: "high" }>;

export function radiologyModelRequest(instructions: string, content: VisionContent, schema: Record<string, unknown>, effort: "low" | "medium" = "low") {
  return {
    model: RADIOLOGY_MODEL,
    instructions,
    input: [{ role: "user" as const, content }],
    reasoning: { effort },
    text: { format: { type: "json_schema" as const, name: "radiology_report", schema, strict: true } },
  } satisfies { model: typeof RADIOLOGY_MODEL; [key: string]: unknown };
}