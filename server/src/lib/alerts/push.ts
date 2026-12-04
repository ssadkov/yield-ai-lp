export const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data: { url: string; kind: string; positionMint?: string };
  sound?: "default";
  priority?: "high" | "default";
  channelId?: string;
}

export function isExpoPushToken(t: unknown): t is string {
  return typeof t === "string" && /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,}\]$/.test(t);
}

/** Send via the Expo Push API in chunks of 100. Returns per-message ok flags. */
export async function sendPush(messages: PushMessage[], fetchFn: typeof fetch): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  for (let i = 0; i < messages.length; i += 100) {
    const chunk = messages.slice(i, i + 100);
    try {
      const res = await fetchFn(EXPO_PUSH_URL, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(chunk),
      });
      if (!res.ok) {
        failed += chunk.length;
        continue;
      }
      const j = (await res.json()) as { data?: Array<{ status?: string }> };
      for (const t of j.data ?? []) (t.status === "ok" ? sent++ : failed++);
    } catch {
      failed += chunk.length;
    }
  }
  return { sent, failed };
}
