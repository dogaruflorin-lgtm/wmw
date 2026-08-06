'use client'

import { ArrowRight, Crosshair, Loader2 } from 'lucide-react'

import { HealthMeter } from '@/components/health-meter'
import { Button } from '@/components/ui/button'
import type { BotSnapshot, Opportunity } from '@/lib/aave/types'
import { hf, pct, shortAddress, tokenAmount, usd } from '@/lib/format'
import { cn } from '@/lib/utils'

export function OpportunityBook({
  snap,
  onExecute,
  pendingId,
}: {
  snap: BotSnapshot
  onExecute: (id: string) => void
  pendingId: string | null
}) {
  // Only label the action as on-chain when a signer and RPC actually exist;
  // otherwise the executor falls back to simulation and the copy must say so.
  const armed =
    snap.config.mode === 'armed' &&
    snap.wallet.configured &&
    snap.wallet.rpcConfigured

  return (
    <section aria-labelledby="book-heading" className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2
          id="book-heading"
          className="font-mono text-xs tracking-[0.16em] uppercase text-muted-foreground"
        >
          Opportunity book
        </h2>
        <p className="font-mono text-[10px] text-muted-foreground">
          {snap.stats.filteredOut} below floor
        </p>
      </div>

      {snap.opportunities.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-md border border-dashed border-border px-4 py-10 text-center">
          <Crosshair className="size-4 text-muted-foreground" />
          <p className="font-mono text-xs text-muted-foreground">
            No account is both underwater and profitable.
          </p>
          <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">
            Keep scanning — an oracle move is what creates the edge.
          </p>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {snap.opportunities.map((o, index) => (
            <OpportunityCard
              key={o.id}
              opportunity={o}
              rank={index + 1}
              armed={armed}
              pending={pendingId === o.id}
              disabled={pendingId !== null}
              onExecute={() => onExecute(o.id)}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

function OpportunityCard({
  opportunity: o,
  rank,
  armed,
  pending,
  disabled,
  onExecute,
}: {
  opportunity: Opportunity
  rank: number
  armed: boolean
  pending: boolean
  disabled: boolean
  onExecute: () => void
}) {
  return (
    <li
      className={cn(
        'relative overflow-hidden rounded-md border bg-card',
        rank === 1 ? 'border-primary/55' : 'border-border',
      )}
    >
      {pending && (
        <span className="absolute inset-x-0 top-0 h-px overflow-hidden">
          <span className="animate-sweep block h-px w-full bg-primary" />
        </span>
      )}

      <div className="flex flex-col gap-3 p-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-sm">
              <span className="text-signal-safe">{o.collateralSymbol}</span>
              <ArrowRight className="size-3 text-muted-foreground" />
              <span className="text-primary">{o.debtSymbol}</span>
            </div>
            <p className="font-mono text-[10px] text-muted-foreground">
              {shortAddress(o.user)} · HF {hf(o.healthFactor)} · close{' '}
              {pct(o.closeFactor, 0)}
              {o.collateralCapped ? ' · capped' : ''}
            </p>
          </div>

          <div className="flex flex-col items-end gap-0.5">
            <span
              className={cn(
                'font-mono text-base',
                o.netProfitUsd > 0 ? 'text-signal-safe' : 'text-signal-danger',
              )}
            >
              {o.netProfitUsd > 0 ? '+' : ''}
              {usd(o.netProfitUsd)}
            </span>
            <span className="font-mono text-[10px] text-muted-foreground">
              {pct(o.roi)} ROI
            </span>
          </div>
        </div>

        <HealthMeter healthFactor={o.healthFactor} />

        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 md:grid-cols-4">
          <Row
            label="Repay"
            value={`${tokenAmount(o.debtToCover)} ${o.debtSymbol}`}
            sub={usd(o.debtToCoverUsd, { compact: true })}
          />
          <Row
            label="Seize"
            value={`${tokenAmount(o.collateralReceived)} ${o.collateralSymbol}`}
            sub={usd(o.collateralReceivedUsd, { compact: true })}
          />
          <Row label="Gross bonus" value={usd(o.grossBonusUsd)} />
          <Row
            label="Costs"
            value={usd(o.gasCostUsd + o.flashLoanFeeUsd)}
            sub={`gas ${usd(o.gasCostUsd)} · fl ${usd(o.flashLoanFeeUsd)}`}
          />
        </dl>

        <Button
          size="sm"
          variant={armed ? 'destructive' : 'secondary'}
          onClick={onExecute}
          disabled={disabled}
          className="w-full font-mono text-xs md:w-56 md:self-end"
        >
          {pending ? (
            <>
              <Loader2 className="size-3.5 animate-spin" />
              {armed ? 'Broadcasting' : 'Simulating'}
            </>
          ) : armed ? (
            'Liquidate on-chain'
          ) : (
            'Dry-run liquidation'
          )}
        </Button>
      </div>
    </li>
  )
}

function Row({
  label,
  value,
  sub,
}: {
  label: string
  value: string
  sub?: string
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="font-mono text-[10px] tracking-[0.12em] uppercase text-muted-foreground">
        {label}
      </dt>
      <dd className="font-mono text-xs">{value}</dd>
      {sub && (
        <dd className="font-mono text-[10px] text-muted-foreground">{sub}</dd>
      )}
    </div>
  )
}
