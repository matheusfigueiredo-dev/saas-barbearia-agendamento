async function getVapidPublicKey() {
  const r = await fetch('/api/push-vapid-public', { method: 'GET' })
  if (!r.ok) throw new Error('Falha ao buscar VAPID public key')
  const j = await r.json()
  return j.key
}

async function fetchBarbersList() {
  try {
    const r = await fetch('/api/push-barbers', { method: 'GET' })
    if (!r.ok) return []
    const j = await r.json()
    return Array.isArray(j?.barbers) ? j.barbers : []
  } catch {
    return []
  }
}

function normalizeSlug(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = atob(base64)
  const outputArray = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i)
  }
  return outputArray
}

function detectIOS() {
  const ua = navigator.userAgent || ''
  return /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

function detectStandalone() {
  return (
    window.matchMedia?.('(display-mode: standalone)')?.matches === true ||
    window.navigator.standalone === true
  )
}

function getFallbackBarbers() {
  return [
    { id: '', slug: 'lucas', displayName: 'Lucas Dantas' },
    { id: '', slug: 'victor', displayName: 'Victor Emanuel' },
  ]
}

async function init() {
  const statusEl = document.getElementById('status')
  const hintEl = document.getElementById('hint')
  const btn = document.getElementById('btn-enable')
  const selectEl = document.getElementById('barber-select')
  const iosGuideEl = document.getElementById('ios-install-guide')
  const barberBadgeEl = document.getElementById('barber-badge')

  const lockedSlug = normalizeSlug(document.body?.dataset?.barberSlug || '')
  const lockedName = String(document.body?.dataset?.barberName || '').trim()
  const querySlug = normalizeSlug(new URLSearchParams(window.location.search).get('barber') || '')

  const remoteBarbers = await fetchBarbersList()
  const barbers = remoteBarbers.length > 0 ? remoteBarbers : getFallbackBarbers()

  let selectedBarber = null
  const preferredSlug = lockedSlug || querySlug
  if (preferredSlug) {
    selectedBarber =
      barbers.find(
        (b) => normalizeSlug(b.slug) === preferredSlug || normalizeSlug(b.displayName).includes(preferredSlug)
      ) || { id: '', slug: preferredSlug, displayName: lockedName || preferredSlug }
  } else {
    selectedBarber = barbers[0] || getFallbackBarbers()[0]
  }

  if (barberBadgeEl && selectedBarber) {
    barberBadgeEl.textContent = selectedBarber.displayName
  }

  if (selectEl) {
    selectEl.innerHTML = ''
    for (const b of barbers) {
      const opt = document.createElement('option')
      opt.value = b.slug
      opt.textContent = b.displayName
      if (selectedBarber && normalizeSlug(b.slug) === normalizeSlug(selectedBarber.slug)) {
        opt.selected = true
      }
      selectEl.appendChild(opt)
    }
    selectEl.addEventListener('change', () => {
      const slug = normalizeSlug(selectEl.value)
      const found = barbers.find((b) => normalizeSlug(b.slug) === slug)
      if (found) selectedBarber = found
      if (barberBadgeEl && selectedBarber) barberBadgeEl.textContent = selectedBarber.displayName
      if (btn && selectedBarber) {
        btn.textContent = `Ativar notificações (${selectedBarber.displayName.split(' ')[0]})`
      }
    })
  }

  if (btn && selectedBarber) {
    btn.textContent = `Ativar notificações (${selectedBarber.displayName.split(' ')[0]})`
  }

  const isIOS = detectIOS()
  const isStandalone = detectStandalone()

  if (iosGuideEl && isIOS && !isStandalone) {
    iosGuideEl.hidden = false
  }

  if (!('serviceWorker' in navigator) || !('PushManager' in window) || typeof Notification === 'undefined') {
    if (isIOS && !isStandalone) {
      statusEl.textContent =
        'No iPhone, adicione esta página à Tela de Início pelo Safari e abra pelo ícone criado para ativar.'
    } else {
      statusEl.textContent = 'Seu navegador não suporta notificações push.'
    }
    return
  }

  if (Notification.permission === 'denied') {
    statusEl.textContent =
      'Permissão de notificação bloqueada. Libere em Ajustes → Notificações no seu celular.'
    return
  }

  statusEl.textContent = 'Registrando service worker…'
  const swUrl = document.body?.dataset?.swUrl || './sw.js'
  const reg = await navigator.serviceWorker.register(swUrl)
  await navigator.serviceWorker.ready

  const existingSub = await reg.pushManager.getSubscription().catch(() => null)
  btn.disabled = false

  if (existingSub && Notification.permission === 'granted') {
    statusEl.textContent = 'Dispositivo pronto. Toque abaixo para confirmar ou atualizar a ativação.'
  } else {
    statusEl.textContent = 'Pronto para ativar.'
  }

  btn.addEventListener('click', async () => {
    if (!selectedBarber) {
      statusEl.textContent = 'Selecione um barbeiro primeiro.'
      return
    }

    btn.disabled = true
    hintEl.textContent = ''
    try {
      if (Notification.permission !== 'granted') {
        const result = await Notification.requestPermission()
        if (result !== 'granted') {
          statusEl.textContent = 'Permissão negada. Aceite as notificações para receber avisos.'
          btn.disabled = false
          return
        }
      }

      statusEl.textContent = 'Gerando inscrição…'
      let sub = await reg.pushManager.getSubscription()
      if (!sub) {
        const vapid = await getVapidPublicKey()
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapid),
        })
      }

      statusEl.textContent = `Salvando notificações para ${selectedBarber.displayName}…`
      const res = await fetch('/api/push-register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          subscription: sub,
          barberId: selectedBarber.id || undefined,
          barberSlug: selectedBarber.slug,
          label: selectedBarber.id
            ? `barber:${selectedBarber.slug}:${selectedBarber.id}`
            : `barber:${selectedBarber.slug}`,
        }),
      })

      if (!res.ok) {
        const errText = await res.text().catch(() => '')
        throw new Error(errText || 'Falha ao registrar inscrição')
      }

      const data = await res.json().catch(() => ({}))
      const confirmedName = data?.barberName || selectedBarber.displayName
      statusEl.textContent = `Notificações ativadas para ${confirmedName}!`
      hintEl.textContent = `Pronto! Este aparelho receberá somente os avisos de novos agendamentos de ${confirmedName}. Pode fechar esta página.`
      btn.disabled = false
      btn.textContent = `Atualizar ativação (${confirmedName.split(' ')[0]})`
    } catch (e) {
      console.error(e)
      statusEl.textContent = 'Erro ao ativar. Tente novamente ou verifique a conexão.'
      btn.disabled = false
    }
  })
}

init().catch((e) => {
  console.error(e)
  const statusEl = document.getElementById('status')
  if (statusEl) statusEl.textContent = 'Falha ao iniciar.'
})
