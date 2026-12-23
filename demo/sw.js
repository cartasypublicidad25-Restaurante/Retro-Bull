/* Carta Viva · Service Worker para las apps instalables de Caja y Cocina (DEMO)
   Cachea el shell de las pantallas del personal para que la app instalada abra
   rápido y tenga una base offline. Los pedidos y la sincronización real
   necesitan servidor (esta demo usa localStorage del navegador). */
'use strict';

const VERSION = 'cartaviva-staff-20261222-4';
const CORE = [
  './cajero.html',
  './cocina.html',
  './cajero.js',
  './cocina.js',
  './demo-shared.js',
  './pwa.js',
  './panel.css?v=22',
  './assets/logo.png',
  './icons/caja-180.png',
  './icons/caja-192.png',
  './icons/caja-512.png',
  './icons/caja-maskable-512.png',
  './icons/cocina-180.png',
  './icons/cocina-192.png',
  './icons/cocina-512.png',
  './icons/cocina-maskable-512.png',
  './assets/fonts/fonts.css',
  './assets/fonts/anton-400-latin-ext.woff2',
  './assets/fonts/anton-400-latin.woff2',
  './assets/fonts/bebas-neue-400-latin-ext.woff2',
  './assets/fonts/bebas-neue-400-latin.woff2',
  './assets/fonts/rubik-variable-latin-ext.woff2',
  './assets/fonts/rubik-variable-latin.woff2'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(VERSION)
      .then(cache => cache.addAll(CORE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Navegación: red primero; si no hay internet, usa la pantalla cacheada.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(async () => {
        const cache = await caches.open(VERSION);
        const hit = await cache.match(req, { ignoreSearch: true });
        if (hit) return hit;
        if (/\/cocina\.html$/i.test(url.pathname)) return (await cache.match('./cocina.html')) || Response.error();
        return (await cache.match('./cajero.html')) || Response.error();
      })
    );
    return;
  }

  // Recursos estáticos: caché primero y actualización en segundo plano cuando hay red.
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const cached = await cache.match(req, { ignoreSearch: true });
    const network = fetch(req).then(res => {
      if (res && res.ok) {
        try { cache.put(req, res.clone()); } catch (err) {}
      }
      return res;
    }).catch(() => null);
    if (cached) {
      event.waitUntil(network.catch(() => null));
      return cached;
    }
    const fresh = await network;
    if (fresh) return fresh;
    return Response.error();
  })());
});
