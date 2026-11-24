'use client'

import { useState } from 'react'
import type { EbayListing } from '@/lib/ebay/listings'
import type { EbayEnv } from '@/lib/env'

const PRESET_PERCENTS = [5, 10, 15, 20, 25]

type PriceMode = 'keep' | 'preset' | 'custom'

export interface RelistAllResult {
  succeeded: { oldItemId: string; newItemId: string }[]
  failed: { itemId: string; title: string; error: string }[]
}

function reducedPrice(price: number, percent: number): number {
  return Math.round(price * (1 - percent / 100) * 100) / 100
}

export default function RelistAllPanel({
  listings,
  env,
  onItemRelisted,
  onFinished,
  onCancel,
}: {
  listings: EbayListing[]
  env: EbayEnv
  onItemRelisted: (oldItemId: string) => void
  onFinished: (result: RelistAllResult) => void
  onCancel: () => void
}) {
  const [mode, setMode] = useState<PriceMode>('keep')
  const [presetPercent, setPresetPercent] = useState(10)
  const [customPercent, setCustomPercent] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')

  const percent =
    mode === 'keep' ? 0 : mode === 'preset' ? presetPercent : parseFloat(customPercent)
  const percentValid = mode !== 'custom' || (!isNaN(percent) && percent > 0 && percent < 100)

  function newPriceFor(l: EbayListing): number | null {
    if (mode === 'keep' || !percentValid) return null
    return reducedPrice(l.currentPrice, percent)
  }

  async function relistAll() {
    if (!percentValid) { setError('Enter a percentage between 0 and 100'); return }
    const tooLow = listings.filter(l => { const p = newPriceFor(l); return p !== null && p < 0.01 })
    if (tooLow.length) { setError(`That reduction would price ${tooLow.length} item(s) below $0.01`); return }

    setBusy(true)
    setError('')
    setProgress(0)
    const result: RelistAllResult = { succeeded: [], failed: [] }

    // Sequential to stay well clear of eBay rate limits
    for (const l of listings) {
      try {
        const res = await fetch('/api/listings/relist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ itemId: l.itemId, price: newPriceFor(l), env }),
        })
        const data = await res.json()
        if (!res.ok || data.error) throw new Error(data.error ?? 'Relist failed')
        result.succeeded.push({ oldItemId: l.itemId, newItemId: data.itemId })
        onItemRelisted(l.itemId)
      } catch (e: unknown) {
        result.failed.push({ itemId: l.itemId, title: l.title, error: e instanceof Error ? e.message : 'Relist failed' })
      }
      setProgress(p => p + 1)
    }

    setBusy(false)
    onFinished(result)
  }

  const radio = (value: PriceMode, label: string) => (
    <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
      <input
        type="radio"
        name="relist-price-mode"
        checked={mode === value}
        onChange={() => { setMode(value); setError('') }}
        disabled={busy}
      />
      {label}
    </label>
  )

  return (
    <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-gray-900">
          Relist all {listings.length} items
        </h3>
        {!busy && (
          <button onClick={onCancel} className="text-xs text-gray-500 hover:text-gray-800">Cancel</button>
        )}
      </div>

      {/* Pricing options */}
      <div className="space-y-2">
        {radio('keep', 'Keep current prices')}

        <div className="flex items-center gap-2 flex-wrap">
          {radio('preset', 'Reduce by')}
          <div className="flex gap-1">
            {PRESET_PERCENTS.map(p => (
              <button
                key={p}
                type="button"
                disabled={busy}
                onClick={() => { setMode('preset'); setPresetPercent(p); setError('') }}
                className={`px-2 py-0.5 text-xs rounded-md border transition-colors ${
                  mode === 'preset' && presetPercent === p
                    ? 'bg-blue-600 border-blue-600 text-white'
                    : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'
                }`}
              >
                {p}%
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {radio('custom', 'Reduce by custom')}
          <input
            type="number"
            min="0.1"
            max="99"
            step="0.1"
            placeholder="e.g. 12"
            value={customPercent}
            disabled={busy}
            onFocus={() => setMode('custom')}
            onChange={e => { setMode('custom'); setCustomPercent(e.target.value); setError('') }}
            className="w-20 text-sm border border-gray-300 rounded px-2 py-0.5 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <span className="text-sm text-gray-600">%</span>
        </div>
      </div>

      {/* Price preview */}
      <div className="max-h-56 overflow-y-auto bg-white border border-gray-200 rounded-lg divide-y divide-gray-100">
        {listings.map(l => {
          const np = newPriceFor(l)
          return (
            <div key={l.itemId} className="flex items-center justify-between gap-3 px-3 py-1.5 text-xs">
              <span className="text-gray-700 truncate">{l.title}</span>
              <span className="shrink-0 tabular-nums">
                {np === null ? (
                  <span className="text-gray-900">${l.currentPrice.toFixed(2)}</span>
                ) : (
                  <>
                    <span className="text-gray-400 line-through mr-1.5">${l.currentPrice.toFixed(2)}</span>
                    <span className="text-gray-900 font-medium">${np.toFixed(2)}</span>
                  </>
                )}
              </span>
            </div>
          )
        })}
      </div>

      {error && <p className="text-xs text-red-600">{error}</p>}

      <div className="flex items-center gap-3">
        <button
          onClick={relistAll}
          disabled={busy || !percentValid}
          className="px-3 py-1.5 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded-lg disabled:opacity-50 transition-colors"
        >
          {busy ? `Relisting ${progress} of ${listings.length}…` : `Relist ${listings.length} items`}
        </button>
        {mode !== 'keep' && percentValid && !busy && (
          <span className="text-xs text-gray-500">Prices reduced {percent}% and rounded to the cent</span>
        )}
      </div>
    </div>
  )
}
