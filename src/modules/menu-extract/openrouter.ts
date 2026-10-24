import { serverEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/observability/logger";
import { READ_PROMPT } from "./prompt";
import { parseModelReply, ReplyError, type ExtractedPage } from "./shape";

/**
 * The reading model, reached through OpenRouter. Free vision models come and go and are rate limited, so the model
 * names are configuration (OPENROUTER_MODEL, comma-separated) and are tried in turn: a busy or broken one moves on to the next, and the owner only
 * hears about it when all of them fail. The key is read here and goes nowhere but the Authorization header.
 */
export const DEFAULT_MODELS = [
  "openrouter/free",
  "google/gemma-4-26b-a4b-it:free",
  "google/gemma-4-31b-it:free",
  "nvidia/nemotron-3.5-super-vl:free",
] as const;

const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const MAX_MODELS_TRIED = 4;
// A reasoning model can think for a while before it answers a full menu page.
const ATTEMPT_TIMEOUT_MS = 90_000;
// A provider that answers 5xx or drops the connection is often fine a moment later, so a model gets one more go.
const RETRY_DELAY_MS = 1_500;

export type VisionConfig = {
  apiKey: string;
  models: string[];
  appUrl: string;
  timeoutMs: number;
  /** Pause before a model's second go after a 5xx or a dropped connection. */
  retryDelayMs?: number;
};

/** Whether a key is set. The screen uses this to say so up front instead of failing page by page. */
export function isReadingEnabled(): boolean {
  return Boolean(serverEnv().OPENROUTER_API_KEY);
}

/** Reads the settings. Throws a plain "not available" error when no key is set, so the screen can say so. */
export function visionConfig(): VisionConfig {
  const env = serverEnv();
  if (!env.OPENROUTER_API_KEY) {
    throw new AppError(
      "unavailable",
      "Reading menus from pictures is not switched on yet. You can add your dishes by hand.",
    );
  }
  const listed = (env.OPENROUTER_MODEL ?? "")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
  return {
    apiKey: env.OPENROUTER_API_KEY,
    models: (listed.length > 0 ? listed : [...DEFAULT_MODELS]).slice(0, MAX_MODELS_TRIED),
    appUrl: env.APP_URL,
    timeoutMs: ATTEMPT_TIMEOUT_MS,
  };
}

type Fetch = typeof fetch;

type Reply = {
  choices?: { message?: { content?: unknown } }[];
};

/** The text of the first choice. Some models answer with a list of parts instead of a string. */
function replyText(body: Reply): string {
  const content = body.choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) =>
        part && typeof part === "object" && "text" in part && typeof part.text === "string"
          ? part.text
          : "",
      )
      .join("");
  }
  return "";
}

class KeyRefused extends Error {}

/** One call to one model. Returns the reading, or says why not: `transient` is worth another go on the same model. */
async function askModel(
  model: string,
  image: string,
  config: VisionConfig,
  fetchImpl: Fetch,
): Promise<
  { page: ExtractedPage } | { page?: undefined; busy: boolean; transient: boolean; reason: string }
> {
  try {
    const response = await fetchImpl(ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": config.appUrl,
        "X-Title": "Kaleva",
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: 8000,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: READ_PROMPT },
              { type: "image_url", image_url: { url: image } },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(config.timeoutMs),
    });
    if (response.status === 401 || response.status === 403) {
      logger.error("menu reading: the OpenRouter key was refused", {
        model,
        status: response.status,
      });
      throw new KeyRefused();
    }
    if (!response.ok) {
      return {
        busy: response.status === 429,
        transient: response.status >= 500,
        reason: `status ${response.status}`,
      };
    }
    return { page: parseModelReply(replyText((await response.json()) as Reply)) };
  } catch (error) {
    if (error instanceof KeyRefused) throw error;
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return {
      busy: timedOut,
      // A timeout already cost the full wait, so it moves on; a dropped connection or a bad body may be a blip.
      transient: !timedOut && !(error instanceof ReplyError),
      reason: timedOut ? "timeout" : error instanceof Error ? error.name : "unknown",
    };
  }
}

/**
 * Sends one page image to the models in turn and returns the first usable reading. A wrong key stops at once. A model
 * that answers 5xx or drops the connection gets one more go; a busy, slow or unreadable answer moves on to the next model.
 */
export async function readMenuImage(
  jpeg: Buffer,
  config: VisionConfig,
  fetchImpl: Fetch = fetch,
): Promise<ExtractedPage> {
  const image = `data:image/jpeg;base64,${jpeg.toString("base64")}`;
  let busy = false;

  try {
    for (const model of config.models) {
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        const result = await askModel(model, image, config, fetchImpl);
        if (result.page) return result.page;
        busy ||= result.busy;
        logger.warn("menu reading: model gave no usable answer", {
          model,
          attempt,
          reason: result.reason,
        });
        if (!result.transient || attempt === 2) break;
        await new Promise((resolve) => setTimeout(resolve, config.retryDelayMs ?? RETRY_DELAY_MS));
      }
    }
  } catch (error) {
    if (!(error instanceof KeyRefused)) throw error;
    throw new AppError(
      "unavailable",
      "Reading menus from pictures is not set up correctly. Tell support, or add your dishes by hand for now.",
    );
  }

  if (busy) {
    throw new AppError(
      "rate_limited",
      "Menu reading is busy right now. Wait a minute and try this page again, or add your menu by hand.",
    );
  }
  throw new AppError(
    "unavailable",
    "We could not read this page. Try again, or use a clearer, straighter photo, or add your menu by hand.",
  );
}
