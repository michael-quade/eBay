import { getUserToken, SCOPE_ANALYTICS } from './oauth'

// The Trading API stopped returning HitCount, so view counts come from the
// Analytics API traffic report. It covers at most 90 days and 200 listings per
// call; the dashboard loads at most 150.

const DAYS = 90

// eBay reads YYYYMMDD dates as America/Los_Angeles
function pacificDate(daysAgo: number): string {
  const date = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000)
  return date.toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }).replaceAll('-', '')
}

/** Total views per item ID over the last 90 days. Listings eBay has no data for are absent. */
export async function getViewCounts(itemIds: string[]): Promise<Map<string, number>> {
  if (!itemIds.length) return new Map()

  const query = new URLSearchParams({
    dimension: 'LISTING',
    metric: 'LISTING_VIEWS_TOTAL',
    filter: `marketplace_ids:{EBAY_US},listing_ids:{${itemIds.join('|')}},date_range:[${pacificDate(DAYS - 1)}..${pacificDate(0)}]`,
  })
  const res = await fetch(`https://api.ebay.com/sell/analytics/v1/traffic_report?${query}`, {
    headers: { Authorization: `Bearer ${await getUserToken(SCOPE_ANALYTICS)}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = data.errors?.[0]
    throw new Error(err?.longMessage ?? err?.message ?? `eBay traffic report failed (HTTP ${res.status})`)
  }

  const views = new Map<string, number>()
  for (const record of data.records ?? []) {
    const id = record.dimensionValues?.[0]?.value
    const metric = record.metricValues?.[0]
    if (id != null && metric?.value != null && metric.applicable !== false) {
      views.set(String(id), Number(metric.value))
    }
  }
  return views
}
