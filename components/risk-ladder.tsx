import { HealthMeter, SeverityDot } from '@/components/health-meter'
import { severityOf } from '@/lib/aave/math'
import type { PositionRisk } from '@/lib/aave/types'
import { hf, relative, shortAddress, usd, useMounted } from '@/lib/format'
import { cn } from '@/lib/utils'

const LABEL: Record<string, string> = {
  liquidatable: 'seizable',
  critical: 'critical',
  watch: 'watch',
  safe: 'safe',
}

export function RiskLadder({ risks }: { risks: PositionRisk[] }) {
  // Gate the client-only relative timestamps behind mount so the server
  // render and client render always agree (avoids hydration mismatches).
  const mounted = useMounted(() => true, false)
  return (
    <section aria-labelledby="ladder-heading" className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2
          id="ladder-heading"
          className="font-mono text-xs tracking-[0.16em] uppercase text-muted-foreground"
        >
          Risk ladder
        </h2>
        <p className="font-mono text-[10px] text-muted-foreground">
          {risks.length} accounts · ascending HF
        </p>
      </div>

      <ul className="divide-y divide-border rounded-md border border-border bg-card">
        {risks.map((r) => {
          const severity = severityOf(r.healthFactor)
          return (
            <li key={r.position.id} className="flex flex-col gap-2 p-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  <SeverityDot healthFactor={r.healthFactor} />
                  <span className="truncate font-mono text-xs">
                    {shortAddress(r.position.user)}
                  </span>
                </div>
                <div className="flex shrink-0 items-baseline gap-2">
                  <span
                    className={cn(
                      'font-mono text-sm',
                      severity === 'liquidatable' && 'text-signal-danger',
                      severity === 'critical' && 'text-signal-warn',
                      severity === 'safe' && 'text-signal-safe',
                    )}
                  >
                    {hf(r.healthFactor)}
                  </span>
                  <span className="font-mono text-[10px] tracking-wider uppercase text-muted-foreground">
                    {LABEL[severity]}
                  </span>
                </div>
              </div>

              <HealthMeter healthFactor={r.healthFactor} className="h-4" />

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-muted-foreground">
                <span>
                  coll {usd(r.collateralUsd, { compact: true })}{' '}
                  <span className="text-foreground/70">
                    {r.position.collateral.map((c) => c.symbol).join('+')}
                  </span>
                </span>
                <span aria-hidden>·</span>
                <span>
                  debt {usd(r.debtUsd, { compact: true })}{' '}
                  <span className="text-foreground/70">
                    {r.position.debt.map((d) => d.symbol).join('+')}
                  </span>
                </span>
                <span aria-hidden>·</span>
                <span>lt {(r.blendedThreshold * 100).toFixed(1)}%</span>
<span aria-hidden>·</span>
                <span>{mounted ? relative(r.position.updatedAt) : '—'}</span>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
