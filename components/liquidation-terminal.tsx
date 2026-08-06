'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import useSWR from 'swr'

import { ControlPanel } from '@/components/control-panel'
import { EventLog } from '@/components/event-log'
import { OpportunityBook } from '@/components/opportunity-book'
import { RiskLadder } from '@/components/risk-ladder'
import { StatusHeader } from '@/components/status-header'
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs'
import type { BotConfig, BotSnapshot } from '@/lib/aave/types'

const fetcher = (url: string) => fetch(url).then((r) => r.json())

export function LiquidationTerminal({ initial }: { initial: BotSnapshot }) {
  const { data, mutate } = useSWR<BotSnapshot>('/api/bot/state', fetcher, {
    fallbackData: initial,
    revalidateOnFocus: false,
  })
  const snap = data ?? initial

  const [busy, setBusy] = useState(false)
  const [pendingId, setPendingId] = useState<string | null>(null)
  const tickInFlight = useRef(false)

  const post = useCallback(
    async (url: string, body?: unknown) => {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body ?? {}),
      })
      return res.json()
    },
    [],
  )

  /**
   * The scan loop lives on the client so the serverless engine stays stateless
   * between requests; each interval fires one /tick and folds the result back in.
   */
  useEffect(() => {
    if (!snap.running) return
    const id = setInterval(async () => {
      if (tickInFlight.current) return
      tickInFlight.current = true
      try {
        const next = await post('/api/bot/tick')
        if (!next.error) await mutate(next, { revalidate: false })
      } finally {
        tickInFlight.current = false
      }
    }, snap.config.intervalMs)
    return () => clearInterval(id)
  }, [snap.running, snap.config.intervalMs, post, mutate])

  const control = useCallback(
    async (body: Record<string, unknown>) => {
      setBusy(true)
      try {
        const next = await post('/api/bot/config', body)
        await mutate(next, { revalidate: false })
      } finally {
        setBusy(false)
      }
    },
    [post, mutate],
  )

  const changeConfig = useCallback(
    (patch: Partial<BotConfig>) => {
      // Optimistic so sliders stay responsive while the POST lands.
      mutate({ ...snap, config: { ...snap.config, ...patch } }, { revalidate: false })
      void post('/api/bot/config', patch).then((next) =>
        mutate(next, { revalidate: false }),
      )
    },
    [snap, post, mutate],
  )

  const execute = useCallback(
    async (opportunityId: string) => {
      setPendingId(opportunityId)
      try {
        const res = await post('/api/bot/execute', { opportunityId })
        if (res.snapshot) await mutate(res.snapshot, { revalidate: false })
      } finally {
        setPendingId(null)
      }
    },
    [post, mutate],
  )

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col">
      <StatusHeader
        snap={snap}
        busy={busy}
        onStart={() => control({ action: 'start' })}
        onStop={() => control({ action: 'stop' })}
        onReset={() => control({ action: 'reset' })}
        onToggleArm={(armed) => control({ mode: armed ? 'armed' : 'shadow' })}
      />

      <Tabs defaultValue="book" className="flex-1 px-4 py-5 md:px-6">
        <TabsList variant="line" className="w-full justify-start">
          <TabsTrigger value="book" className="font-mono text-xs">
            Book
            {snap.opportunities.length > 0 && (
              <span className="ml-1 text-primary">
                {snap.opportunities.length}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="risk" className="font-mono text-xs">
            Risk
          </TabsTrigger>
          <TabsTrigger value="log" className="font-mono text-xs">
            Log
          </TabsTrigger>
          <TabsTrigger value="config" className="font-mono text-xs">
            Config
          </TabsTrigger>
        </TabsList>

        <TabsContent value="book" className="pt-5">
          <OpportunityBook
            snap={snap}
            onExecute={execute}
            pendingId={pendingId}
          />
        </TabsContent>
        <TabsContent value="risk" className="pt-5">
          <RiskLadder risks={snap.risks} />
        </TabsContent>
        <TabsContent value="log" className="pt-5">
          <EventLog snap={snap} />
        </TabsContent>
        <TabsContent value="config" className="pt-5">
          <ControlPanel snap={snap} onChange={changeConfig} />
        </TabsContent>
      </Tabs>

      <footer className="border-t border-border px-4 py-4 md:px-6">
        <p className="font-mono text-[10px] leading-relaxed text-muted-foreground">
          Positions and oracle prices are simulated. Arming broadcasts real
          transactions against the live Aave v3 Pool using RPC_URL and
          LIQUIDATOR_PRIVATE_KEY — those calls cost real gas.
        </p>
      </footer>
    </main>
  )
}
