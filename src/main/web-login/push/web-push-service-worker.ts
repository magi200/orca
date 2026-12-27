/** Only shows notifications and opens them: it never caches or answers the page's requests. */
export const WEB_PUSH_SERVICE_WORKER = `'use strict';
const TEXT = {
  en: {
    'needs-input': ['Needs you', 'An agent is waiting for your answer.'],
    finished: ['Finished', 'An agent has finished.'],
    other: ['New notification', 'You have a new notification.'],
    test: ['', 'Test: notifications work on this device.']
  },
  vi: {
    'needs-input': ['Cần bạn', 'Một trợ lý đang chờ bạn trả lời.'],
    finished: ['Đã xong', 'Một trợ lý đã làm xong.'],
    other: ['Có thông báo mới', 'Có thông báo mới.'],
    test: ['', 'Thử: thông báo hoạt động trên thiết bị này.']
  }
};
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('push', (event) => {
  let message = {};
  try { message = event.data.json(); } catch {}
  const target = message.target || {};
  const texts = TEXT[/^vi\\b/i.test(message.language || self.navigator.language || '') ? 'vi' : 'en'];
  const [state, sentence] = texts[message.kind] || texts.other;
  const { placeName, computerName } = message;
  event.waitUntil(self.registration.showNotification(placeName || computerName || 'OrcaVIP', {
    body: placeName ? [state, computerName].filter(Boolean).join(' · ') : sentence,
    icon: '/mobile-web/icon-180.png',
    tag: message.kind === 'test' ? 'test' : [target.computer, target.worktreeId, target.paneKey].join('|'),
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
