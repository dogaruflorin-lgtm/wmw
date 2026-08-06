import { attempt, snapshot } from '@/lib/bot/engine'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

export async function POST(request: Request) {
  const { opportunityId } = (await request.json()) as {
    opportunityId?: string
  }

  if (!opportunityId) {
    return Response.json({ error: 'opportunityId is required' }, { status: 400 })
  }

  const execution = await attempt(opportunityId)
  return Response.json({ execution, snapshot: snapshot() })
}
