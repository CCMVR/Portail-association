// ==============================================================================
// SERVICE WORKER PWA — PORTAIL CCMVR v6.6.1
// Assure l'installation sur Android/iOS et l'ouverture même hors connexion réseau
// ==============================================================================

const CACHE_NAME = 'ccmvr-portal-v6-6-1';
const CDN_CACHE_NAME = 'ccmvr-cdn-v6-6-1';
const TRUSTED_CDN_HOSTS = new Set([
    'cdn.tailwindcss.com',
    'unpkg.com',
    'cdn.jsdelivr.net'
]);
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
    './js/store-dossiers.js',
    './js/store-conventions.js',
    './js/store-config-files.js',
    './js/store-tech.js',
    './js/notification-service.js',
    './js/app-core.js',
    './js/app-auth.js',
    './js/app-cdg.js',
    './js/app-cdg-admin.js',
    './js/app-pole.js',
    './js/app-pole-config.js',
    './js/app-regie.js',
    './js/app-technique.js',
    './js/app-technique-admin.js',
    './js/app-sync.js',
    './js/app-asso.js',
    './js/app-asso-demande.js',
    './js/app-asso-suivi.js',
    './js/app-asso-parametres.js',
    './js/app-enfance-bridge.js',
    './js/app-sport-bridge.js',
    './js/app-elu.js',
    './js/modals-dossier.js',
    './js/modals-convention.js',
    './js/modals-annuaire.js',
    './js/app.js',
    './modules/enfance/index.html',
    './modules/enfance/assets/logo.png',
    './modules/enfance/css/print.css',
    './modules/enfance/css/theme-excel.css',
    './modules/enfance/js/config.js',
    './modules/enfance/js/main.js',
    './modules/enfance/js/state.js',
    './modules/enfance/js/supabase-client.js',
    './modules/enfance/js/calcul-compta.js',
    './modules/enfance/js/calcul-heures.js',
    './modules/enfance/js/ui-helpers.js',
    './modules/enfance/js/validation.js',
    './modules/enfance/js/tabs/bilan.js',
    './modules/enfance/js/tabs/cerfa-flow.js',
    './modules/enfance/js/tabs/charges.js',
    './modules/enfance/js/tabs/declaration.js',
    './modules/enfance/js/tabs/details.js',
    './modules/enfance/js/tabs/identite.js',
    './modules/enfance/js/tabs/notice.js',
    './modules/enfance/js/tabs/recettes.js',
    './modules/enfance/js/tabs/services.js',
    './modules/enfance/js/admin/admin-dashboard.js',
    './modules/enfance/js/admin/commission-view.js',
    './modules/enfance/js/admin/export-excel.js',
    './modules/enfance/js/admin/ratios-officiels.js',
    './modules/enfance/js/admin/simulateur-2027.js',
    './modules/sport/index.html',
    './modules/sport/css/sport.css',
    './modules/sport/js/config.js',
    './modules/sport/js/calcul-sport.js',
    './modules/sport/js/supabase-client.js',
    './modules/sport/js/state.js',
    './modules/sport/js/ui-helpers.js',
    './modules/sport/js/main.js',
    './modules/sport/js/tabs/notice.js',
    './modules/sport/js/tabs/identite.js',
    './modules/sport/js/tabs/grille.js',
    './modules/sport/js/tabs/budget.js',
    './modules/sport/js/tabs/declaration.js',
    './modules/sport/js/admin/sport-dashboard.js'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => Promise.allSettled(
                APP_SHELL_ASSETS.map((url) =>
                    fetch(new Request(url, { cache: 'reload' }))
                        .then((res) => (res && res.ok ? cache.put(url, res) : null))
                        .catch(() => null)
                )
            ))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(
                keys
                    .filter((k) => k !== CACHE_NAME && k !== CDN_CACHE_NAME)
                    .map((k) => caches.delete(k))
            )
        ).then(() => self.clients.claim())
    );
});

function buildSafeCacheKey(requestUrl) {
    const clean = new URL(requestUrl.href);
    ['t', 'token', 'code', 'access_token', 'refresh_token'].forEach((param) => {
        clean.searchParams.delete(param);
    });
    return clean.toString();
}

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

    // Stale-While-Revalidate pour les CDN épinglés (Tailwind, Lucide, Supabase SDK)
    if (TRUSTED_CDN_HOSTS.has(url.hostname)) {
        event.respondWith(
            caches.open(CDN_CACHE_NAME).then(async (cache) => {
                const cached = await cache.match(req);
                const networkPromise = fetch(req)
                    .then((res) => {
                        if (res && (res.ok || res.type === 'opaque')) {
                            cache.put(req, res.clone()).catch(() => {});
                        }
                        return res;
                    })
                    .catch(() => null);
                if (cached) return cached;
                const netRes = await networkPromise;
                return netRes || Response.error();
            })
        );
        return;
    }

    // Network-First avec repli cache pour les ressources applicatives locales
    if (url.origin === self.location.origin) {
        const cacheKey = buildSafeCacheKey(url);
        event.respondWith(
            fetch(req)
                .then((networkRes) => {
                    if (networkRes && networkRes.status === 200) {
                        const copy = networkRes.clone();
                        caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey, copy)).catch(() => {});
                    }
                    return networkRes;
                })
                .catch(async () => {
                    const cached = (await caches.match(cacheKey)) || (await caches.match(req, { ignoreSearch: true }));
                    if (cached) return cached;
                    if (req.mode === 'navigate') {
                        if (url.pathname.includes('/modules/enfance/')) {
                            return (await caches.match('./modules/enfance/index.html')) || Response.error();
                        }
                        if (url.pathname.includes('/modules/sport/')) {
                            return (await caches.match('./modules/sport/index.html')) || Response.error();
                        }
                        return (await caches.match('./index.html')) || Response.error();
                    }
                    return Response.error();
                })
        );
    }
});
