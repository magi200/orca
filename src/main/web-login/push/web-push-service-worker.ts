/** Only shows notifications and opens them: it never caches or answers the page's requests. */
export const WEB_PUSH_SERVICE_WORKER = `'use strict';
const vi = /^vi\\b/i.test(self.navigator.language || '');
const TEXT = {
  'needs-input': vi ? 'Một trợ lý đang chờ bạn trả lời.' : 'An agent is waiting for your answer.',
  finished: vi ? 'Một trợ lý đã làm xong.' : 'An agent has finished.',
  other: vi ? 'Có thông báo mới.' : 'You have a new notification.'
};
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('push', (event) => {
  let message = {};
  try { message = event.data.json(); } catch {}
  const target = message.target || {};
  event.waitUntil(self.registration.showNotification(message.computerName || 'My Orca', {
    body: TEXT[message.kind] || TEXT.other,
    icon: '/mobile-web/icon-180.png',
    tag: [target.computer, target.worktreeId, target.paneKey].join('|'),
    renotify: true,
    data: target
  }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = event.notification.data || {};
  event.waitUntil((async () => {
    const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const page = pages.find((entry) => entry.visibilityState === 'visible') || pages[0];
    if (page) {
      page.postMessage({ type: 'orca-open-notification', target });
      return page.focus();
    }
    return self.clients.openWindow('/mobile-web#open=' + encodeURIComponent(JSON.stringify(target)));
  })());
});
`
