// Service Worker — Ultra-minimal for debugging

// Textes propres au service worker (bouton, notification sans contenu) traduits: langue jointe au push par le serveur,
// sinon celle enregistrée par la page (message SET_LANG, conservée dans le cache), sinon fr.
try { importScripts('/i18n.js', ...['fr', 'en', 'es', 'ar', 'de', 'it', 'pt'].map(c => `/locales/${c}.js`)); } catch (e) { console.error('[SW] i18n indisponible', e); }
const tr = (key, lang, fallback) => (globalThis.I18n ? I18n.t(key, null, lang) : fallback);
const LANG_URL = '/__dk-lang';
let swLang = null;
async function savedLang() {
  if (swLang) return swLang;
  try { const r = await (await caches.open('dk-settings')).match(LANG_URL); swLang = r ? await r.text() : null; } catch { /* pas de cache: fr */ }
  return swLang;
}
self.addEventListener('message', event => {
  if (event.data?.type !== 'SET_LANG' || typeof event.data.lang !== 'string') return;
  swLang = event.data.lang;
  event.waitUntil((async () => {
    try { await (await caches.open('dk-settings')).put(LANG_URL, new Response(swLang)); } catch { /* gardée en mémoire seulement */ }
  })());
});

self.addEventListener('install', event => {
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(clients.claim());
});

self.addEventListener('push', event => {
  console.log('[SW-PUSH] Notification received:', event);

  // iOS exige qu'un push affiche toujours une notification (sinon l'abonnement est révoqué): même sans contenu
  let payload = null;
  if (event.data) {
    try {
      payload = event.data.json();
    } catch {
      payload = { title: 'DailyKids', body: event.data.text() };
    }
  }

  event.waitUntil((async () => {
    const lang = payload?.lang || await savedLang();
    const {
      title = 'DailyKids',
      body = '',
      icon = '/logo-192.png',
      badge = '/logo-96.png',
      tag = 'dailykids-notification',
      data = {},
    } = payload || { body: tr('push.sw.newStuff', lang, 'Il y a du nouveau') };

    const options = {
      body,
      icon,
      badge,
      tag, // Deduplicates: same tag = same notification (replaced, not doubled)
      data: {
        ...data,
        receivedAt: Date.now() // Track when notification was received
      },
      requireInteraction: true, // iOS 16+ requiert ceci pour garder la notification affichée
      // Note: Ne pas utiliser 'vibrate' - iOS ne supporte pas la Vibration API
      actions: [
        { action: 'open', title: tr('push.sw.open', lang, 'Ouvrir') }
      ]
    };

    try {
      await self.registration.showNotification(title, options);
      console.log('[SW-PUSH] Notification shown:', title);
      // Signal to clients that notification was just received to prevent re-save loops
      const clientList = await clients.matchAll({ type: 'window' });
      clientList.forEach(client => {
        client.postMessage({
          type: 'NOTIFICATION_RECEIVED',
          receivedAt: Date.now()
        });
      });
    } catch (err) {
      console.error('[SW-PUSH] Failed to show notification:', err);
    }
  })());
});

self.addEventListener('notificationclick', event => {
  console.log('[SW-CLICK] Notification clicked:', event.notification.tag);

  event.notification.close();

  // Focus existing window or open new one
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then(clientList => {
        // Try to focus an existing window
        for (let client of clientList) {
          if (client.url === '/' || client.url.endsWith('/')) {
            return client.focus();
          }
        }
        // Open new window if no existing one found
        if (clients.openWindow) {
          return clients.openWindow('/');
        }
      })
  );
});

self.addEventListener('notificationclose', event => {
  console.log('[SW-CLOSE] Notification closed:', event.notification.tag);
});

// Standard service worker lifecycle
self.addEventListener('install', event => {
  console.log('[SW-INSTALL] Service Worker installing');
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  console.log('[SW-ACTIVATE] Service Worker activating');
  event.waitUntil(clients.claim());
});
