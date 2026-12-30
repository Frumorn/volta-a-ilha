// Obstaculos das etapas dos jogadores: aqui guardam-se e desenham-se na cena do motor. As paredes sao dele: recebe-as no comando "bars" e trata dos choques na fisica do carro.
// Um obstaculo e uma lista de barreiras [x, z, rumo]: uma so (barreira) ou tres desencontradas (chicane). Cada uma tapa a metade direita da estrada, vista nesse rumo.
// As que se poem a mao na vista real sao [x, z, rumo, altura]: ficam exatamente ali, com tres metros.
import { S } from './state.js'
export const MAX = 60, EDGE = 40, GAP = 40
const IN = .4, OUT = .7, HT = .95, DEEP = .3, STEP = 14, FREE = 1.5, CLEAR = 15, ROAM = 160 // folga ao eixo, o que entra pela berma, altura e meia espessura da barreira, metros entre as de uma chicane; meia largura das livres, distancia delas as pontas e ate onde se desliza a vista

// ---------- percurso: pontos seguidos [x, z, x, z...] ----------
/** Ponto do percurso mais perto de (x, z): distancia d, metros desde a partida s, rumo a e lado (1 direita, -1 esquerda). */
export function along(L, x, z) {
  let best = { d: Infinity }, s = 0
  for (let i = 0; i + 3 < L.length; i += 2) {
    const dx = L[i + 2] - L[i], dz = L[i + 3] - L[i + 1], n = Math.hypot(dx, dz); if (!n) continue
    const f = Math.max(0, Math.min(1, ((x - L[i]) * dx + (z - L[i + 1]) * dz) / (n * n))), px = L[i] + dx * f, pz = L[i + 1] + dz * f, d = Math.hypot(x - px, z - pz)
    if (d < best.d) best = { d, s: s + n * f, x: px, z: pz, a: Math.atan2(dx, dz), side: (z - pz) * dx - (x - px) * dz >= 0 ? 1 : -1 }; s += n
  }
  best.len = s; return best
}
export function at(L, s) {
  let i = 0; for (; i + 5 < L.length; i += 2) { const n = Math.hypot(L[i + 2] - L[i], L[i + 3] - L[i + 1]); if (s <= n) break; s -= n }
  const dx = L[i + 2] - L[i], dz = L[i + 3] - L[i + 1], f = Math.max(0, Math.min(1, s / (Math.hypot(dx, dz) || 1))); return [L[i] + dx * f, L[i + 1] + dz * f, Math.atan2(dx, dz)]
}
const piece = ([x, z, a], side) => { if (side < 0) a += Math.PI; return [+x.toFixed(1), +z.toFixed(1), +Math.atan2(Math.sin(a), Math.cos(a)).toFixed(3)] }
export const make = (kind, L, p) => kind === 'chicane' ? [-1, 0, 1].map(k => piece(at(L, p.s + k * STEP), k ? p.side : -p.side)) : [piece([p.x, p.z, p.a], p.side)]
export const middle = o => o[o.length >> 1]
/** Se o percurso mudou, ficam so os obstaculos que ainda estao nele. */
export const keep = (O, L) => O.filter(o => { const [x, z, , y] = middle(o), p = along(L, x, z); if (y !== undefined) return p.d < ROAM && [0, L.length - 2].every(i => Math.hypot(L[i] - x, L[i + 1] - z) > CLEAR); return p.d < 3 && p.s >= EDGE && p.s <= p.len - EDGE })

