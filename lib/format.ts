export function usd(value: number, opts?: { compact?: boolean }) {
  if (!Number.isFinite(value)) return '—'
  const abs = Math.abs(value)
  if (opts?.compact && abs >= 1000) {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(value)
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: abs < 10 ? 2 : abs < 1000 ? 2 : 0,
  }).format(value)
}

export function tokenAmount(value: number) {
  if (!Number.isFinite(value)) return '—'
  const abs = Math.abs(value)
  const digits = abs >= 1000 ? 2 : abs >= 1 ? 4 : 6
  return value.toLocaleString('en-US', { maximumFractionDigits: digits })
}

export function pct(value: number, digits = 2) {
  if (!Number.isFinite(value)) return '—'
  return `${(value * 100).toFixed(digits)}%`
}

export function hf(value: number) {
  if (!Number.isFinite(value)) return '∞'
  return value.toFixed(4)
}

export function shortAddress(address: string) {
  return `${address.slice(0, 6)}…${address.slice(-4)}`
}

/**
 * Format a timestamp in Romania's timezone (Europe/Bucharest) so the server
 * render and the browser render always produce identical text (avoids React
 * hydration mismatches from locale/timezone differences).
 */
export function clockTime(at: number) {
  return new Date(at).toLocaleTimeString('en-US', {
    timeZone: 'Europe/Bucharest',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

/**
 * Relative "x ago" label. Uses Date.now() which differs between server and
 * client, so it is only safe to render after mount. Callers should gate this
 * behind a mounted flag (see useRelativeTime).
 */
export function relative(at: number) {
  const secs = Math.max(0, Math.round((Date.now() - at) / 1000))
  if (secs < 60) return `${secs}s ago`
  const mins = Math.round(secs / 60)
  if (mins < 60) return `${mins}m ago`
  return `${Math.round(mins / 60)}h ago`
}

import { useEffect, useState } from 'react'

/**
 * Returns a value that is only computed after the component has mounted, so
 * client-only data (like Date.now()) never causes a hydration mismatch.
 */
export function useMounted<T>(factory: () => T, fallback: T): T {
  const [value, setValue] = useState<T>(fallback)
  useEffect(() => {
    setValue(factory())
  }, [factory])
  return value
}
