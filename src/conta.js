// Conta opcional: a mesma pessoa em varios computadores. Sem conta, o jogador e so este browser.
import { emit } from './state.js'
export const store = { get(k) { try { return localStorage.getItem(k) } catch { return null } }, set(k, v) { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v) } catch {} } }
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''), fresh = () => hex(crypto.getRandomValues(new Uint8Array(16)))
let key = store.get('volta.uid'); if (!key) store.set('volta.uid', key = fresh())
/** Chave que prova quem somos: a do browser ou a da sessao (comeca por "s"). */
export const me = () => key
export const C = { user: store.get('volta.conta') || '', lost: false }
export function sessionLost() { if (C.lost) return; C.lost = true; emit('session') }
let leaving = false; const reload = () => { leaving = true; location.reload() }
addEventListener('storage', e => { if (e.key === 'volta.uid' && e.newValue !== key) reload() }) // entrou-se ou saiu-se noutro separador

/** A palavra-passe nao sai do browser: segue so o resultado de 310 mil voltas de PBKDF2. */
async function stretch(user, pass) { const e = new TextEncoder(), k = await crypto.subtle.importKey('raw', e.encode(pass.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']); return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: e.encode('volta-a-ilha:' + user.trim().toLowerCase()), iterations: 310000 }, k, 256)) }
async function call(b) { let r; try { r = await fetch('/api/conta', { method: 'POST', headers: { 'content-type': 'application/json', 'x-jogador': key }, body: JSON.stringify(b) }) } catch { throw new Error('rede') } const j = await r.json().catch(() => ({ erro: 'servidor' })); if (j.erro) throw new Error(j.erro); return j }

export async function register(user, pass, nome) {
  const r = await call({ op: 'criar', user, key: await stretch(user, pass), nome }); store.set('volta.uid', key = r.token); store.set('volta.conta', C.user = r.user); store.set('volta.rev', '0'); C.lost = false; dirty = true; push(); return r.code
}
/** Entra e recarrega com o progresso da conta. O que havia neste browser fica guardado para quando se sair, ou junta-se a conta. */
export async function login(user, pass, juntar, code) {
  const r = await call({ op: code ? 'recuperar' : 'entrar', user, key: await stretch(user, pass), code, juntar }), anon = !C.user, again = C.user === r.user, old = store.get('volta.save')
  if (anon) { store.set('volta.anon', juntar ? null : JSON.stringify([key, store.get('volta.nome')])); store.set('volta.save.anon', juntar ? null : old) }
  store.set('volta.uid', key = r.token); store.set('volta.conta', C.user = r.user); store.set('volta.nome', r.name); store.set('volta.rev', '0')
  const mine = again || (anon && juntar) // na mesma conta (sessao que acabou), o que estava por enviar nao se perde
  store.set('volta.save', mine ? old : null); store.set('volta.dirty', mine ? '1' : null); C.lost = false; leaving = true; return r.code
}
export const finishLogin = reload
export async function logout() {
  if (!C.lost) { await push(true); if (dirty) throw new Error('rede'); await call({ op: 'sair' }).catch(e => { if (e.message !== 'sessao') throw e }) }
  let a = null; try { a = JSON.parse(store.get('volta.anon')) } catch {} store.set('volta.save', a ? store.get('volta.save.anon') : null); store.set('volta.uid', a ? a[0] : fresh()); store.set('volta.nome', a ? a[1] : null)
  for (const k of ['volta.anon', 'volta.save.anon', 'volta.conta', 'volta.rev', 'volta.dirty']) store.set(k, null); reload()
}
export const change = async (old, pass) => (await call({ op: 'mudar', old: await stretch(C.user, old), key: await stretch(C.user, pass) })).code

// ---------- progresso ----------
const DEVICE = ['q', 'vol', 'st', 'gas'] // graficos, som e comandos sao de cada aparelho
const parse = s => { try { const o = JSON.parse(s || '{}'); return o && typeof o === 'object' ? o : {} } catch { return {} } }
/** Junta dois progressos: ganha o de a, mas nenhum recorde, miradouro ou estrada se perde. */
export function mix(a, b) {
  const o = { ...b, ...a, best: { ...b.best, ...a.best }, view: { ...b.view, ...a.view }, done: { ...b.done, ...a.done } }; for (const k in b.best || {}) if (a.best?.[k] && b.best[k].t < a.best[k].t) o.best[k] = b.best[k]
  if (a.exp && b.exp && a.exp.length === b.exp.length) o.exp = a.exp.map((v, i) => v | b.exp[i]); if (b.job && (!a.job || b.job.n > a.job.n)) o.job = b.job; if (a.tune || b.tune) o.tune = { ...b.tune, ...a.tune }; return o
}
const zip = async s => new Response(new Blob([s]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer(), unzip = b => new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate'))).text()
let dirty = store.get('volta.dirty') === '1', timer = 0, busy = null, last = 0
async function fetchSave(signal) { const r = await fetch('/api/save', { headers: { 'x-jogador': key }, signal }); if (r.status === 401) sessionLost(); if (!r.ok) throw new Error(r.status); const b = await r.arrayBuffer(); return { rev: +r.headers.get('x-rev') || 0, save: b.byteLength ? parse(await unzip(b)) : null } }
/** Antes de o motor arrancar: devolve o progresso certo, ja com o que se fez noutros computadores. */
export async function pull() {
  const local = store.get('volta.save') || '{}'; if (!C.user) return local
  try {
    const { rev, save } = await fetchSave(AbortSignal.timeout(6000)); if (!save) { dirty = true; schedule(); return local } if (!dirty && String(rev) === store.get('volta.rev') && store.get('volta.save')) return local
    const l = parse(local), o = dirty ? mix(l, save) : save, set = { ...o.set }; for (const k of DEVICE) if (l.set?.[k] !== undefined) set[k] = l.set[k]; o.set = set
    const s = JSON.stringify(o); store.set('volta.save', s); store.set('volta.rev', String(rev)); if (dirty) schedule(); return s
  } catch { return local }
}
/** O motor gravou. */
export function saved(s) { if (leaving) return; store.set('volta.save', s); if (C.user) { dirty = true; store.set('volta.dirty', '1'); schedule() } }
const schedule = () => { if (!timer) timer = setTimeout(() => { timer = 0; push() }, Math.max(3000, 30000 - (Date.now() - last))) }
export const flushSave = () => { if (C.user && dirty) push() }
/** Envia o progresso. Se outro computador gravou entretanto, junta os dois e repete. */
async function push(wait) {
  if (busy) { await busy; if (!wait) return } if (!dirty || !C.user || C.lost) return
  busy = (async () => {
    for (let i = 0; i < 4; i++) {
      const s = store.get('volta.save') || '{}'; dirty = false; const r = await fetch('/api/save', { method: 'PUT', headers: { 'x-jogador': key, 'x-rev': store.get('volta.rev') || '0' }, body: await zip(s) }); last = Date.now()
      if (r.ok) { store.set('volta.rev', String((await r.json()).rev)); if (!dirty) store.set('volta.dirty', null); return } if (r.status === 401) sessionLost(); if (r.status !== 409) throw new Error(r.status)
      dirty = true; const f = await fetchSave(); store.set('volta.save', JSON.stringify(mix(parse(store.get('volta.save')), f.save || {}))); store.set('volta.rev', String(f.rev))
    }
  })().catch(() => { dirty = true; last = Date.now(); if (!C.lost) schedule() }); await busy; busy = null
}
