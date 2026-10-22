import { serverEnv } from "@/lib/env";
import { logger } from "@/lib/observability/logger";

/**
 * Realtime abstraction (Tech_5.5.3, Tech_5.5.5).
 * Small "something changed" messages (type and ids only, no personal data)
 * are published to scoped channels. Screens refetch authoritative data upon receiving a signal.
 */
export interface RealtimeProvider {
  publish(channel: string, event: string, data: Record<string, unknown>): Promise<void>;
  createToken(
    clientId: string,
    capabilities: Record<string, string[]>,
  ): Promise<{ token: string } | { tokenRequest: Record<string, unknown> }>;
}

export function ordersChannel(orgId: string, branchId: string): string {
  return `org:${orgId}:branch:${branchId}:orders`;
}

export function ticketsChannel(
  orgId: string,
  branchId: string,
  stationId?: string | null,
): string {
  return stationId
    ? `org:${orgId}:branch:${branchId}:tickets:${stationId}`
    : `org:${orgId}:branch:${branchId}:tickets`;
}

export function sessionChannel(sessionId: string): string {
  return `session:${sessionId}`;
}

/**
 * In-memory realtime provider used in development and test environments
 * when no Ably API key is configured (Tech_5.5.5, H.4).
 */
export class MemoryRealtimeProvider implements RealtimeProvider {
  private events: { channel: string; event: string; data: Record<string, unknown> }[] = [];

  async publish(channel: string, event: string, data: Record<string, unknown>): Promise<void> {
    this.events.push({ channel, event, data });
    logger.debug("MemoryRealtime published", { channel, event, data });
  }

  async createToken(
    clientId: string,
    _capabilities: Record<string, string[]>,
  ): Promise<{ token: string }> {
    return {
      token: `memory-token-${clientId}-${Date.now()}`,
    };
  }

  getRecordedEvents() {
    return [...this.events];
  }

  clear() {
    this.events = [];
  }
}

/**
 * Ably REST API provider for production realtime delivery.
 */
export class AblyRealtimeProvider implements RealtimeProvider {
  private apiKey: string;
  private keyName: string;
  private keySecret: string;

  constructor(apiKey: string) {
    this.apiKey = apiKey;
    const parts = apiKey.split(":");
    this.keyName = parts[0] ?? "";
    this.keySecret = parts[1] ?? "";
  }

  async publish(channel: string, event: string, data: Record<string, unknown>): Promise<void> {
    const url = `https://rest.ably.io/channels/${encodeURIComponent(channel)}/messages`;
    const auth = Buffer.from(this.apiKey).toString("base64");

    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name: event, data }),
      });

      if (!res.ok) {
        const text = await res.text();
        logger.error("Ably publish failed", { status: res.status, body: text, channel });
      }
    } catch (err) {
      logger.error("Ably publish network error", { error: String(err), channel });
    }
  }

  async createToken(
    clientId: string,
    capabilities: Record<string, string[]>,
  ): Promise<{ token: string } | { tokenRequest: Record<string, unknown> }> {
    const url = `https://rest.ably.io/keys/${encodeURIComponent(this.keyName)}/requestToken`;
    const auth = Buffer.from(this.apiKey).toString("base64");

    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        clientId,
        capability: JSON.stringify(capabilities),
        ttl: 3600000, // 1 hour
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Ably token generation failed: ${res.status} ${text}`);
    }

    const json = await res.json();
    return { token: json.token ?? json.tokenDetails?.token ?? "token" };
  }
}

let activeProvider: RealtimeProvider | null = null;

export function getRealtime(): RealtimeProvider {
  if (!activeProvider) {
    const key = serverEnv().ABLY_API_KEY;
    if (key) {
      activeProvider = new AblyRealtimeProvider(key);
    } else {
      activeProvider = new MemoryRealtimeProvider();
    }
  }
  return activeProvider;
}

export function overrideRealtime(provider: RealtimeProvider | null): void {
  activeProvider = provider;
}
