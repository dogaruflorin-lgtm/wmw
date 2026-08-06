import { severityOf } from '@/lib/aave/math'
import { cn } from '@/lib/utils'

const SEGMENTS = 24
/** Meter window: everything below 0.85 pins left, above 1.45 pins right. */
const MIN_HF = 0.85
const MAX_HF = 1.45
/** Fractional position of the HF = 1.0 liquidation threshold. */
const THRESHOLD_POS = (1 - MIN_HF) / (MAX_HF - MIN_HF)

const TONE: Record<string, string> = {
  liquidatable: 'bg-signal-danger',
  critical: 'bg-signal-warn',
  watch: 'bg-signal-warn/70',
  safe: 'bg-signal-safe',
}

/**
 * The signature element: a segmented risk meter with a hard notch at the
 * HF = 1.0 liquidation threshold. Everything left of the notch is seizable.
 */
export function HealthMeter({
  healthFactor,
  className,
}: {
  healthFactor: number
  className?: string
}) {
  const clamped = Number.isFinite(healthFactor)
    ? Math.min(Math.max(healthFactor, MIN_HF), MAX_HF)
    : MAX_HF
  const fill = (clamped - MIN_HF) / (MAX_HF - MIN_HF)
  const litCount = Math.max(1, Math.round(fill * SEGMENTS))
  const severity = severityOf(healthFactor)
  const notchIndex = Math.round(THRESHOLD_POS * SEGMENTS)

  return (
    <div
      className={cn('relative flex h-6 items-end gap-px', className)}
      role="meter"
      aria-valuenow={Number.isFinite(healthFactor) ? healthFactor : MAX_HF}
      aria-valuemin={MIN_HF}
      aria-valuemax={MAX_HF}
      aria-label={`Health factor ${
        Number.isFinite(healthFactor) ? healthFactor.toFixed(4) : 'infinite'
      }`}
    >
      {Array.from({ length: SEGMENTS }, (_, i) => {
        const lit = i < litCount
        const isNotch = i === notchIndex
        // Segments ramp in height so the meter reads as a gauge, not a bar.
        const height = 40 + (i / SEGMENTS) * 60
        return (
          <span
            key={i}
            style={{ height: `${height}%` }}
            className={cn(
              'w-full rounded-[1px] transition-colors duration-300',
              lit ? TONE[severity] : 'bg-muted',
              isNotch && 'outline-1 outline-offset-1 outline-foreground/45',
            )}
          />
        )
      })}
    </div>
  )
}

export function SeverityDot({ healthFactor }: { healthFactor: number }) {
  const severity = severityOf(healthFactor)
  return (
    <span className="relative inline-flex size-2 shrink-0 items-center justify-center">
      <span className={cn('absolute size-2 rounded-full', TONE[severity])} />
      {(severity === 'liquidatable' || severity === 'critical') && (
        <span
          className={cn(
            'absolute size-2 rounded-full animate-pulse-ring',
            TONE[severity],
          )}
        />
      )}
    </span>
  )
}
