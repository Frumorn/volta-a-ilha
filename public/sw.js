// Guarda o jogo no dispositivo: a segunda visita abre logo e joga-se sem Internet (menos o online).
const V = 'volta-de8ffc3732', FILES = ["/", "/app/barlow_400.dc93c7b7ab.woff2", "/app/barlow_500.a9751c6edb.woff2", "/app/barlow_600.d012329525.woff2", "/app/barlow_condensed_500.bdeef750b4.woff2", "/app/barlow_condensed_600.b5c2bf7f5c.woff2", "/app/barlow_condensed_600i.03d9a87f14.woff2", "/app/barlow_condensed_700.8da59e7732.woff2", "/app/barlow_condensed_700i.33cfd94079.woff2", "/app/barlow_condensed_800.4568c0eb1b.woff2", "/app/barlow_condensed_800i.8e6989ba69.woff2", "/app/carros.e848054f48.xz.bin", "/app/cars.c96b43e3d0.webp", "/app/dados.4bd06c5c85.xz.bin", "/app/estradas.e4523935c5.xz.bin", "/app/ilha.fef66df2ea.xz.bin", "/app/land.6bd7e748e4.webp", "/app/main.230a279298.js", "/app/ring.998745daf3.js", "/app/sea.fab92d1daf.webp", "/app/style.4aa0b2c095.css", "/app/texturas.ccb799310e.bin", "/app/unpack.1d747b63a6.js", "/app/volta.0e7c294909.wasm", "/app/volta.7bcc18c63b.js"]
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
