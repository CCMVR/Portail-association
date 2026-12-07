// ==============================================================================
// SERVICE WORKER PWA — PORTAIL CCMVR v5.0
// Assure l'installation sur Android/iOS et l'ouverture même hors connexion réseau
// ==============================================================================

const CACHE_NAME = 'ccmvr-portal-v6-0';
const APP_SHELL_ASSETS = [
    './',
    './index.html',
    './manifest.webmanifest',
    './logo-collectivite.png',
    './assets/icons/icon-192.png',
    './assets/icons/icon-512.png',
    './css/styles.css',
    './js/pdf-lib.min.js',
    './js/config.js',
    './js/finance-engine.js',
    './js/doc-generator.js',
    './js/store.js',
    './js/notification-service.js',
    './js/app-core.js',
    './js/app-cdg.js',
    './js/app-pole.js',
    './js/app-regie.js',
    './js/app-technique.js',
    './js/app-sync.js',
    './js/app-asso.js',
    './js/app-asso-suivi.js',
    './js/app-enfance-bridge.js',
    './js/app-elu.js',
    './js/modals-dossier.js',
    './js/modals-convention.js',
    './js/modals-annuaire.js',
    './js/app.js'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => cache.addAll(APP_SHELL_ASSETS.map((url) => new Request(url, { cache: 'reload' }))).catch(() => {}))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
        ).then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;

    const url = new URL(req.url);

    // Bypass total des appels Supabase et APIs externes (données toujours fraîches / gérées par file hors-ligne Store)
    if (
        url.hostname.includes('supabase.co') ||
        url.hostname.includes('api.gouv.fr') ||
        url.hostname.includes('data.gouv.fr')
    ) {
        return;
    }

    // Network-First avec repli cache pour les ressources applicatives locales
    if (url.origin === self.location.origin) {
        event.respondWith(
            fetch(req)
                .then((networkRes) => {
                    if (networkRes && networkRes.status === 200) {
                        const copy = networkRes.clone();
                        caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
                    }
                    return networkRes;
                })
                .catch(async () => {
                    const cached = await caches.match(req);
                    if (cached) return cached;
                    if (req.mode === 'navigate') {
                        return caches.match('./index.html');
                    }
                    return Response.error();
                })
        );
    }
});
