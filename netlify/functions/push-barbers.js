import { fetchBarbers, getSupabaseConfig } from '../lib/barberPush.js'

export const config = { path: '/api/push-barbers' }

function corsHeaders() {
  return {
    'content-type': 'application/json',
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,OPTIONS',
    'access-control-allow-headers': 'content-type',
  }
}

export default async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders() })
  if (req.method !== 'GET') return new Response('Method Not Allowed', { status: 405, headers: corsHeaders() })

  const { url, key } = getSupabaseConfig()
  const barbers = (await fetchBarbers(url, key))
    .filter((b) => b.active !== false)
    .map((b) => ({
      id: b.id,
      displayName: b.displayName,
      slug: b.slug,
      photoUrl: b.photoUrl,
    }))

  return new Response(JSON.stringify({ barbers }), {
    status: 200,
    headers: corsHeaders(),
  })
}
