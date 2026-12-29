// Guarda o jogo no dispositivo: a segunda visita abre logo e joga-se sem Internet (menos o online).
const V = 'volta-%VER%', FILES = %FILES%
addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(V)
  for (const f of FILES) if (f === '/' || !await c.match(f)) { const old = f !== '/' && await caches.match(f); await c.put(f, old || await fetch(f, { cache: f === '/' ? 'reload' : 'default' })) }
  skipWaiting()
})()))
addEventListener('activate', e => e.waitUntil((async () => { for (const k of await caches.keys()) if (k !== V) await caches.delete(k); await clients.claim() })()))
addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (u.origin !== location.origin || e.request.method !== 'GET' || u.pathname.startsWith('/api/')) return
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => caches.match('/')))
  else if (u.pathname.startsWith('/app/')) e.respondWith(caches.match(u.pathname).then(r => r || fetch(e.request)))
})
