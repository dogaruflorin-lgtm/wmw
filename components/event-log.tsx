import type { BotSnapshot } from '@/lib/aave/types'
import { clockTime, shortAddress, tokenAmount, usd } from '@/lib/format'
import { cn } from '@/lib/utils'

const LEVEL_TONE: Record<string, string> = {
  info: 'text-muted-foreground',
  warn: 'text-signal-warn',
  error: 'text-signal-danger',
  hit: 'text-signal-safe',
}

const STATUS_TONE: Record<string, string> = {
  confirmed: 'text-signal-safe',
  simulated: 'text-muted-foreground',
  submitted: 'text-signal-warn',
  blocked: 'text-signal-warn',
  reverted: 'text-signal-danger',
}

export function EventLog({ snap }: { snap: BotSnapshot }) {
  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="fills-heading" className="flex flex-col gap-3">
        <h2
          id="fills-heading"
          className="font-mono text-xs tracking-[0.16em] uppercase text-muted-foreground"
        >
          Executions
        </h2>

        {snap.executions.length === 0 ? (
          <p className="rounded-md border border-dashed border-border px-3 py-6 text-center font-mono text-xs text-muted-foreground">
            Nothing executed yet.
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border bg-card">
            {snap.executions.map((e) => (
              <li key={e.id} className="flex flex-col gap-1.5 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs">
                    {e.collateralSymbol}
                    <span className="text-muted-foreground">/</span>
                    {e.debtSymbol}
                  </span>
                  <span
                    className={cn(
                      'font-mono text-[10px] tracking-[0.14em] uppercase',
                      STATUS_TONE[e.status],
                    )}
                  >
                    {e.status}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-muted-foreground">
                  <span>{clockTime(e.at)}</span>
                  <span aria-hidden>·</span>
                  <span>{shortAddress(e.user)}</span>
                  <span aria-hidden>·</span>
                  <span>
                    repaid {tokenAmount(e.debtToCover)} {e.debtSymbol}
                  </span>
                  <span aria-hidden>·</span>
                  <span
                    className={cn(
                      (e.realizedProfitUsd ?? e.expectedProfitUsd) > 0 &&
                        'text-signal-safe',
                    )}
                  >
                    {e.realizedProfitUsd !== null ? 'net' : 'est'}{' '}
                    {usd(e.realizedProfitUsd ?? e.expectedProfitUsd)}
                  </span>
                  {e.gasUsed && <><span aria-hidden>·</span><span>{e.gasUsed.toLocaleString()} gas</span></>}
                </div>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  {e.note}
                </p>
                {e.txHash && (
                  <p className="font-mono text-[10px] break-all text-primary">
                    {e.txHash}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="log-heading" className="flex flex-col gap-3">
        <h2
          id="log-heading"
          className="font-mono text-xs tracking-[0.16em] uppercase text-muted-foreground"
        >
          Engine log
        </h2>
        <ol
          aria-live="polite"
          className="flex max-h-96 flex-col gap-1.5 overflow-y-auto rounded-md border border-border bg-card p-3"
        >
          {snap.log.map((entry) => (
            <li
              key={entry.id}
              className="flex gap-2 font-mono text-[11px] leading-relaxed"
            >
              <span className="shrink-0 text-muted-foreground/70">
                {clockTime(entry.at)}
              </span>
              <span className="w-14 shrink-0 text-muted-foreground/70">
                {entry.scope}
              </span>
              <span className={LEVEL_TONE[entry.level]}>{entry.message}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  )
}
