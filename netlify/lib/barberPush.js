const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

export function getSupabaseConfig() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || ''
  const key =
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ''
  return { url: url.replace(/\/+$/, ''), key }
}

export function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

export function extractBarberSlug(displayName) {
  const norm = normalizeText(displayName)
  if (!norm) return ''
  const firstToken = norm.split(/\s+/)[0] || norm
  return firstToken.replace(/[^a-z0-9_-]/g, '')
}

export function extractUuid(value) {
  const match = String(value || '').match(UUID_RE)
  return match ? match[0].toLowerCase() : ''
}

function getEnvFallbackBarbers() {
  const lucasId = String(process.env.LUCAS_BARBER_ID || process.env.VITE_LUCAS_BARBER_ID || '').trim().toLowerCase()
  const victorId = String(process.env.VICTOR_BARBER_ID || process.env.VITE_VICTOR_BARBER_ID || '').trim().toLowerCase()
  const list = []
  if (lucasId) {
    list.push({
      id: lucasId,
      displayName: 'Lucas Dantas',
      slug: 'lucas',
      photoUrl: process.env.VITE_LUCAS_BARBER_PHOTO || null,
      sortOrder: 1,
      active: true,
    })
  }
  if (victorId) {
    list.push({
      id: victorId,
      displayName: 'Victor Emanuel',
      slug: 'victor',
      photoUrl: process.env.VITE_VICTOR_BARBER_PHOTO || null,
      sortOrder: 2,
      active: true,
    })
  }
  return list
}

export async function fetchBarbers(url, key) {
  if (!url || !key) return getEnvFallbackBarbers()
  try {
    const res = await fetch(
      `${url}/rest/v1/barbers?select=id,display_name,photo_url,sort_order,active&order=sort_order.asc,display_name.asc`,
      { headers: { apikey: key, Authorization: `Bearer ${key}` } }
    )
    if (!res.ok) return getEnvFallbackBarbers()
    const rows = await res.json()
    if (!Array.isArray(rows) || rows.length === 0) return getEnvFallbackBarbers()
    return rows.map((row, idx) => {
      const displayName = String(row.display_name || row.displayName || 'Barbeiro').trim()
      return {
        id: String(row.id || '').trim().toLowerCase(),
        displayName,
        slug: extractBarberSlug(displayName),
        photoUrl: row.photo_url || row.photoUrl || null,
        sortOrder: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : idx + 1,
        active: row.active !== false,
      }
    }).filter((b) => Boolean(b.id))
  } catch {
    return getEnvFallbackBarbers()
  }
}

export function getDefaultLegacyBarber(barbers) {
  if (!Array.isArray(barbers) || barbers.length === 0) return null
  const lucas = barbers.find(
    (b) => b.slug === 'lucas' || normalizeText(b.displayName).includes('lucas')
  )
  return lucas || barbers[0]
}

export function isLegacyLabel(label) {
  const norm = normalizeText(label)
  return !norm || norm === 'barbeiro' || norm === 'barber' || norm === 'default' || norm === 'admin'
}

export function resolveBarberFromInput(input, barbers) {
  const list = Array.isArray(barbers) ? barbers : []
  const rawId = String(input?.barberId || input?.barber_id || '').trim().toLowerCase()
  const rawSlug = normalizeText(input?.barberSlug || input?.barber || input?.barberName || '')
  const rawLabel = String(input?.label || '').trim()

  // 1) Exact UUID match (from barberId or embedded inside label)
  const candidateUuid = extractUuid(rawId) || extractUuid(rawLabel)
  if (candidateUuid) {
    const byId = list.find((b) => b.id === candidateUuid)
    if (byId) return byId
  }

  // 2) Slug / displayName match from explicit barberSlug/barberName
  if (rawSlug) {
    const bySlug = list.find(
      (b) =>
        b.slug === rawSlug ||
        normalizeText(b.displayName) === rawSlug ||
        normalizeText(b.displayName).includes(rawSlug)
    )
    if (bySlug) return bySlug
  }

  // 3) Match from structured or textual label (e.g. "barber:victor:uuid", "victor", "lucas")
  const normLabel = normalizeText(rawLabel)
  if (normLabel && !isLegacyLabel(normLabel)) {
    const tokens = normLabel.split(/[^a-z0-9]+/).filter(Boolean)
    const byLabel = list.find((b) => {
      if (!b.slug) return false
      return (
        normLabel === b.slug ||
        normLabel === normalizeText(b.displayName) ||
        tokens.includes(b.slug)
      )
    })
    if (byLabel) return byLabel
  }

  return null
}

export function buildSubscriptionLabel(barber) {
  if (!barber?.id) return 'barbeiro'
  const slug = barber.slug || extractBarberSlug(barber.displayName) || 'barbeiro'
  return `barber:${slug}:${barber.id}`
}

export function resolveSubscriptionBarberId(sub, barbers) {
  const list = Array.isArray(barbers) ? barbers : []
  const directId = extractUuid(sub?.barber_id || sub?.barberId)
  if (directId) return directId

  const labelUuid = extractUuid(sub?.label)
  if (labelUuid) return labelUuid

  const matched = resolveBarberFromInput({ label: sub?.label }, list)
  if (matched?.id) return matched.id

  // Backwards compatibility: existing Lucas subscriptions saved with label="barbeiro"
  if (isLegacyLabel(sub?.label)) {
    return getDefaultLegacyBarber(list)?.id || null
  }

  return null
}
