import { streamResponse, GatewayError } from "@lovable.dev/ai-gateway";
import { isRecord } from "./guards";

export type AiInputMessage = {
  role: "user" | "assistant";
  content: string;
};

export type AiToolDefinition = {
  type: "function";
  name: string;
  description: string;
  strict: boolean;
  parameters: Record<string, unknown>;
};

export type AiJsonFormat = {
  type: "json_schema";
  name: string;
  strict: boolean;
  schema: Record<string, unknown>;
};

export type AiStreamParams = {
  model: "openai/gpt-6.1-sol" | "openai/gpt-6-astra";
  instructions?: string;
  input: AiInputMessage[];
  tools?: AiToolDefinition[];
  reasoning?: { effort: "low" | "medium" | "high" };
  text?: { format: AiJsonFormat };
};

export type AiStreamEvent =
  | { type: "response.output_text.delta"; delta: string }
  | {
      type: "response.output_item.done";
      item: { type: "function_call"; name: string; arguments: string };
    };

export class AiProviderError extends Error {
  readonly httpStatus: number;
  constructor(httpStatus: number, message: string) {
    super(message);
    this.httpStatus = httpStatus;
  }
}

export function isAiQuotaError(error: unknown): boolean {
  if (error instanceof GatewayError) return error.httpStatus === 402;
  if (error instanceof AiProviderError) return error.httpStatus === 402;
  return false;
}

export function isAiRateLimitError(error: unknown): boolean {
  if (error instanceof GatewayError) return error.httpStatus === 429;
  if (error instanceof AiProviderError) return error.httpStatus === 429;
  return false;
}

function geminiModelFor(model: AiStreamParams["model"]): string {
  return model === "openai/gpt-6.1-sol" ? "gemini-3-flash-preview" : "gemini-3.5-flash-lite";
}

function sanitizeGeminiSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => sanitizeGeminiSchema(item));
  if (!isRecord(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (k === "additionalProperties" || k === "strict") continue;
    out[k] = sanitizeGeminiSchema(v);
  }
  return out;
}

function extractGeminiEvents(payload: unknown): AiStreamEvent[] {
  if (!isRecord(payload)) return [];
  const candidates = payload["candidates"];
  if (!Array.isArray(candidates) || candidates.length === 0) return [];
  const first = candidates[0];
  if (!isRecord(first)) return [];
  const content = first["content"];
  if (!isRecord(content)) return [];
  const parts = content["parts"];
  if (!Array.isArray(parts)) return [];

  const events: AiStreamEvent[] = [];
  for (const part of parts) {
    if (!isRecord(part)) continue;
    if (typeof part["text"] === "string" && part["text"].length > 0) {
      events.push({ type: "response.output_text.delta", delta: part["text"] });
    }
    const fc = part["functionCall"];
    if (isRecord(fc) && typeof fc["name"] === "string") {
      const args = isRecord(fc["args"]) ? fc["args"] : {};
      events.push({
        type: "response.output_item.done",
        item: {
          type: "function_call",
          name: fc["name"],
          arguments: JSON.stringify(args),
        },
      });
    }
  }
  return events;
}

async function* streamGemini(params: AiStreamParams, apiKey: string): AsyncGenerator<AiStreamEvent> {
  const model = geminiModelFor(params.model);
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;

  const contents = params.input.map((msg) => ({
    role: msg.role === "assistant" ? "model" : "user",
    parts: [{ text: msg.content }],
  }));

  const body: Record<string, unknown> = { contents };
  if (params.instructions) {
    body["systemInstruction"] = { parts: [{ text: params.instructions }] };
  }
  if (params.tools && params.tools.length > 0) {
    body["tools"] = [
      {
        functionDeclarations: params.tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          parameters: sanitizeGeminiSchema(tool.parameters),
        })),
      },
    ];
  }
  if (params.text?.format.type === "json_schema") {
    body["generationConfig"] = {
      responseMimeType: "application/json",
      responseSchema: sanitizeGeminiSchema(params.text.format.schema),
    };
  }

  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45000),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new AiProviderError(response.status, `Gemini error (${response.status}): ${errText.slice(0, 300)}`);
  }

  if (!response.body) throw new AiProviderError(502, "Gemini returned an empty stream");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const raw = line.slice(5).trim();
        if (!raw || raw === "[DONE]") continue;
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch {
          continue;
        }
        for (const ev of extractGeminiEvents(parsed)) yield ev;
      }
    }
    const tail = buffer + decoder.decode();
    for (const line of tail.split(/\r?\n/)) {
      if (!line.startsWith("data:")) continue;
      const raw = line.slice(5).trim();
      if (!raw || raw === "[DONE]") continue;
      try {
        const parsed: unknown = JSON.parse(raw);
        for (const ev of extractGeminiEvents(parsed)) yield ev;
      } catch {
        // Ignore incomplete trailing SSE fragment.
      }
    }
  } finally {
    reader.releaseLock();
  }
}

/** Streams model output via Lovable AI Gateway when configured, or Google Gemini via GEMINI_API_KEY. */
export async function streamAiResponse(params: AiStreamParams): Promise<AsyncIterable<AiStreamEvent>> {
  const lovableKey = process.env["LOVABLE_API_KEY"]?.trim();
  if (lovableKey) {
    const common = {
      input: params.input,
      ...(params.instructions !== undefined ? { instructions: params.instructions } : {}),
      ...(params.tools !== undefined
        ? {
            tools: params.tools.map((t) => ({
              type: t.type,
              name: t.name,
              description: t.description,
              strict: t.strict,
              parameters: t.parameters,
            })),
          }
        : {}),
      ...(params.reasoning !== undefined ? { reasoning: params.reasoning } : {}),
      ...(params.text !== undefined ? { text: params.text } : {}),
    };
    const gatewayStream =
      params.model === "openai/gpt-6.1-sol"
        ? await streamResponse({ model: "openai/gpt-6.1-sol", ...common })
        : await streamResponse({ model: "openai/gpt-6-astra", ...common });
    return {
      async *[Symbol.asyncIterator]() {
        for await (const ev of gatewayStream) {
          if (ev.type === "response.output_text.delta") {
            yield { type: "response.output_text.delta", delta: ev.delta };
          } else if (ev.type === "response.output_item.done" && ev.item.type === "function_call") {
            yield {
              type: "response.output_item.done",
              item: {
                type: "function_call",
                name: ev.item.name,
                arguments: ev.item.arguments,
              },
            };
          }
        }
      },
    };
  }

  const geminiKey = process.env["GEMINI_API_KEY"]?.trim();
  if (geminiKey) return streamGemini(params, geminiKey);

  throw new AiProviderError(500, "No AI key configured (set GEMINI_API_KEY or LOVABLE_API_KEY)");
}