// ---------- estradas: altura e meia largura, do mesmo ficheiro que o motor usa ----------
let raw = null, R = null, fixes = null, send = () => {}
/** Como falar com o motor: o comando bars poe as paredes, heights pede as alturas que ele corrigiu, put muda o carro de sitio (so em modo foto). */
export const wire = f => { send = f }
/** Alturas que o motor acertou nos cruzamentos, em pares [ponto, altura]. */
export const heights = a => { fixes = a; fix() }
const fix = () => { if (!R || !fixes) return; for (let i = 0; i < fixes.length; i += 2) R.y[fixes[i]] = fixes[i + 1]; fixes = null }
export const roads = b => { raw = b }
const load = () => { R = decode(); fix() }
function decode() { // quatro series (x, z, altura, meia largura) em passos de 5 cm: diferencas em varint, duplas nas tres primeiras
  const D = new DataView(raw.buffer, raw.byteOffset, raw.byteLength), h = Array.from({ length: 7 }, (_, i) => D.getInt32(i * 4, true)), t = 28 + h[2] + h[1] * 8, last = []; let n = 0
  for (let i = 0; i < h[0]; i++) last.push(n += D.getUint16(t + i * 3, true) + 1)
  let o = t + h[0] * 3; const out = []
  for (let k = 0; k < 4; k++) {
    const v = new Float32Array(n); let w = 0, end = 0, a = 0, d = 0
    for (let i = 0; i < n; i++) { let q = 0, sh = 0, c; do { c = raw[o++]; q |= (c & 127) << sh; sh += 7 } while (c & 128); q = q >>> 1 ^ -(q & 1); if (i === end) { a = q; d = 0; end = last[w++] } else { d = k < 3 ? d + q : q; a += d } v[i] = a * (k === 1 ? -.05 : .05) }
    out.push(v)
  }
  const stop = new Uint8Array(n); for (const i of last) stop[i - 1] = 1; raw = null; return { x: out[0], z: out[1], y: out[2], w: out[3], stop }
}
/** Altura e meia largura da estrada em (x, z) com este rumo (o rumo distingue as que passam por cima ou por baixo). */
export function ground(x, z, a) {
  if (!R) { if (!raw) return null; load() } const { x: X, z: Z, y: Y, w, stop } = R, sx = Math.sin(a), sz = Math.cos(a); let best = null, bd = 6
  for (let i = 0; i < X.length - 1; i++) {
    if (Math.abs(X[i] - x) > 20 || Math.abs(Z[i] - z) > 20 || stop[i]) continue; const dx = X[i + 1] - X[i], dz = Z[i + 1] - Z[i], n = Math.hypot(dx, dz); if (!n || Math.abs(dx * sx + dz * sz) < n * .8) continue
    const f = Math.max(0, Math.min(1, ((x - X[i]) * dx + (z - Z[i]) * dz) / (n * n))), d = Math.hypot(x - X[i] - dx * f, z - Z[i] - dz * f); if (d < bd) { bd = d; best = { y: Y[i] + (Y[i + 1] - Y[i]) * f, w: w[i] } }
  }
  return best
}

/** Estrada mais perto de (x, z), em qualquer rumo, a uma altura parecida com y: altura, meia largura e distancia ao eixo. */
let patch = { x: 1e9, z: 0, L: [] }
export function nearRoad(x, z, y) {
  if (!R) { if (!raw) return null; load() } const { x: X, z: Z, y: Y, w, stop } = R
  if (Math.hypot(x - patch.x, z - patch.z) > 80) { patch = { x, z, L: [] }; for (let i = 0; i < X.length - 1; i++) if (!stop[i] && Math.abs(X[i] - x) < 130 && Math.abs(Z[i] - z) < 130) patch.L.push(i) }
  let best = null; for (const i of patch.L) {
    const dx = X[i + 1] - X[i], dz = Z[i + 1] - Z[i], n = dx * dx + dz * dz; if (!n) continue; const f = Math.max(0, Math.min(1, ((x - X[i]) * dx + (z - Z[i]) * dz) / n)), h = Y[i] + (Y[i + 1] - Y[i]) * f; if (Math.abs(h - y) > 15) continue
    const d = Math.hypot(x - X[i] - dx * f, z - Z[i] - dz * f); if (!best || d - w[i] < best.d - best.w) best = { y: h, w: w[i], d }
  }
  return best
}

