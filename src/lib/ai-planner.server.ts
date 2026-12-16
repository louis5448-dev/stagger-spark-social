import { isRecord } from "./guards";
import { streamAiResponse } from "./ai.server";
import { CURVES, type CurveId, type LayerId } from "./curves";

export type AiShape = { shape: number[]; note: string };

/** Asks the model for 12 irregular intensity multipliers that roughen the chosen curve. Returns null on any failure. */
export async function draftShape(curve: CurveId, layers: LayerId[], durationMin: number, metrics: { metric: string; total: number; runs: number }[]): Promise<AiShape | null> {
  const prompt = `You plan organic-looking pacing for a drip-feed delivery schedule.
Curve: ${CURVES[curve].label} — ${CURVES[curve].desc}. Optional layers: ${layers.join(", ") || "none"}.
Duration: ${Math.round(durationMin / 60)} hours. Metrics: ${metrics.map((m) => `${m.metric} ${m.total} in ${m.runs} runs`).join("; ")}.
Return 12 intensity multipliers (one per equal time segment, between 0.5 and 1.6) that keep the curve's overall shape but add natural irregularity: small lulls, uneven bursts, no repeating pattern. Also return a one-sentence note describing the pacing in plain words. Return JSON.`;
  try {
    const stream = await streamAiResponse({
      model: "openai/gpt-6-astra",
      input: [{ role: "user", content: prompt }],
      text: {
        format: {
          type: "json_schema", name: "pacing_shape", strict: true,
          schema: { type: "object", additionalProperties: false, required: ["shape", "note"], properties: { shape: { type: "array", items: { type: "number" } }, note: { type: "string" } } },
        },
      },
    });
    let text = "";
    for await (const ev of stream) {
      if (ev.type === "response.output_text.delta") text += ev.delta;
    }
    const raw: unknown = JSON.parse(text);
    const parsed = isRecord(raw) ? raw : {};
    const rawShape: unknown = parsed["shape"];
    if (!Array.isArray(rawShape) || rawShape.length < 4) return null;
    const shape = rawShape.slice(0, 24).map((x) => Math.min(1.6, Math.max(0.5, Number(x) || 1)));
    return { shape, note: typeof parsed["note"] === "string" ? parsed["note"].slice(0, 300) : "" };
  } catch (e) {
    console.error("AI planner failed, using rule-based pacing", e);
    return null;
  }
}
