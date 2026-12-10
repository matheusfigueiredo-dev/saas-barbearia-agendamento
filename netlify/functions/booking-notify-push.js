import webpush from 'web-push'
import {
  extractUuid,
  fetchBarbers,
  getDefaultLegacyBarber,
  getSupabaseConfig,
  resolveBarberFromInput,
  resolveSubscriptionBarberId,
} from '../lib/barberPush.js'

export const config = { path: '/api/booking-notify-push' }

const NAME_ALIASES = ['name', 'nome', 'customer_name', 'client_name', 'full_name']
const DATE_ALIASES = ['date', 'book_date', 'booking_date']
const TIME_ALIASES = ['time', 'book_time', 'booking_time']
const BARBER_ID_ALIASES = ['barber_id', 'barberId', 'barbeiro_id']
const BARBER_NAME_ALIASES = ['barber_name', 'barber', 'barbeiro']

function pick(row, candidates, fallback) {
  for (const c of candidates) {
    if (Object.prototype.hasOwnProperty.call(row, c) && row[c] != null && row[c] !== '') return row[c]
  }
  return fallback ? row[fallback] : undefined
}

function toHHmm(v) {
  const t = String(v || '').trim()
  if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(t)) {
    const [h, m] = t.split(':')
    return `${String(h).padStart(2, '0')}:${m}`
  }
  if (/^\d{4}$/.test(t)) return `${t.slice(0, 2)}:${t.slice(2)}`
  if (/^\d{1,2}$/.test(t)) return `${String(Number(t)).padStart(2, '0')}:00`
  return t || '00:00'
}

function toDateBr(value) {
  const s = String(value || '')
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[3]}/${m[2]}/${m[1]}`
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) return s
  return s
}

function extractRecord(payload) {
  if (payload?.record) return payload.record
  if (payload?.new) return payload.new
  if (payload?.data?.new) return payload.data.new
  if (payload?.event?.record) return payload.event.record
  return null
}

async function fetchSubscriptions(url, key) {
  const headers = { apikey: key, Authorization: `Bearer ${key}` }
  let res = await fetch(
    `${url}/rest/v1/push_subscriptions?enabled=eq.true&select=endpoint,subscription,label,barber_id`,
    { headers }
  )
  if (!res.ok && res.status === 400) {
    const errText = await res.text().catch(() => '')
    if (/barber_id/i.test(errText)) {
      res = await fetch(
        `${url}/rest/v1/push_subscriptions?enabled=eq.true&select=endpoint,subscription,label`,
        { headers }
      )
    } else {
      throw new Error(`Supabase list error: ${res.status} ${errText}`)
    }
  }
  if (!res.ok) throw new Error(`Supabase list error: ${res.status}`)
  return res.json()
}

async function deleteSubscription(url, key, endpoint) {
  await fetch(
    `${url}/rest/v1/push_subscriptions?endpoint=eq.${encodeURIComponent(endpoint)}`,
    { method: 'DELETE', headers: { apikey: key, Authorization: `Bearer ${key}` } }
  )
}

export default async (req) => {
  if (req.method !== 'POST') return new Response('Method Not Allowed', { status: 405 })

  const secret = process.env.SHARED_WEBHOOK_SECRET || ''
  if (secret) {
    const got = req.headers.get('x-webhook-secret') || req.headers.get('X-Webhook-Secret')
    if (got !== secret) return new Response('Unauthorized', { status: 401 })
  }

  const pub = process.env.VAPID_PUBLIC_KEY
  const priv = process.env.VAPID_PRIVATE_KEY
  const subject = process.env.VAPID_SUBJECT || 'mailto:admin@example.com'
  if (!pub || !priv) return new Response('Missing VAPID keys', { status: 500 })
  webpush.setVapidDetails(subject, pub, priv)

  const { url, key } = getSupabaseConfig()
  if (!url || !key) return new Response('Missing Supabase env', { status: 500 })

  let body
  try {
    body = await req.json()
  } catch {
    return new Response('Invalid JSON', { status: 400 })
  }

  const row = extractRecord(body)
  if (!row) return new Response('No record', { status: 400 })

  const name = String(pick(row, NAME_ALIASES, NAME_ALIASES[0]) || 'Cliente').trim()
  const date = toDateBr(pick(row, DATE_ALIASES, DATE_ALIASES[0]))
  const time = toHHmm(pick(row, TIME_ALIASES, TIME_ALIASES[0]))

  const rawBarberId = pick(row, BARBER_ID_ALIASES)
  const rawBarberName = pick(row, BARBER_NAME_ALIASES)
  const barbers = await fetchBarbers(url, key)

  let targetBarber = resolveBarberFromInput(
    { barberId: rawBarberId, barberName: rawBarberName },
    barbers
  )
  let targetBarberId = targetBarber?.id || extractUuid(rawBarberId) || null

  // Compatibilidade com agendamentos legados sem barber_id: direciona ao barbeiro padrão (Lucas)
  if (!targetBarberId && !rawBarberId && !rawBarberName) {
    targetBarber = getDefaultLegacyBarber(barbers)
    targetBarberId = targetBarber?.id || null
  }

  const barberFirstName = targetBarber?.displayName
    ? targetBarber.displayName.split(/\s+/)[0]
    : ''

  const payload = JSON.stringify({
    title: barberFirstName ? `Novo agendamento (${barberFirstName})` : 'Novo agendamento',
    body: `${name}\n${date} às ${time}`,
    tag: `booking-${targetBarber?.slug || targetBarberId || 'all'}`,
    icon: '/notify/logo-192.png',
    badge: '/notify/badge-72.png',
    barberId: targetBarberId,
    barberSlug: targetBarber?.slug || null,
  })

  let subs
  try {
    subs = await fetchSubscriptions(url, key)
  } catch (e) {
    return new Response(String(e?.message || e), { status: 502 })
  }

  const targetSubs = targetBarberId
    ? subs.filter((s) => resolveSubscriptionBarberId(s, barbers) === targetBarberId)
    : subs

  let ok = 0
  let fail = 0
  await Promise.all(
    targetSubs.map(async (s) => {
      try {
        await webpush.sendNotification(s.subscription, payload)
        ok++
      } catch (e) {
        fail++
        if (e?.statusCode === 404 || e?.statusCode === 410) {
          try {
            await deleteSubscription(url, key, s.endpoint)
          } catch {}
        }
      }
    })
  )

  return new Response(
    JSON.stringify({
      sent: ok,
      failed: fail,
      matchedSubscriptions: targetSubs.length,
      barberId: targetBarberId,
      barberSlug: targetBarber?.slug || null,
    }),
    { status: 200, headers: { 'content-type': 'application/json' } }
  )
}
