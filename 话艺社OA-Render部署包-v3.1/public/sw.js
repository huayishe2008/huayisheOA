/* 话艺社 OA — 最小 Service Worker
   目的：让浏览器认可为可安装 PWA；不做离线缓存，避免多端数据不一致。
   策略：所有请求直接走网络，始终拿到服务端最新数据。 */
const VERSION = 'oa-v2.1';
self.addEventListener('install', (e) => { self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.pathname.startsWith('/api/')) return;
  e.respondWith(fetch(e.request).catch(() => new Response('网络不可用，请稍后重试', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })));
});
self.addEventListener('message', (e) => { if (e.data === 'version') e.source && e.source.postMessage(VERSION); });