// ---------- em jogo ----------
export let bars = []
/** Poe de pe as barreiras de uma etapa; sem lista, tira-as. As livres [x, z, rumo, altura] ficam onde estao; as outras encostam-se a direita do eixo. */
export function start(list) {
  const had = bars.length; bars = (list || []).flatMap(o => o.flatMap(q => {
    const [x, z, a, y] = q, fx = Math.sin(a), fz = Math.cos(a); if (y !== undefined) return [{ o, road: q, x, z, y, fx, fz, h: FREE }]
    const g = ground(x, z, a); if (!g) return []; const h = (g.w + OUT - IN) / 2, m = IN + h; return [{ o, road: q, x: x - fz * m, z: z + fx * m, y: g.y, fx, fz, h }]
  }))
  if (had || bars.length) send('bars', ...bars.flatMap(b => [b.x, b.z, b.y, b.fx, b.fz, b.h]))
}

// ---------- por barreiras a mao, na vista real ----------
/** on: a editar; a: rumo da proxima; ghost: a que se ve por baixo do rato; over: a que esta debaixo dele e sai com um toque. */
export const hand = { on: false, a: 0, ghost: null, over: null, home: null, ends: [], ok: false }
export function openHand(a, home, ends) { Object.assign(hand, { on: true, a, ghost: null, over: null, home, ends, ok: false, car: null }) }
export const shutHand = () => { hand.on = false; hand.car = hand.ghost = hand.over = null }
const camera = () => { const V = G.v; return [0, 1, 2].map(i => -(V[i * 4] * V[12] + V[i * 4 + 1] * V[13] + V[i * 4 + 2] * V[14])) }
/** Sitio da estrada debaixo de um ponto do ecra (0 a 1). */
export function under(sx, sy) {
  const V = G.v, c = camera(), a = (sx * 2 - 1) / G.p[0], b = (1 - sy * 2) / G.p[5], d = [0, 1, 2].map(i => V[i * 4] * a + V[i * 4 + 1] * b - V[i * 4 + 2]); if (d[1] > -.05) return null
  let y = hand.home[2], g = null, x, z; for (let n = 0; n < 4; n++) { const t = (y - c[1]) / d[1]; x = c[0] + d[0] * t + G.org[0]; z = c[2] + d[2] * t + G.org[1]; g = nearRoad(x, z, y); if (!g) break; y = g.y } return { x, z, y, g }
}
export function point(sx, sy) {
  const p = under(sx, sy); hand.ghost = hand.over = null; hand.ok = false; if (!p) return; const b = bars.find(b => Math.abs((p.x - b.x) * b.fx + (p.z - b.z) * b.fz) < .8 && Math.abs(-(p.x - b.x) * b.fz + (p.z - b.z) * b.fx) < b.h); if (b) { hand.over = b; return }
  hand.ok = !!p.g && p.g.d < p.g.w + 5 && hand.ends.every(([x, z]) => Math.hypot(x - p.x, z - p.z) > CLEAR); hand.ghost = { x: p.x, z: p.z, y: p.y, h: FREE }
}
export const free = () => { const { x, z, y } = hand.ghost, a = Math.atan2(Math.sin(hand.a), Math.cos(hand.a)); return [[+x.toFixed(2), +z.toFixed(2), +a.toFixed(3), +y.toFixed(1)]] }
/** Metros de estrada que cabem num pixel do ecra. */
export const perPixel = () => 2 * Math.max(5, camera()[1] - hand.home[2]) / (G.p[5] * innerHeight || 1)
/** Desliza a vista: a camara segue o carro, por isso e ele que anda (right e up em metros, no sentido do ecra). */
export function pan(M, right, up) {
  if (hand.car && !right && !up) return; if (!hand.car) { const q = M._webMe() >> 2, F = M.HEAPF32; if (!F[q]) return; hand.car = [F[q], F[q + 2]]; hand.pos = hand.car } const V = G.v, n = Math.hypot(V[1], V[9]) || 1, m = Math.hypot(V[0], V[8]) || 1, H = hand.home; let x = hand.pos[0] + V[0] / m * right + V[1] / n * up, z = hand.pos[1] + V[8] / m * right + V[9] / n * up
  const d = Math.hypot(x - H[0], z - H[1]); if (d > ROAM) { x = H[0] + (x - H[0]) * ROAM / d; z = H[1] + (z - H[1]) * ROAM / d } const g = nearRoad(x, z, H[2]); if (g) H[2] = g.y
  hand.pos = [x, z]; send('put', x, H[2] + .6, z)
}

