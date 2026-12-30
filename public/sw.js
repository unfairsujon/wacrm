self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data ? event.data.text() : '' };
  }

  const title =
    typeof payload.title === 'string' ? payload.title : 'New customer message';
  const options = {
    body: typeof payload.body === 'string' ? payload.body : '',
    icon:
      typeof payload.icon === 'string' ? payload.icon : '/icons/pwa-192.png',
    badge:
      typeof payload.badge === 'string' ? payload.badge : '/icons/pwa-192.png',
    tag: typeof payload.tag === 'string' ? payload.tag : undefined,
    data: { url: typeof payload.url === 'string' ? payload.url : '/inbox' },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const target = new URL(
        event.notification.data?.url || '/inbox',
        self.location.origin
      );
      if (target.origin !== self.location.origin) return;

      const windows = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of windows) {
        await client.focus();
        await client.navigate(target.href);
        return;
      }
      await self.clients.openWindow(target.href);
    })()
  );
});
