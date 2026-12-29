import { getUserToken, SCOPE_INVENTORY } from './oauth'

// Production picture uploads. eBay decommissioned the Trading API call
// UploadSiteHostedPictures in production in autumn 2026; the Media API replaces it.

const MEDIA_BASE = 'https://apim.ebay.com/commerce/media/v1_beta'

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
  const headers = { Authorization: `Bearer ${await getUserToken(SCOPE_INVENTORY)}` }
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
