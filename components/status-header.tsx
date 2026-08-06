'use client'

import { CircleStop, KeyRound, Play, RotateCcw, Zap } from 'lucide-react'

import { Button } from '@/components/ui/button'
import type { BotSnapshot } from '@/lib/aave/types'
import { clockTime, shortAddress, usd } from '@/lib/format'
import { cn } from '@/lib/utils'

export function StatusHeader({
  snap,
  onStart,
  onStop,
  onReset,
  onToggleArm,
  busy,
}: {
  snap: BotSnapshot
  onStart: () => void
  onStop: () => void
  onReset: () => void
  onToggleArm: (armed: boolean) => void
  busy: boolean
}) {
  const armed = snap.config.mode === 'armed'
  // Armed only means real transactions when a signer AND an RPC actually exist.
  const canBroadcast = snap.wallet.configured && snap.wallet.rpcConfigured
  const modeLabel = !armed
    ? 'Shadow — simulate only'
    : canBroadcast
      ? 'Armed — broadcasting'
      : 'Armed — no signer, still simulating'

  return (
    <header className="relative overflow-hidden border-b border-border">
      <div className="bg-blueprint pointer-events-none absolute inset-0 opacity-30" />

      <div className="relative flex flex-col gap-4 px-4 py-5 md:px-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  'size-1.5 rounded-full',
                  snap.running ? 'bg-signal-safe' : 'bg-muted-foreground',
                )}
              />
              <h1 className="font-mono text-sm tracking-[0.18em] uppercase">
                Liquidation Engine
              </h1>
            </div>
            <p className="font-mono text-xs text-muted-foreground">
              Aave v3 · {snap.chain.name} · pool {shortAddress(snap.chain.pool)}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={snap.running ? onStop : onStart}
              disabled={busy}
              className="font-mono text-xs"
            >
              {snap.running ? (
                <>
                  <CircleStop className="size-3.5" /> Halt
                </>
              ) : (
                <>
                  <Play className="size-3.5" /> Scan
                </>
              )}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={onReset}
              disabled={busy}
              aria-label="Reset engine state"
            >
              <RotateCcw className="size-3.5" />
            </Button>
          </div>
        </div>

        {/* Arm / disarm — the only control that can spend real money. */}
        <div
          className={cn(
            'flex flex-col gap-3 rounded-md border px-3 py-3 transition-colors sm:flex-row sm:items-center sm:justify-between',
            !armed
              ? 'border-border bg-card'
              : canBroadcast
                ? 'border-signal-danger/60 bg-signal-danger/10'
                : 'border-primary/55 bg-primary/10',
          )}
        >
          <div className="flex items-start gap-2.5">
            {armed ? (
              <Zap
                className={cn(
                  'mt-0.5 size-4 shrink-0',
                  canBroadcast ? 'text-signal-danger' : 'text-primary',
                )}
              />
            ) : (
              <KeyRound className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            )}
            <div className="flex flex-col gap-0.5">
              <p className="font-mono text-xs tracking-wide uppercase">
                {modeLabel}
              </p>
              <p className="max-w-prose text-xs leading-relaxed text-muted-foreground">
                {snap.wallet.note}
                {snap.wallet.address ? ` Signer ${shortAddress(snap.wallet.address)}.` : ''}
              </p>
            </div>
          </div>

          <Button
            size="sm"
            variant={armed ? 'destructive' : 'default'}
            onClick={() => onToggleArm(!armed)}
            disabled={busy}
            className="font-mono text-xs shrink-0"
          >
            {armed ? 'Disarm' : 'Arm engine'}
          </Button>
        </div>

        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
          <Metric label="Tick" value={String(snap.stats.ticks)} />
          <Metric
            label="Liquidatable"
            value={String(snap.stats.liquidatableNow)}
            tone={snap.stats.liquidatableNow > 0 ? 'warn' : undefined}
          />
          <Metric
            label="Net captured"
            value={usd(snap.stats.totalProfitUsd, { compact: true })}
            tone={snap.stats.totalProfitUsd > 0 ? 'safe' : undefined}
          />
          <Metric
            label="Last scan"
            value={
              snap.stats.lastTickAt
                ? `${clockTime(snap.stats.lastTickAt)} · ${snap.stats.lastTickMs}ms`
                : 'never'
            }
          />
        </dl>
      </div>
    </header>
  )
}

function Metric({
  label,
  value,
  tone,
}: {
  label: string
  value: string
  tone?: 'warn' | 'safe'
}) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="font-mono text-[10px] tracking-[0.14em] uppercase text-muted-foreground">
        {label}
      </dt>
      <dd
        className={cn(
          'font-mono text-sm',
          tone === 'warn' && 'text-signal-warn',
          tone === 'safe' && 'text-signal-safe',
        )}
      >
        {value}
      </dd>
    </div>
  )
}
