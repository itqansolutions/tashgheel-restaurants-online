const CACHE_NAME = 'tashgheel-cache-v99-download-the-print-program-inside-the-app';
const ASSETS_TO_CACHE = [
  '/',
  '/index.html',
  '/pos.html',
  '/products.html',
  '/inventory.html',
  '/admin.html',
  '/super-admin.html',
  '/vendors.html',
  '/customers.html',
  '/expenses.html',
  '/reports.html',
  '/salesmen.html',
  '/dine-in.html',
  '/kitchen.html',
  '/delivery.html',
  '/receipts.html',
  '/tables.html',
  '/table-order.html',
  '/online_ordering.html',
  '/backup.html',
  '/vendor-report.html',
  '/vendor-summary-report.html',
  '/favicon.png',
  '/icon.ico',
  '/css/styles.css',
  '/css/expenses.css',
  '/css/payroll.css',
  '/css/report-app.css',
  '/css/salesmen-app.css',
  '/js/web-adapter.js',
  '/js/auth.js',
  '/js/db.js',
  '/js/backup-system.js',
  '/js/print-agent.js',
  '/js/order-type-details.js',
  '/js/print-font-ar.js',
  '/js/user-permissions.js',
  '/js/shared-nav.js',
  '/js/translations.js',
  '/js/pos-dialog.js',
  '/js/pos-app.js',
  '/js/products-app.js',
  '/js/inventory-app.js',
  '/js/admin-app.js',
  '/js/super-admin.js',
  '/js/vendors-app.js',
  '/js/customers-app.js',
  '/js/expenses-app.js',
  '/js/reports-app.js',
  '/js/reports-charts.js',
  '/js/reports-engine.js',
  '/js/reports-export.js',
  '/js/salesmen-app.js',
  '/css/tw/admin.css',
  '/css/tw/backup.css',
  '/css/tw/customers.css',
  '/css/tw/dine-in.css',
  '/css/tw/expenses.css',
  '/css/tw/index.css',
  '/css/tw/inventory.css',
  '/css/tw/kitchen.css',
  '/css/tw/online_ordering.css',
  '/css/tw/pos.css',
  '/css/tw/products.css',
  '/css/tw/receipts.css',
  '/css/tw/reports.css',
  '/css/tw/salesmen.css',
  '/css/tw/super-admin.css',
  '/css/tw/table-order.css',
  '/css/tw/tables.css',
  '/css/tw/vendors.css',
  '/js/dine-in-app.js',
  '/js/kitchen-app.js',
  '/js/receipts-app.js',
  '/js/tables-app.js',
  '/js/table-order-app.js',
  '/js/online-store.js',
  '/js/vendor-report-app.js',
  '/js/vendor-summary-report.js',
  '/js/legacy-mobile.js',
  '/css/legacy-mobile.css'
];

const EXTERNAL_ASSETS_TO_CACHE = [
  'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap',
  'https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800;900&display=swap',
  'https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700&display=swap',
  'https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@100..700,0..1&display=swap'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log('[Service Worker] Caching local and external static assets');
      
      // 1. Pre-cache local assets (must succeed)
      const localPromise = cache.addAll(ASSETS_TO_CACHE);
      
      // 2. Pre-cache external assets (fetch individually as no-cors, ignore failures)
      const externalPromises = EXTERNAL_ASSETS_TO_CACHE.map((url) => {
        return fetch(new Request(url, { mode: 'no-cors' }))
          .then((response) => {
            return cache.put(url, response);
          })
          .catch((err) => {
            console.warn('[Service Worker] Failed to pre-cache external asset:', url, err);
          });
      });
      
      return Promise.all([localPromise, ...externalPromises]);
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cacheName) => {
          if (cacheName !== CACHE_NAME) {
            console.log('[Service Worker] Deleting old cache:', cacheName);
            return caches.delete(cacheName);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const requestUrl = new URL(event.request.url);

  // Bypass API calls entirely - let them be handled by the web-adapter's apiFetch
  if (requestUrl.pathname.startsWith('/api/')) {
    return;
  }

  // The print agent is a companion program on this same machine, reached at
  // http://127.0.0.1:17777. Chrome gates that call behind its loopback network
  // permission, and a service worker cannot ask for the permission because it has
  // no page attached, so going through here turns a missing permission into a
  // failure the page can never prompt its way out of. Let the page call the agent
  // directly.
  if (requestUrl.hostname === '127.0.0.1' || requestUrl.hostname === 'localhost' ||
      requestUrl.hostname === '[::1]' || requestUrl.hostname === '::1') {
    return;
  }

  // Network-First for HTML/page navigation requests to avoid serving stale pages when online
  if (event.request.mode === 'navigate' || requestUrl.pathname.endsWith('.html') || requestUrl.pathname === '/') {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          // Update cache with the latest version
          const responseClone = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseClone);
          });
          return response;
        })
        .catch(() => {
          // If offline, serve from cache
          return caches.match(event.request).then((cachedResponse) => {
            if (cachedResponse) {
              return cachedResponse;
            }
            // Fallback for default navigation
            return caches.match('/index.html');
          });
        })
    );
    return;
  }

  // Current same-origin application code must match current server validation/UI.
  if (requestUrl.origin === self.location.origin && /\.(js|css)$/.test(requestUrl.pathname)) {
    event.respondWith((async () => {
      try {
        const response = await fetch(event.request, { cache: 'no-cache' });
        if (response.ok) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(event.request, response.clone());
        }
        return response;
      } catch (error) {
        const currentCache = await caches.open(CACHE_NAME);
        const cached = await currentCache.match(event.request);
        if (cached) return cached;
        throw error;
      }
    })());
    return;
  }

  // Cache-First for non-code static assets (fonts, icons, images)
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse;
      }
      
      return fetch(event.request).then((response) => {
        // Cache new valid requests
        if (!response || response.status !== 200 || response.type !== 'basic') {
          // If it's a cross-origin request (like Tailwind CDN or Google Fonts), status can be 200 or 0 (opaque)
          // We can cache it if it's successful or from a trusted domain
          if (requestUrl.host.includes('tailwindcss.com') || requestUrl.host.includes('googleapis.com') || requestUrl.host.includes('gstatic.com')) {
            const responseClone = response.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(event.request, responseClone);
            });
          }
          return response;
        }

        const responseClone = response.clone();
        caches.open(CACHE_NAME).then((cache) => {
          cache.put(event.request, responseClone);
        });
        return response;
      }).catch((err) => {
        // A failed fetch must be rethrown, not swallowed: returning nothing here
        // makes respondWith throw "failed to convert value to Response" instead of
        // the real network error.
        console.warn('[Service Worker] Fetch failed for:', event.request.url, err);
        throw err;
      });
    })
  );
});
