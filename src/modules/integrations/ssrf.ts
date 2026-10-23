import { lookup as dnsLookup } from "node:dns";
import { isIP } from "node:net";
import https from "node:https";

/**
 * Safe outbound requests for webhooks (Tech_9.6.1). A restaurant chooses the address, so the server
 * must not be turned into a way to reach its own network. Rules:
 *  - https only, the standard port, no embedded password, no address typed as an IP number;
 *  - every address the name resolves to must be a public one, checked at the moment of connecting
 *    (the connection uses the checked address, so the name cannot change in between);
 *  - no redirects are followed.
 */
export class UnsafeUrlError extends Error {}

function ipv4Parts(ip: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((p) => p >= 0 && p <= 255) ? parts : null;
}

/** True only for an address that is on the public internet. */
export function isPublicAddress(address: string): boolean {
  const v4 = ipv4Parts(address);
  if (v4) {
    const [a, b] = v4 as [number, number, number, number];
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 100 && b >= 64 && b <= 127) return false; // shared address space (CGNAT)
    if (a === 169 && b === 254) return false; // link-local, including cloud metadata services
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 192 && b === 0) return false;
    if (a === 198 && (b === 18 || b === 19)) return false;
    if (a >= 224) return false; // multicast, reserved, broadcast
    return true;
  }
  if (isIP(address) === 6) {
    const lower = address.toLowerCase();
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
    if (mapped) return isPublicAddress(mapped[1]!);
    if (lower === "::" || lower === "::1") return false;
    if (/^f[cd]/.test(lower)) return false; // unique local
    if (/^fe[89ab]/.test(lower)) return false; // link-local
    if (/^ff/.test(lower)) return false; // multicast
    if (lower.startsWith("2001:db8")) return false; // documentation
    return true;
  }
  return false;
}

/** The checks that need no network. Throws `UnsafeUrlError` with a message a person can read. */
export function assertWebhookUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeUrlError("Enter a full web address that starts with https://");
  }
  if (url.protocol !== "https:") throw new UnsafeUrlError("The address must start with https://");
  if (url.username || url.password) throw new UnsafeUrlError("The address cannot contain a username or password.");
  if (url.port && url.port !== "443") throw new UnsafeUrlError("Use the standard secure port (443).");
  const host = url.hostname.toLowerCase();
  if (isIP(host) !== 0 || host.startsWith("[")) throw new UnsafeUrlError("Use a website name, not an IP number.");
  if (!host.includes(".") || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new UnsafeUrlError("That address points inside a private network.");
  }
  if (raw.length > 500) throw new UnsafeUrlError("The address is too long.");
  return url;
}

export type DeliveryResult = { status: number | null; error: string | null };

/**
 * POSTs a body to a checked address. Resolves with the response status, or an error text; never throws
 * for a network problem. The address is checked inside `lookup`, the step that picks the IP to connect to.
 */
export function postSafely(
  url: URL,
  body: string,
  headers: Record<string, string>,
  timeoutMs = 8000,
): Promise<DeliveryResult> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (r: DeliveryResult) => {
      if (!settled) {
        settled = true;
        resolve(r);
      }
    };
    const req = https.request(
      {
        method: "POST",
        hostname: url.hostname,
        port: 443,
        path: `${url.pathname}${url.search}`,
        headers: { ...headers, "content-type": "application/json", "content-length": Buffer.byteLength(body).toString(), "user-agent": "Kaleva-Webhooks/1" },
        timeout: timeoutMs,
        // Chooses the address to connect to and refuses anything that is not public.
        lookup: (hostname, options, callback) => {
          dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
            if (err) return callback(err, "", 4);
            const list = Array.isArray(addresses) ? addresses : [];
            const ok = list.filter((a) => isPublicAddress(a.address));
            if (list.length === 0 || ok.length !== list.length) {
              return callback(new UnsafeUrlError("That address points inside a private network."), "", 4);
            }
            const first = ok[0]!;
            if (options && (options as { all?: boolean }).all) {
              return (callback as unknown as (e: null, a: typeof ok) => void)(null, ok);
            }
            return callback(null, first.address, first.family);
          });
        },
      },
      (res) => {
        res.resume(); // the body is not needed
        done({ status: res.statusCode ?? null, error: null });
      },
    );
    req.on("timeout", () => {
      req.destroy();
      done({ status: null, error: "The server took too long to answer." });
    });
    req.on("error", (e) => done({ status: null, error: e instanceof UnsafeUrlError ? e.message : "Could not connect." }));
    req.write(body);
    req.end();
  });
}
