import { tick } from '@/lib/bot/engine'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST() {
  try {
    const snap = await tick()
    return Response.json(snap)
  } catch (err) {
    return Response.json(
      { error: (err as Error).message },
      { status: 500 },
    )
  }
}
