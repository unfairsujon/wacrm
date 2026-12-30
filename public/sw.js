self.addEventListener('push', function(event) {
  let data = {};
  if (event.data) {
    try {
      data = event.data.json();
    } catch (e) {
      data = { title: 'New Message', body: event.data.text() };
    }
  }

  const title = data.title || 'New CRM Notification';
  const options = {
    body: data.body || 'You have a new message.',
    icon: '/icon-192x192.png',
    badge: '/badge-96x96.png',
    data: { url: data.url || '/' },
  };

  event.waitUntil(
    self.registration.showNotification(title, options)
  );
});

self.addEventListener('notificationclick', function(event) {
  event.notification.close();

  // Security Fix: Validate URL origin
  const dataUrl = event.notification.data.url || '/';
  const targetUrl = new URL(dataUrl, self.location.origin);

  if (targetUrl.origin === self.location.origin) {
    event.waitUntil(
      clients.openWindow(targetUrl.href)
    );
  }
});
