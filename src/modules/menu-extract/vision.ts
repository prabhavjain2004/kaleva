import { serverEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/observability/logger";
import { READ_PROMPT } from "./prompt";
import { parseModelReply, ReplyError, type ExtractedPage } from "./shape";

/**
 * The reading model, reached through OpenRouter or Google Gemini. Which one is a Super Admin's choice on the platform console
 * (System config) and applies to the whole app at once. Models come and go and free ones are rate limited, so the model names
 * are configuration (OPENROUTER_MODEL, GEMINI_MODEL, comma-separated) and are tried in turn: a busy or broken one moves on to
 * the next, and the owner only hears about it when all of them fail. A key is read here and goes nowhere but the request header.
 */
export type VisionProvider = "openrouter" | "gemini";

export const DEFAULT_MODELS = [
  "openrouter/free",
  "google/gemma-4-26b-a4b-it:free",
  "google/gemma-4-31b-it:free",
  "nvidia/nemotron-3.5-super-vl:free",
] as const;

/** Google's own "latest" aliases follow the current stable Flash model, so a retired version never breaks reading. */
export const DEFAULT_GEMINI_MODELS = ["gemini-flash-latest", "gemini-flash-lite-latest"] as const;

const OPENROUTER_ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const GEMINI_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";
const MAX_MODELS_TRIED = 4;
// A reasoning model can think for a while before it answers a full menu page.
const ATTEMPT_TIMEOUT_MS = 90_000;
// A provider that answers 5xx or drops the connection is often fine a moment later, so a model gets one more go.
const RETRY_DELAY_MS = 1_500;

export type VisionConfig = {
  provider: VisionProvider;
  apiKey: string;
  models: string[];
  appUrl: string;
  timeoutMs: number;
  /** Pause before a model's second go after a 5xx or a dropped connection. */
  retryDelayMs?: number;
};

const PROVIDER_NAME: Record<VisionProvider, string> = {
  openrouter: "OpenRouter",
  gemini: "Gemini",
};

/** Which providers have a key in the environment. The System config page shows this next to each choice. */
export function providerKeys(): Record<VisionProvider, boolean> {
  const env = serverEnv();
  return { openrouter: Boolean(env.OPENROUTER_API_KEY), gemini: Boolean(env.GEMINI_API_KEY) };
}

/**
 * The provider to use: the Super Admin's choice, or, before anyone has chosen, OpenRouter if it has a key (how the app
 * behaved before the choice existed), otherwise Gemini if that has one.
 */
export function effectiveProvider(chosen: VisionProvider | null): VisionProvider {
  if (chosen) return chosen;
  const keys = providerKeys();
  return !keys.openrouter && keys.gemini ? "gemini" : "openrouter";
}

/** Whether the chosen provider has a key. The screen uses this to say so up front instead of failing page by page. */
export function isReadingEnabled(provider: VisionProvider): boolean {
  return providerKeys()[provider];
}

function modelList(listed: string | undefined, fallback: readonly string[]): string[] {
  const names = (listed ?? "")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
  return (names.length > 0 ? names : [...fallback]).slice(0, MAX_MODELS_TRIED);
}

/** Reads the settings. Throws a plain "not available" error when the provider has no key, so the screen can say so. */
export function visionConfig(provider: VisionProvider): VisionConfig {
  const env = serverEnv();
  const apiKey = provider === "gemini" ? env.GEMINI_API_KEY : env.OPENROUTER_API_KEY;
  if (!apiKey) {
    throw new AppError(
      "unavailable",
      "Reading menus from pictures is not switched on yet. You can add your dishes by hand.",
    );
  }
  return {
    provider,
    apiKey,
    models:
      provider === "gemini"
        ? modelList(env.GEMINI_MODEL, DEFAULT_GEMINI_MODELS)
        : modelList(env.OPENROUTER_MODEL, DEFAULT_MODELS),
    appUrl: env.APP_URL,
    timeoutMs: ATTEMPT_TIMEOUT_MS,
  };
}

type Fetch = typeof fetch;

type OpenRouterReply = {
  choices?: { message?: { content?: unknown } }[];
};

type GeminiReply = {
  candidates?: { content?: { parts?: { text?: unknown }[] } }[];
};

/** The text of the first choice. Some models answer with a list of parts instead of a string. */
function openRouterText(body: OpenRouterReply): string {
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

/** Gemini answers in parts; the reading is every text part of the first candidate. */
function geminiText(body: GeminiReply): string {
  return (body.candidates?.[0]?.content?.parts ?? [])
    .map((part) => (typeof part.text === "string" ? part.text : ""))
    .join("");
}

/** The request for one model: where to send it, the headers and the body. The key only ever goes in a header. */
function buildRequest(
  model: string,
  image: string,
  config: VisionConfig,
): { url: string; headers: Record<string, string>; body: string } {
  if (config.provider === "gemini") {
    return {
      url: `${GEMINI_ENDPOINT}/${encodeURIComponent(model)}:generateContent`,
      headers: { "x-goog-api-key": config.apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              { text: READ_PROMPT },
              {
                inline_data: { mime_type: "image/jpeg", data: image.slice(image.indexOf(",") + 1) },
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0,
          maxOutputTokens: 8000,
          responseMimeType: "application/json",
        },
      }),
    };
  }
  return {
    url: OPENROUTER_ENDPOINT,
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
  };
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
    const request = buildRequest(model, image, config);
    const response = await fetchImpl(request.url, {
      method: "POST",
      headers: request.headers,
      body: request.body,
      signal: AbortSignal.timeout(config.timeoutMs),
    });
    // Gemini answers a wrong key with 400 (API_KEY_INVALID) as often as 401 or 403.
    const refused =
      response.status === 401 ||
      response.status === 403 ||
      (config.provider === "gemini" && response.status === 400 && (await keyInvalid(response)));
    if (refused) {
      logger.error(`menu reading: the ${PROVIDER_NAME[config.provider]} key was refused`, {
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
    const text =
      config.provider === "gemini"
        ? geminiText((await response.json()) as GeminiReply)
        : openRouterText((await response.json()) as OpenRouterReply);
    return { page: parseModelReply(text) };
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

/** True when a 400 from Gemini says the key itself is wrong, as opposed to a bad request. Reads a copy of the body. */
async function keyInvalid(response: Response): Promise<boolean> {
  try {
    return /API_KEY_INVALID|API key not valid/i.test(await response.clone().text());
  } catch {
    return false;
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
          provider: config.provider,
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
