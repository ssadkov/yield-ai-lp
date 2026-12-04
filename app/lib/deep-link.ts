const ALLOWED = [/^\/position\/[1-9A-HJ-NP-Za-km-z]{32,44}(\?action=rebalance)?$/, /^\/positions$/, /^\/alerts$/]

/** yieldailp://position/{mint}?action=rebalance → /position/{mint}?action=rebalance. Unknown links → null. */
export function deepLinkToPath(url: string): string | null {
  const m = /^yieldailp:\/\/(.*)$/.exec(url.trim())
  if (!m) return null
  const path = `/${m[1]}`
  return ALLOWED.some((re) => re.test(path)) ? path : null
}
