self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = { body: event.data?.text() || 'You have a Mini Alexa reminder.' }; }
  const title = typeof payload.title === 'string' ? payload.title.slice(0, 80) : 'Mini Alexa reminder';
  const options = {
    body: typeof payload.body === 'string' ? payload.body.slice(0, 240) : 'You have a reminder.',
    tag: typeof payload.tag === 'string' ? payload.tag.slice(0, 120) : 'mini-alexa-reminder',
    data: { url: typeof payload.url === 'string' && payload.url.startsWith('/') ? payload.url : '/' },
    icon: '/favicon.ico',
    badge: '/favicon.ico',
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if ('focus' in client) {
        await client.focus();
        if ('navigate' in client) await client.navigate(target);
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});
