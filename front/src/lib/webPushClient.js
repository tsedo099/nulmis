/**
 * Web Push (VAPID) — сервертэй ижил endpoint/keys-ийг илгээнэ.
 * Production HTTPS шаардлагатай; iOS нь ихэвчлэн PWA (Нүүр дэлгэцэнд нэмсэн) үед л push дэмжинэ.
 */

export function urlBase64ToUint8Array(base64url) {
  const padding = '='.repeat((4 - (base64url.length % 4)) % 4)
  const base64 = (base64url + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  const out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i)
  return out
}

export function isPushApiSupported() {
  return (
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    typeof Notification !== 'undefined'
  )
}

export async function getServiceWorkerRegistration() {
  if (!('serviceWorker' in navigator)) return null
  let reg = await navigator.serviceWorker.getRegistration('/')
  if (!reg) {
    reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
  }
  await navigator.serviceWorker.ready
  return reg
}

export async function getExistingPushSubscription() {
  const reg = await getServiceWorkerRegistration()
  if (!reg) return null
  return reg.pushManager.getSubscription()
}

/**
 * @returns {Promise<{ endpoint: string, keys: { p256dh: string, auth: string } }>}
 */
export async function createPushSubscription(publicKeyBase64Url) {
  if (!isPushApiSupported()) {
    throw new Error('PUSH_UNSUPPORTED')
  }
  const reg = await getServiceWorkerRegistration()
  if (!reg) throw new Error('SW_REGISTER_FAILED')

  const perm = await Notification.requestPermission()
  if (perm !== 'granted') throw new Error('NOTIFICATION_DENIED')

  const applicationServerKey = urlBase64ToUint8Array(publicKeyBase64Url)
  const existing = await reg.pushManager.getSubscription()
  if (existing) {
    try {
      await existing.unsubscribe()
    } catch {
      // ignore
    }
  }

  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey,
  })

  const json = sub.toJSON()
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    throw new Error('SUBSCRIPTION_INCOMPLETE')
  }

  return {
    endpoint: json.endpoint,
    keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
  }
}

/** Браузерын subscription болон серверийн мөрийг хоёуланг нь цэвэрлэнэ. */
export async function removeLocalPushSubscription() {
  if (!('serviceWorker' in navigator)) return null
  const reg = await navigator.serviceWorker.getRegistration('/')
  if (!reg) return null
  const sub = await reg.pushManager.getSubscription()
  const endpoint = sub?.endpoint ?? null
  if (sub) {
    try {
      await sub.unsubscribe()
    } catch {
      // ignore
    }
  }
  return endpoint
}
