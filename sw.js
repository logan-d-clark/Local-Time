'use strict';

// Bump VERSION whenever tile providers change — forces old tile caches to evict.
var VERSION    = 'v3';
var APP_CACHE  = 'localtime-app-' + VERSION;
var TILE_CACHE = 'localtime-tiles-' + VERSION;
var MAX_TILES  = 200;

var APP_SHELL = [
  './',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://cdnjs.cloudflare.com/ajax/libs/moment.js/2.30.1/moment.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/moment-timezone/0.5.45/moment-timezone-with-data-10-year-range.min.js',
  'https://esm.sh/tz-lookup@6.1.25',
];

self.addEventListener('install', function (evt) {
  evt.waitUntil(
    caches.open(APP_CACHE)
      .then(function (cache) { return cache.addAll(APP_SHELL); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (evt) {
  evt.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys
          .filter(function (k) { return k !== APP_CACHE && k !== TILE_CACHE; })
          .map(function (k) { return caches.delete(k); })
      );
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (evt) {
  if (evt.request.method !== 'GET') return;
  var url = new URL(evt.request.url);

  // Tile requests — CARTO basemap or Esri timezone overlay
  if (url.hostname.endsWith('.basemaps.cartocdn.com') ||
      url.hostname.endsWith('.tile.openstreetmap.org') ||
      url.hostname === 'sampleserver6.arcgisonline.com') {
    evt.respondWith(tileStrategy(evt.request));
  } else {
    evt.respondWith(cacheFirst(evt.request));
  }
});

function cacheFirst(request) {
  return caches.match(request).then(function (cached) {
    if (cached) return cached;
    return fetch(request).then(function (response) {
      if (response.ok) {
        var clone = response.clone();
        caches.open(APP_CACHE).then(function (c) { c.put(request, clone); });
      }
      return response;
    }).catch(function () {
      return new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } });
    });
  });
}

// Stale-while-revalidate: return cached tile instantly; refresh in background.
function tileStrategy(request) {
  return caches.open(TILE_CACHE).then(function (cache) {
    return cache.match(request).then(function (cached) {
      var networkPromise = fetch(request).then(function (response) {
        if (!response.ok) return response;
        var clone = response.clone();
        cache.keys().then(function (keys) {
          if (keys.length >= MAX_TILES) cache.delete(keys[0]);
          cache.put(request, clone);
        });
        return response;
      }).catch(function () { return null; });

      return cached || networkPromise.then(function (r) {
        return r || new Response('', { status: 503 });
      });
    });
  });
}
