import { snapshot } from '@/lib/bot/engine'

export const dynamic = 'force-dynamic'

export async function GET() {
  return Response.json(snapshot())
}
