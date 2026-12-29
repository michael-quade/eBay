import { NextRequest, NextResponse } from 'next/server'
import { getActiveListings, getSoldItems } from '@/lib/ebay/listings'
import { getViewCounts } from '@/lib/ebay/analytics'
import type { EbayEnv } from '@/lib/env'

export async function GET(request: NextRequest) {
  const env = (request.nextUrl.searchParams.get('env') ??
    process.env.EBAY_ENVIRONMENT ??
    'sandbox') as EbayEnv

  try {
    const [listings, soldItems] = await Promise.all([
      getActiveListings(env),
      getSoldItems(env),
    ])

    // Views are extra: if they cannot be loaded, still show the listings
    let viewsError: string | undefined
    if (env === 'production') {
      try {
        const views = await getViewCounts(listings.map(l => l.itemId))
        for (const l of listings) l.viewCount = views.get(l.itemId) ?? null
      } catch (error: unknown) {
        viewsError = error instanceof Error ? error.message : 'Unknown error'
      }
    }

    return NextResponse.json({ listings, soldItems, viewsError, env })
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
