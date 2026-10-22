import { serverEnv } from "./env";

/** The host guests see in page addresses, for example `kaleva.example`. Comes from `APP_URL`, so it follows the real domain once chosen. */
export function publicHost(): string {
  try {
    return new URL(serverEnv().APP_URL).host;
  } catch {
    return "kaleva.example";
  }
}

export function publicPageUrl(handle: string): string {
  return `${serverEnv().APP_URL.replace(/\/$/, "")}/${handle}`;
}
