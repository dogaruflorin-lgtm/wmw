'use client'

import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import type { BotConfig, BotSnapshot } from '@/lib/aave/types'
import { pct, usd } from '@/lib/format'

export function ControlPanel({
  snap,
  onChange,
}: {
  snap: BotSnapshot
  onChange: (patch: Partial<BotConfig>) => void
}) {
  const c = snap.config

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="params-heading" className="flex flex-col gap-5">
        <h2
          id="params-heading"
          className="font-mono text-xs tracking-[0.16em] uppercase text-muted-foreground"
        >
          Strategy parameters
        </h2>

        <Knob
          id="minProfit"
          label="Min net profit"
          value={usd(c.minProfitUsd)}
          min={0}
          max={2000}
          step={5}
          current={c.minProfitUsd}
          onCommit={(v) => onChange({ minProfitUsd: v })}
          hint="Opportunities below this are logged but never taken."
        />

        <Knob
          id="minRoi"
          label="Min ROI"
          value={pct(c.minRoi)}
          min={0}
          max={0.05}
          step={0.001}
          current={c.minRoi}
          onCommit={(v) => onChange({ minRoi: v })}
          hint="Profit as a share of capital deployed per liquidation."
        />

        <Knob
          id="gasPrice"
          label="Gas price"
          value={`${c.gasPriceGwei} gwei`}
          min={1}
          max={200}
          step={1}
          current={c.gasPriceGwei}
          onCommit={(v) => onChange({ gasPriceGwei: v })}
          hint={`At ${c.gasLimit.toLocaleString()} gas that is ${usd(
            c.gasLimit * c.gasPriceGwei * 1e-9 * snap.stats.ethPriceUsd,
          )} per attempt.`}
        />

        <Knob
          id="interval"
          label="Scan interval"
          value={`${(c.intervalMs / 1000).toFixed(1)}s`}
          min={1000}
          max={15000}
          step={500}
          current={c.intervalMs}
          onCommit={(v) => onChange({ intervalMs: v })}
          hint="How often the indexer re-scores every tracked account."
        />

        <div className="flex items-start justify-between gap-4 border-t border-border pt-4">
          <div className="flex flex-col gap-1">
            <Label
              htmlFor="flashloan"
              className="font-mono text-xs tracking-wide uppercase"
            >
              Flash loan funding
            </Label>
            <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">
              Source the debt asset from Aave&apos;s flashLoanSimple instead of
              holding inventory. Costs 5 bps of the repayment.
            </p>
          </div>
          <Switch
            id="flashloan"
            checked={c.useFlashLoan}
            onCheckedChange={(v) => onChange({ useFlashLoan: v })}
          />
        </div>
      </section>

      <section aria-labelledby="oracle-heading" className="flex flex-col gap-3">
        <h2
          id="oracle-heading"
          className="font-mono text-xs tracking-[0.16em] uppercase text-muted-foreground"
        >
          Reserve configuration
        </h2>
        <div className="overflow-x-auto rounded-md border border-border bg-card">
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-border">
                {['Asset', 'Price', 'LT', 'Bonus', 'Fee'].map((h) => (
                  <th
                    key={h}
                    scope="col"
                    className="px-3 py-2 text-left font-mono text-[10px] tracking-[0.12em] uppercase text-muted-foreground"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {snap.reserves.map((r) => (
                <tr key={r.symbol} className="border-b border-border last:border-0">
                  <td className="px-3 py-2 font-mono text-xs">{r.symbol}</td>
                  <td className="px-3 py-2 font-mono text-xs">
                    {usd(r.priceUsd)}
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-muted-foreground">
                    {(r.liquidationThreshold * 100).toFixed(1)}%
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-primary">
                    {((r.liquidationBonus - 1) * 100).toFixed(2)}%
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-muted-foreground">
                    {(r.liquidationProtocolFee * 100).toFixed(0)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

function Knob({
  id,
  label,
  value,
  min,
  max,
  step,
  current,
  onCommit,
  hint,
}: {
  id: string
  label: string
  value: string
  min: number
  max: number
  step: number
  current: number
  onCommit: (value: number) => void
  hint: string
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <Label
          htmlFor={id}
          className="font-mono text-xs tracking-wide uppercase"
        >
          {label}
        </Label>
        <span className="font-mono text-xs text-primary">{value}</span>
      </div>
      <Slider
        id={id}
        min={min}
        max={max}
        step={step}
        value={[current]}
        onValueChange={(v) => onCommit(Array.isArray(v) ? v[0] : v)}
      />
      <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>
    </div>
  )
}
