import { reset, setRunning, updateConfig } from '@/lib/bot/engine'
import type { BotConfig } from '@/lib/aave/types'

export const dynamic = 'force-dynamic'

const NUMERIC_KEYS = [
  'minProfitUsd',
  'minRoi',
  'gasPriceGwei',
  'gasLimit',
  'watchThreshold',
  'intervalMs',
  'indexRefreshEvery',
  'chainId',
] as const

export async function POST(request: Request) {
  const body = (await request.json()) as Record<string, unknown>

  if (body.action === 'reset') return Response.json(reset())
  if (body.action === 'start') return Response.json(setRunning(true))
  if (body.action === 'stop') return Response.json(setRunning(false))

  const patch: Partial<BotConfig> = {}

  if (body.mode === 'shadow' || body.mode === 'armed') patch.mode = body.mode
  if (typeof body.useFlashLoan === 'boolean') patch.useFlashLoan = body.useFlashLoan

  for (const key of NUMERIC_KEYS) {
    const value = body[key]
    if (typeof value === 'number' && Number.isFinite(value)) {
      patch[key] = value
    }
  }

  return Response.json(updateConfig(patch))
}
