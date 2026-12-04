import { HttpError } from "./http";

/**
 * Small fixed-window limiter per client IP and bucket, in memory. On serverless each instance has
 * its own window, so this only stops bursts from one client against one instance; the real
 * protection for paid upstreams is caching and the AI allowance.
 */
const windows = new Map<string, { start: number; count: number }>();

export function clientKey(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip")?.trim() || "local";
}

export function rateLimit(req: Request, bucket: string, limitPerMinute: number, now = Date.now()) {
  const key = `${bucket}|${clientKey(req)}`;
  const w = windows.get(key);
  if (!w || now - w.start >= 60_000) {
    windows.set(key, { start: now, count: 1 });
    if (windows.size > 10_000) windows.clear();
    return;
  }
  w.count += 1;
  if (w.count > limitPerMinute) throw new HttpError(429, "Too many requests. Wait a minute and try again.");
}

export function resetRateLimits() {
  windows.clear();
}
