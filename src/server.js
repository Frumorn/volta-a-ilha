// Servidor do Volta a Ilha: salas de jogadores e tabela de tempos. Os ficheiros do jogo saem diretamente da Cloudflare, sem passar por aqui.
import { DurableObject } from 'cloudflare:workers'
import STAGES from './etapas.json'
const MAX = 32, NEAR = 2000, GHOST = 80000
/** Ordem dos 15 trocos do rali, como em RALLY no jogo. */
const RALLY = ['funchal', 'santo', 'palheiro', 'santo', 'palheiro', 'santana', 'ribeirofrio', 'santana', 'lagoa', 'pontadosol', 'pargo', 'lameiros', 'pontadosol', 'pargo', 'lameiros']
const json = (o, status = 200) => Response.json(o, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } })
const cleanName = s => String(s ?? '').normalize('NFC').replace(/[\p{C}<>]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Anónimo'
const carId = s => String(s).replace(/[^a-z0-9]/g, '').slice(0, 12)
const car = c => Math.max(0, Math.min(9, c | 0))

export default {
  async fetch(req, env) {
    const u = new URL(req.url)
    if (u.pathname === '/api/ws') {
      if (req.headers.get('upgrade') !== 'websocket') return json({ erro: 'websocket' }, 426)
      if (new URL(req.headers.get('origin') || 'http://x').host !== u.host) return json({ erro: 'origem' }, 403)
      const room = u.searchParams.get('sala') || ''; if (!/^(p-[a-z0-9-]{1,24}|ilha-\d{1,2})$/.test(room)) return json({ erro: 'sala' }, 400)
      return env.ROOM.get(env.ROOM.idFromName(room)).fetch(req)
    }
    if (!u.pathname.startsWith('/api/')) return json({ erro: 'nao existe' }, 404)
    const board = env.BOARD.get(env.BOARD.idFromName('tempos'))
    try {
      if (req.method === 'GET' && u.pathname === '/api/times') return json(await board.times(u.searchParams.get('key'), await hash(u.searchParams.get('uid'))))
      if (req.method === 'POST' && u.pathname === '/api/history') { const id = (await req.text()).slice(0, 40); return /^[0-9a-f]{32}$/.test(id) ? json(await board.history(await hash(id))) : json({ erro: 'jogador' }, 400) }
      if (u.pathname === '/api/ghost') { // percurso do recordista: comprimido no browser, aqui so se guarda
        const key = u.searchParams.get('key') || ''; if (!(key in STAGES)) return json({ erro: 'etapa' }, 400)
        if (req.method === 'GET') { const g = await board.ghost(key); return g ? new Response(g.data, { headers: { 'content-type': 'application/octet-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } }) : json({ erro: 'sem percurso' }, 404) }
        if (req.method === 'POST') { const uid = u.searchParams.get('uid'); if (!/^[0-9a-f]{32}$/.test(uid) || +(req.headers.get('content-length') || 1e9) > GHOST) return json({ erro: 'pedido' }, 400); const b = await req.arrayBuffer(); if (b.byteLength < 20 || b.byteLength > GHOST) return json({ erro: 'tamanho' }, 413); return json({ ok: await board.keepGhost(key, await hash(uid), b) }) }
      }
      if (req.method === 'POST' && (u.pathname === '/api/start' || u.pathname === '/api/finish')) {
        const text = await req.text(); if (text.length > 1000) return json({ erro: 'pedido grande' }, 413); let b; try { b = JSON.parse(text) } catch { return json({ erro: 'pedido' }, 400) }
        if (!b || !/^[0-9a-f]{32}$/.test(b.uid)) return json({ erro: 'jogador' }, 400); const id = await hash(b.uid)
        const r = u.pathname === '/api/start' ? await board.start(id, String(b.key), req.headers.get('cf-connecting-ip') || '') : await board.finish(id, b)
        return json(r, r.erro ? 400 : 200)
      }
      // apagar um tempo ou um nome improprio: DELETE /api/times?nome=... com o cabecalho x-chave igual ao segredo ADMIN_KEY
      if (req.method === 'DELETE' && u.pathname === '/api/times' && env.ADMIN_KEY && req.headers.get('x-chave') === env.ADMIN_KEY) return json(await board.erase(u.searchParams.get('nome') || '', u.searchParams.get('key')))
    } catch (e) { console.error(e); return json({ erro: 'servidor' }, 500) }
    return json({ erro: 'nao existe' }, 404)
  }
}
/** O identificador do jogador e segredo dele: so se guarda e compara o resumo. */
async function hash(s) { if (!s) return ''; const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('volta:' + s)); return [...new Uint8Array(b)].slice(0, 12).map(x => x.toString(16).padStart(2, '0')).join('') }

/** Uma sala. Usa hibernacao: com todos parados no menu nao gasta tempo. */
export class Room extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.pos = new Map(); ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('p', 'o')) }
  async fetch(req) {
    const u = new URL(req.url), [client, ws] = Object.values(new WebSocketPair()), all = this.ctx.getWebSockets()
    if (all.length >= MAX) { ws.accept(); ws.send('["full"]'); ws.close(1013, 'cheia'); return new Response(null, { status: 101, webSocket: client }) }
    this.ctx.acceptWebSocket(ws); const used = new Set(), list = []
    for (const o of all) { const a = o.deserializeAttachment(); if (a) { used.add(a.id); list.push([a.id, a.name, a.car]) } }
    let id; do id = 1 + Math.floor(Math.random() * 60000); while (used.has(id))
    const me = { id, name: cleanName(u.searchParams.get('nome')), car: car(u.searchParams.get('carro')) }; ws.serializeAttachment(me)
    ws.send(JSON.stringify(['w', id, list])); this.all(ws, JSON.stringify(['j', id, me.name, me.car])); return new Response(null, { status: 101, webSocket: client })
  }
  all(from, msg) { for (const o of this.ctx.getWebSockets()) if (o !== from) try { o.send(msg) } catch {} }
  webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > 400) return ws.close(1009, 'mensagem'); let m; try { m = JSON.parse(raw) } catch { return } if (!Array.isArray(m)) return
    const a = ws.deserializeAttachment(); if (!a) return
    if (m[0] === 'n') { const p = this.pos.get(a.id), now = Date.now(); if (p && now - (p.named || 0) < 2000) return; a.name = cleanName(m[1]); ws.serializeAttachment(a); if (p) p.named = now; return this.all(ws, JSON.stringify(['n', a.id, a.name])) }
    if (m[0] !== 's' || m.length !== 13 || typeof m[2] !== 'string' || (m[2] !== '-' && m[2] !== 'livre' && !(m[2] in STAGES))) return
    for (let i = 0; i < 13; i++) if (i !== 0 && i !== 2 && !(typeof m[i] === 'number' && Math.abs(m[i]) < 1e12)) return
    const now = Date.now(), p = this.pos.get(a.id) || { n: 0, last: 0, budget: 30 }; p.budget = Math.min(30, p.budget + (now - p.last) / 1000 * 15) - 1; p.last = now; if (p.budget < 0) { this.pos.set(a.id, p); return }
    const moved = p.scope !== m[2]; p.scope = m[2]; p.x = m[4]; p.z = m[6]; p.n++; this.pos.set(a.id, p); m[3] = car(m[3]); if (m[3] !== a.car) { a.car = m[3]; ws.serializeAttachment(a) }
    // quem esta longe so precisa de um ponto no mapa de vez em quando
    const slow = moved || now - (p.wide || 0) > 1900; if (slow) p.wide = now; const out = JSON.stringify(['s', a.id, ...m.slice(1)])
    for (const o of this.ctx.getWebSockets()) { if (o === ws) continue; const q = this.pos.get(o.deserializeAttachment()?.id); if (slow || (q && q.scope === p.scope && Math.hypot(q.x - p.x, q.z - p.z) < NEAR)) try { o.send(out) } catch {} }
  }
  webSocketClose(ws) { this.gone(ws) }
  webSocketError(ws) { this.gone(ws) }
  gone(ws) { const a = ws.deserializeAttachment(); if (!a) return; ws.serializeAttachment(null); this.pos.delete(a.id); this.all(ws, JSON.stringify(['l', a.id])); try { ws.close() } catch {} }
}

