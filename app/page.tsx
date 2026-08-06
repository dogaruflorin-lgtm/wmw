import { LiquidationTerminal } from '@/components/liquidation-terminal'
import { snapshot } from '@/lib/bot/engine'

export const dynamic = 'force-dynamic'

export default function Page() {
  return <LiquidationTerminal initial={snapshot()} />
}
