/** Network only. The offline document is constant and contains no session or request data. */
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
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || req.mode !== 'navigate') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin ||
      !(url.pathname === '/' || url.pathname === '/mobile-web' || url.pathname === '/mobile-web/' || url.pathname.startsWith('/h/'))) return;
  event.respondWith((async () => {
    try {
      const response = await fetch(req, {cache: 'no-store'});
      if (response.status < 500) return response;
    } catch {}
    const vi = /^vi/i.test(self.navigator.language);
    const message = vi ? 'Mất kết nối. Đang thử kết nối lại…' : 'Connection lost. Reconnecting…';
    const html = '<!doctype html><html lang="' + (vi ? 'vi' : 'en') +
      '"><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">' +
      '<meta name=color-scheme content="light dark"><meta http-equiv=refresh content="5">' +
      '<title>' + message + '</title><body style="display:grid;place-items:center;margin:0;min-height:100vh;font:menu">' +
      '<p role=status>' + message + '</p></body></html>';
    return new Response(html, { headers: {
      'Content-Type':'text/html; charset=utf-8', 'Cache-Control':'no-store',
      'Referrer-Policy':'no-referrer', 'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"
    }});
  })());
});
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
