/* eslint-disable no-restricted-globals */
/** Web Push — Vite `public/` → үндсэн замд `/sw.js` гэж ачаалагдана. */

self.addEventListener('push', (event) => {
  let payload = { title: 'Мэдэгдэл', body: '', tag: 'nulmis', data: {} }
  try {
    const text = event.data?.text?.()
    if (text) {
      const parsed = JSON.parse(text)
      payload = {
        title: typeof parsed.title === 'string' ? parsed.title : payload.title,
        body: typeof parsed.body === 'string' ? parsed.body : '',
        tag: typeof parsed.tag === 'string' ? parsed.tag : payload.tag,
        data: parsed.data && typeof parsed.data === 'object' ? parsed.data : {},
      }
    }
  } catch {
    // ignore
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body || undefined,
      tag: payload.tag,
      data: payload.data,
      icon: '/favicon.svg',
      badge: '/favicon.svg',
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const raw = event.notification?.data
  const path = typeof raw?.url === 'string' && raw.url.length > 0 ? raw.url : '/chat'
  const url = new URL(path, self.location.origin).href

  event.waitUntil(
    (async () => {
      const allClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const client of allClients) {
        if (typeof client.url === 'string' && client.url.startsWith(self.location.origin)) {
          try {
            if (typeof client.navigate === 'function') {
              await client.navigate(path)
            }
          } catch {
            // ignore
          }
          if ('focus' in client) return client.focus()
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(url)
      return undefined
    })(),
  )
})