/** Tabela de tempos em SQLite. Um registo por jogador e etapa: o melhor. */
export class Board extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.sql = ctx.storage.sql; this.hits = new Map(); this.sql.exec('CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY, uid TEXT, key TEXT, at INTEGER) WITHOUT ROWID; CREATE TABLE IF NOT EXISTS times(key TEXT, uid TEXT, name TEXT, car TEXT, t REAL, pen REAL, wx TEXT, at INTEGER, PRIMARY KEY(key, uid)) WITHOUT ROWID; CREATE TABLE IF NOT EXISTS ghosts(key TEXT PRIMARY KEY, uid TEXT, t REAL, data BLOB); CREATE TABLE IF NOT EXISTS rally(uid TEXT PRIMARY KEY, n INTEGER, t REAL, pen REAL, at INTEGER) WITHOUT ROWID; CREATE INDEX IF NOT EXISTS best ON times(key, t); CREATE TABLE IF NOT EXISTS log(uid TEXT, at INTEGER, key TEXT, car TEXT, t REAL, rally INTEGER, PRIMARY KEY(uid, at)) WITHOUT ROWID;')
    // quem ja tinha tempos antes de haver historico entra com o melhor de cada etapa
    if (!ctx.storage.kv.get('historico')) { this.sql.exec("INSERT OR IGNORE INTO log SELECT uid, at, key, car, t, 0 FROM times WHERE key <> 'rally'"); ctx.storage.kv.put('historico', 1) }
  }
  top(key, uid, n = 50) { return this.sql.exec('SELECT uid, name, car, t, wx, at FROM times WHERE key = ? ORDER BY t, at LIMIT ?', key, n).toArray().map(({ uid: id, ...r }) => ({ ...r, me: id === uid ? 1 : 0 })) }
  mine(key, uid) { const r = uid ? this.sql.exec('SELECT t, at FROM times WHERE key = ? AND uid = ?', key, uid).toArray()[0] : null; return r ? { t: r.t, rank: 1 + this.sql.exec('SELECT count(*) n FROM times WHERE key = ? AND (t < ? OR (t = ? AND at < ?))', key, r.t, r.t, r.at).one().n } : null }
  times(key, uid) { if (key) return key in STAGES || key === 'rally' ? { top: this.top(key, uid), mine: this.mine(key, uid) } : { top: [], mine: null }; const o = {}; for (const k of [...Object.keys(STAGES), 'rally']) { const r = this.top(k, uid, 1)[0]; if (r) o[k] = [r.name, r.t] } return { best: o } }
  /** Tudo o que o jogador fez: as ultimas 100 etapas e o resumo por carro e etapa. */
  history(uid) { return { last: this.sql.exec('SELECT key, car, t, rally, at FROM log WHERE uid = ? ORDER BY at DESC LIMIT 100', uid).toArray(), cars: this.sql.exec('SELECT car, key, count(*) n, min(t) t FROM log WHERE uid = ? GROUP BY car, key ORDER BY key, t', uid).toArray() } }
  first(key) { return this.sql.exec('SELECT uid, t FROM times WHERE key = ? ORDER BY t, at LIMIT 1', key).toArray()[0] }
  /** So o dono do recorde pode guardar o percurso dele, e so serve enquanto for recorde. */
  keepGhost(key, uid, data) { const f = this.first(key); if (!f || f.uid !== uid) return false; this.sql.exec('INSERT OR REPLACE INTO ghosts VALUES(?, ?, ?, ?)', key, uid, f.t, data); return true }
  ghost(key) { const f = this.first(key), g = f && this.sql.exec('SELECT * FROM ghosts WHERE key = ?', key).toArray()[0]; return g && g.uid === f.uid && g.t === f.t ? { data: g.data } : null }
  start(uid, key, ip) {
    if (!(key in STAGES)) return { erro: 'etapa' }; const now = Date.now(), min = Math.floor(now / 60000), k = ip + ':' + min, n = (this.hits.get(k) || 0) + 1; if (this.hits.size > 5000) this.hits.clear(); this.hits.set(k, n); if (n > 40) return { erro: 'demasiados pedidos' }
    const id = crypto.randomUUID(); this.sql.exec('DELETE FROM runs WHERE uid = ?', uid); this.sql.exec('INSERT INTO runs VALUES(?, ?, ?, ?)', id, uid, key, now); return { run: id }
  }
  /** O tempo tem de caber no relogio do servidor desde a partida e no que a estrada permite. */
  finish(uid, b) {
    const r = this.sql.exec('SELECT * FROM runs WHERE id = ? AND uid = ?', String(b.run), uid).toArray()[0]; if (!r) return { erro: 'partida desconhecida' }; this.sql.exec('DELETE FROM runs WHERE id = ?', r.id)
    const t = b.t, now = Date.now(), pen = Math.max(0, Math.min(600, +b.pen || 0)); if (typeof t !== 'number' || !(t > STAGES[r.key] / 42) || t > 7200 || t - pen > (now - r.at) / 1000 + 2) return { erro: 'tempo impossivel' }
    const name = cleanName(b.nome), better = this.put(r.key, uid, name, b, t, pen, now), n = b.rali | 0; let rally = null
    this.sql.exec('INSERT OR IGNORE INTO log VALUES(?, ?, ?, ?, ?, ?)', uid, now, r.key, carId(b.carro), Math.round(t * 1000) / 1000, n >= 1 && n <= 15 ? n : 0)
    // o rali soma os trocos que o servidor viu acabar, um a um e pela ordem; se faltar algum, nao conta
    if (n >= 1 && n <= 15 && r.key === RALLY[n - 1] + '-full') {
      const q = this.sql.exec('SELECT * FROM rally WHERE uid = ?', uid).toArray()[0], ok = n === 1 || q?.n === n - 1, total = ok ? (n > 1 ? q.t : 0) + t : 0, pens = ok ? (n > 1 ? q.pen : 0) + pen : 0
      if (!ok) this.sql.exec('DELETE FROM rally WHERE uid = ?', uid); else this.sql.exec('INSERT OR REPLACE INTO rally VALUES(?, ?, ?, ?, ?)', uid, n, total, pens, now)
      rally = { ok, n }; if (ok && n === 15) { this.sql.exec('DELETE FROM rally WHERE uid = ?', uid); rally.better = this.put('rally', uid, name, b, total, pens, now); rally.top = this.top('rally', uid); rally.mine = this.mine('rally', uid) }
    }
    this.sql.exec('UPDATE times SET name = ? WHERE uid = ? AND name <> ?', name, uid, name); if (Math.random() < .02) this.sql.exec('DELETE FROM runs WHERE at < ?', now - 864e5)
    return { key: r.key, better, rally, top: this.top(r.key, uid), mine: this.mine(r.key, uid) }
  }
  /** Guarda o tempo se for o melhor do jogador nesta tabela. */
  put(key, uid, name, b, t, pen, now) { const old = this.mine(key, uid); if (old && t >= old.t) return false; this.sql.exec('INSERT OR REPLACE INTO times VALUES(?, ?, ?, ?, ?, ?, ?, ?)', key, uid, name, carId(b.carro), Math.round(t * 1000) / 1000, pen, ['clear', 'mist', 'rain'].includes(b.wx) ? b.wx : 'real', now); return true }
  erase(name, key) { const c = key ? this.sql.exec('DELETE FROM times WHERE name = ? AND key = ?', name, key) : this.sql.exec('DELETE FROM times WHERE name = ?', name); return { apagados: c.rowsWritten } }
}
