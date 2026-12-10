import {
  buildSubscriptionLabel,
  extractUuid,
  fetchBarbers,
  getDefaultLegacyBarber,
  getSupabaseConfig,
  isLegacyLabel,
  normalizeText,
  resolveBarberFromInput,
} from '../lib/barberPush.js'

export const config = { path: '/api/push-register' }

const allowOrigin = '*' // ajuste para o seu domínio se quiser restringir

function corsHeaders(extra = {}) {
  return {
    'access-control-allow-origin': allowOrigin,
    'access-control-allow-methods': 'GET,POST,OPTIONS',
    'access-control-allow-headers': 'content-type',
    ...extra,
  }
}

async function upsertSubscription(url, key, record) {
  const res = await fetch(`${url}/rest/v1/push_subscriptions`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'content-type': 'application/json',
      Prefer: 'resolution=merge-duplicates',
    },
    body: JSON.stringify([record]),
  })
  return res
}

export default async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders() })
  if (req.method !== 'POST') return new Response('Method Not Allowed', { status: 405, headers: corsHeaders() })

  const { url, key } = getSupabaseConfig()
  if (!url || !key) return new Response('Missing Supabase env', { status: 500, headers: corsHeaders() })

  let body
  try {
    body = await req.json()
  } catch {
    return new Response('Invalid JSON', { status: 400, headers: corsHeaders() })
  }

  const { subscription, label, barberId, barber_id, barberSlug, barber } = body || {}
  if (!subscription || !subscription.endpoint) {
    return new Response('Missing subscription', { status: 400, headers: corsHeaders() })
  }

  const barbers = await fetchBarbers(url, key)
  const explicitInput = {
    barberId: barberId || barber_id || '',
    barberSlug: barberSlug || barber || '',
    label: label || '',
  }

  let resolvedBarber = resolveBarberFromInput(explicitInput, barbers)
  const hasExplicitBarberParam = Boolean(
    String(explicitInput.barberId || '').trim() ||
    String(explicitInput.barberSlug || '').trim() ||
    (label && !isLegacyLabel(label))
  )

  if (!resolvedBarber && !hasExplicitBarberParam) {
    resolvedBarber = getDefaultLegacyBarber(barbers)
  }

  const resolvedBarberId = resolvedBarber?.id || extractUuid(explicitInput.barberId) || null
  let canonicalLabel = label || 'barbeiro'
  if (resolvedBarber) {
    canonicalLabel = buildSubscriptionLabel(resolvedBarber)
  } else if (resolvedBarberId) {
    const slug = normalizeText(explicitInput.barberSlug) || 'barbeiro'
    canonicalLabel = `barber:${slug}:${resolvedBarberId}`
  } else if (explicitInput.barberSlug) {
    canonicalLabel = `barber:${normalizeText(explicitInput.barberSlug)}`
  }

  const baseRecord = {
    endpoint: subscription.endpoint,
    subscription,
    label: canonicalLabel,
    enabled: true,
  }

  try {
    // Tenta salvar também em barber_id (se a coluna existir no Supabase); caso contrário, salva apenas com label
    const recordWithBarberId = resolvedBarberId ? { ...baseRecord, barber_id: resolvedBarberId } : baseRecord
    let res = await upsertSubscription(url, key, recordWithBarberId)

    if (!res.ok && resolvedBarberId) {
      const errText = await res.text().catch(() => '')
      if (res.status === 400 && /barber_id/i.test(errText)) {
        res = await upsertSubscription(url, key, baseRecord)
      } else {
        return new Response(`Supabase insert error: ${res.status} ${errText}`, {
          status: 502,
          headers: corsHeaders(),
        })
      }
    }

    if (!res.ok) {
      const t = await res.text().catch(() => '')
      return new Response(`Supabase insert error: ${res.status} ${t}`, {
        status: 502,
        headers: corsHeaders(),
      })
    }
  } catch (e) {
    return new Response(`Fetch error: ${e?.message || e}`, { status: 502, headers: corsHeaders() })
  }

  return new Response(
    JSON.stringify({
      ok: true,
      barberId: resolvedBarberId,
      barberSlug: resolvedBarber?.slug || normalizeText(explicitInput.barberSlug) || null,
      barberName: resolvedBarber?.displayName || null,
      label: canonicalLabel,
    }),
    { status: 200, headers: corsHeaders({ 'content-type': 'application/json' }) }
  )
}
