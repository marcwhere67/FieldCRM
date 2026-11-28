/* FieldCRM service worker — Web Push notifications only.
 * Deliberately minimal: no offline caching (the app is online-first), just
 * push display + click-to-open. Registered by src/lib/push-client.ts. */

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { title: 'FieldCRM', body: event.data ? event.data.text() : '' }
  }

  const title = data.title || 'New lead'
  const options = {
    body: data.body || 'A new enquiry just came through.',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: data.tag || 'fieldcrm-lead',
    data: { url: data.url || '/pipeline' },
    requireInteraction: false,
  }

  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = (event.notification.data && event.notification.data.url) || '/pipeline'

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      // Focus an existing tab if the app is already open; else open a new one.
      for (const client of clients) {
        if ('focus' in client) {
          client.navigate(target).catch(() => {})
          return client.focus()
        }
      }
      return self.clients.openWindow(target)
    })
  )
})
