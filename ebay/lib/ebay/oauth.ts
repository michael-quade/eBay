import { getCredentials } from '../env'

// OAuth user tokens for eBay's REST APIs in production. The
// EBAY_PROD_ACCESS_TOKEN used for Trading API calls does not carry these scopes.

export const SCOPE_INVENTORY = 'https://api.ebay.com/oauth/api_scope/sell.inventory'
export const SCOPE_ANALYTICS = 'https://api.ebay.com/oauth/api_scope/sell.analytics.readonly'

const REAUTH_HINT = 'Run "node scripts/ebay-auth.mjs" to authorize the app, then restart it.'

const cache = new Map<string, { token: string; refreshToken: string; expiresAt: number }>()

export async function getUserToken(scope: string): Promise<string> {
  const refreshToken = process.env.EBAY_PROD_REFRESH_TOKEN
  if (!refreshToken) throw new Error(`EBAY_PROD_REFRESH_TOKEN is not set. ${REAUTH_HINT}`)
  const cached = cache.get(scope)
  if (cached && cached.refreshToken === refreshToken && Date.now() < cached.expiresAt) {
    return cached.token
  }

  const creds = getCredentials('production')
  const res = await fetch('https://api.ebay.com/identity/v1/oauth2/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, scope }),
    signal: AbortSignal.timeout(10_000),
  })
  const data = await res.json().catch(() => ({}))
  if (!data.access_token) {
    if (data.error === 'invalid_scope') {
      throw new Error(`The saved eBay authorization does not include this permission. ${REAUTH_HINT}`)
    }
    const reason = data.error_description ?? data.error ?? `HTTP ${res.status}`
    throw new Error(`eBay token refresh failed: ${reason}. ${REAUTH_HINT}`)
  }

  cache.set(scope, {
    token: data.access_token,
    refreshToken,
    // Renew a minute early so a token cannot expire mid-request
    expiresAt: Date.now() + (Number(data.expires_in) - 60) * 1000,
  })
  return data.access_token
}