// ---------- desenho em 3D, dentro da cena do motor ----------
const VS = `#version 300 es
precision highp float; uniform mat4 v,p; uniform vec3 at,f,dim; out vec3 q,n;
void main(){ int s=gl_VertexID/6,c=gl_VertexID%6; vec2 e=vec2(c==1||c==3||c==4,c==2||c==3||c==5)*2.-1.; float g=float(s%2)*2.-1.; vec3 o,m; int k=s/2;
 if(k==0){ o=vec3(g,e); m=vec3(g,0.,0.); } else if(k==1){ o=vec3(e.x,g,e.y); m=vec3(0.,g,0.); } else { o=vec3(e,g); m=vec3(0.,.35,g); }
 float up=o.y*.5+.5; q=vec3(o.x*dim.x,mix(-.5,dim.y,up),o.z*dim.z*mix(1.,.5,up)); vec3 r=vec3(-f.z,0.,f.x); n=normalize(r*m.x+vec3(0.,m.y,0.)+f*m.z); gl_Position=p*v*vec4(at+r*q.x+vec3(0.,q.y,0.)+f*q.z,1.); }`
const FS = `#version 300 es
precision highp float; uniform vec4 sun,tint; uniform float haze; in vec3 q,n; out vec4 o;
void main(){ vec3 c=mix(vec3(.80,.07,.09),vec3(.95,.93,.88),step(.5,fract((q.x+q.y*.5)/.9))); c*=mix(.55,1.,smoothstep(-.1,.35,q.y))*(.62+.38*max(dot(normalize(n),sun.xyz),0.))*sun.w; o=vec4(mix(mix(c,vec3(.72,.76,.79)*sun.w,haze),tint.rgb,tint.a),1.); }`
const G = { v: new Float32Array(16), p: new Float32Array(16), org: [0, 0], sun: [0, 1, 0] }
/** Escuta o contexto WebGL do motor: aprende a camara e desenha as barreiras no fim da cena, com a profundidade ja feita. */
export function hook(cv) {
  const get = cv.getContext; cv.getContext = function (...a) { const g = get.apply(this, a); if (g && !g.volta) { g.volta = true; listen(g) } return g }
}
function listen(g) {
  const real = k => g[k].bind(g), loc = real('getUniformLocation'), mat = real('uniformMatrix4fv'), bind = real('bindFramebuffer'), names = { viewMatrix: 'v', projectionMatrix: 'p', uOrg: 'org', uSun: 'sun', modelViewMatrix: 'mv', m: 'm' }, none = new Float32Array(16); let fb = null, due = false, prog = null
  g.getUniformLocation = (p, n) => { const l = loc(p, n); if (l && names[n]) l.volta = names[n]; return l }
  /** Peca do carro parado? Com o jogo em pausa o desenho dele fica onde estava. Enquanto se poem barreiras nao aparece, para nao tapar a estrada. */
  const parked = (k, d, o) => { const V = G.v, a = d[o + 12], b = d[o + 13], c = d[o + 14], p = i => k === 'm' ? d[o + 12 + i] : V[i * 4] * (a - V[12]) + V[i * 4 + 1] * (b - V[13]) + V[i * 4 + 2] * (c - V[14]); return Math.hypot(p(0) + G.org[0] - hand.car[0], p(2) + G.org[1] - hand.car[1]) < 3 && p(1) !== 0 }
  g.uniformMatrix4fv = (l, t, d, o = 0, n) => { const k = l?.volta; if (k === 'mv' || k === 'm') { if (hand.car && parked(k, d, o)) return mat(l, t, none) } else if (k) { for (let i = 0; i < 16; i++) G[k][i] = d[o + i]; if (k === 'v' && fb && (bars.length || hand.ghost)) due = true } n === undefined ? mat(l, t, d, o) : mat(l, t, d, o, n) }
  for (const [f, n] of [['uniform2f', 2], ['uniform3f', 3]]) { const r = real(f); g[f] = (l, ...a) => { if (l?.volta) G[l.volta] = a; r(l, ...a) }; const rv = real(f + 'v'); g[f + 'v'] = (l, d, o = 0, m) => { if (l?.volta) G[l.volta] = Array.from({ length: n }, (_, i) => d[o + i]); m === undefined ? rv(l, d, o) : rv(l, d, o, m) } }
  g.bindFramebuffer = (t, f) => { if (due) { due = false; if (G.p[11] === -1) paint() } bind(t, f); if (t !== g.READ_FRAMEBUFFER) fb = f }
  function paint() {
    if (!prog) { const s = (t, c) => { const q = g.createShader(t); g.shaderSource(q, c); g.compileShader(q); return q }, P = g.createProgram(); g.attachShader(P, s(g.VERTEX_SHADER, VS)); g.attachShader(P, s(g.FRAGMENT_SHADER, FS)); g.linkProgram(P); if (!g.getProgramParameter(P, g.LINK_STATUS)) { console.error(g.getProgramInfoLog(P)); bars = []; return } prog = { P, vao: g.createVertexArray() }; for (const k of ['v', 'p', 'at', 'f', 'dim', 'sun', 'haze', 'tint']) prog[k] = loc(P, k) }
    const cam = camera(), show = hand.ghost ? [...bars, { ...hand.ghost, fx: Math.sin(hand.a), fz: Math.cos(hand.a), tint: hand.ok ? [.35, .9, .5, .45] : [.15, .02, .03, .7] }] : bars, far = S.set.wx === 'mist' ? 300 : 700, near = show.map(b => [b, Math.hypot(b.x - G.org[0] - cam[0], b.y - cam[1], b.z - G.org[1] - cam[2])]).filter(q => q[1] < far); if (!near.length) return
    const use = g.getParameter(g.CURRENT_PROGRAM), vao = g.getParameter(g.VERTEX_ARRAY_BINDING), dm = g.getParameter(g.DEPTH_WRITEMASK), df = g.getParameter(g.DEPTH_FUNC), cm = g.getParameter(g.COLOR_WRITEMASK), caps = [[g.DEPTH_TEST, 1], [g.CULL_FACE, 0], [g.BLEND, 0], [g.POLYGON_OFFSET_FILL, 0]].map(([c, on]) => [c, on, g.isEnabled(c)]), flip = (c, on) => on ? g.enable(c) : g.disable(c)
    for (const [c, on] of caps) flip(c, on); g.depthMask(true); g.depthFunc(g.LEQUAL); g.colorMask(true, true, true, true); g.useProgram(prog.P); g.bindVertexArray(prog.vao); mat(prog.v, false, G.v); mat(prog.p, false, G.p); g.uniform4f(prog.sun, ...G.sun, Math.max(.22, Math.min(1, .3 + G.sun[1] * 2.5)))
    for (const [b, d] of near) { g.uniform3f(prog.at, b.x - G.org[0], b.y, b.z - G.org[1]); g.uniform3f(prog.f, b.fx, 0, b.fz); g.uniform3f(prog.dim, b.h, HT, DEEP); g.uniform4f(prog.tint, ...(b === hand.over ? [1, .85, .1, .6] : b.tint || [0, 0, 0, 0])); g.uniform1f(prog.haze, Math.min(1, (d / far) ** 2)); g.drawArrays(g.TRIANGLES, 0, 36) }
    g.useProgram(use); g.bindVertexArray(vao); g.depthMask(dm); g.depthFunc(df); g.colorMask(...cm); for (const [c, , on] of caps) flip(c, on)
  }
}
