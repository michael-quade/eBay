import { getCredentials } from '../env'

// Production picture uploads. eBay decommissioned the Trading API call
// UploadSiteHostedPictures in production in autumn 2026; the Media API replaces it.
// It needs an OAuth user token with the sell.inventory scope, which the
// EBAY_PROD_ACCESS_TOKEN used for Trading API calls does not have.

const MEDIA_BASE = 'https://apim.ebay.com/commerce/media/v1_beta'
const SCOPE = 'https://api.ebay.com/oauth/api_scope/sell.inventory'
const REAUTH_HINT = 'Run "node scripts/ebay-auth.mjs" to authorize photo uploads.'

let cached: { token: string; refreshToken: string; expiresAt: number } | null = null

async function getUserToken(): Promise<string> {
  const refreshToken = process.env.EBAY_PROD_REFRESH_TOKEN
  if (!refreshToken) throw new Error(`EBAY_PROD_REFRESH_TOKEN is not set. ${REAUTH_HINT}`)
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
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, scope: SCOPE }),
  })
  const data = await res.json().catch(() => ({}))
  if (!data.access_token) {
    const reason = data.error_description ?? data.error ?? `HTTP ${res.status}`
    throw new Error(`eBay token refresh failed: ${reason}. ${REAUTH_HINT}`)
  }

  cached = {
    token: data.access_token,
    refreshToken,
    // Renew a minute early so a token cannot expire mid-upload
    expiresAt: Date.now() + (Number(data.expires_in) - 60) * 1000,
  }
  return cached.token
}

async function readJson(res: Response) {
  const text = await res.text()
  let data
  try {
    data = JSON.parse(text)
  } catch {
    data = {}
  }
  if (!res.ok) {
    const err = data.errors?.[0]
    const msg = err?.longMessage ?? err?.message ?? text.slice(0, 200)
    throw new Error(`eBay photo upload failed (HTTP ${res.status}): ${msg}`)
  }
  return data
}

/** Uploads an image to eBay Picture Services and returns its hosted URL. */
export async function uploadImage(file: File): Promise<string> {
  const headers = { Authorization: `Bearer ${await getUserToken()}` }
  const body = new FormData()
  body.append('image', file, file.name)

  const res = await fetch(`${MEDIA_BASE}/image/create_image_from_file`, { method: 'POST', headers, body })
  const created = await readJson(res)
  if (created.imageUrl) return created.imageUrl

  // Fall back to looking the image up by the ID in the Location header
  const imageId = res.headers.get('location')?.split('/').pop()
  if (imageId) {
    const image = await readJson(await fetch(`${MEDIA_BASE}/image/${imageId}`, { headers }))
    if (image.imageUrl) return image.imageUrl
  }
  throw new Error('eBay accepted the photo but returned no URL for it')
}
