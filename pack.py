#!/usr/bin/env python3
"""Junta e comprime os recursos da app para o site: menos pedidos, menos bytes, nomes com hash para ficarem em cache para sempre."""
import gzip, hashlib, io, json, lzma, os, re, shutil, struct, subprocess, zlib
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
HERE = Path(__file__).parent; ASSETS = HERE / '../app/src/main/assets'; OUT = HERE / 'public/app'

def raw(p):
    b = p.read_bytes()
    if b[:2] == b'\x1f\x8b': return gzip.decompress(b)
    return zlib.decompress(b) if p.suffix == '.z' else b

def container(files):
    """indice JSON (tamanho em 4 bytes) seguido dos ficheiros, alinhados a 8"""
    idx, body, o = [], io.BytesIO(), 0
    for n, b in files:
        idx.append([n, o, len(b)]); body.write(b); pad = -len(b) % 8; body.write(b'\0' * pad); o += len(b) + pad
    j = json.dumps(idx, separators=(',', ':')).encode(); j += b' ' * (-(len(j) + 4) % 8)
    return struct.pack('<I', len(j)) + j + body.getvalue()

def xz(b):
    c = HERE / 'build' / f'xz-{hashlib.sha256(b).hexdigest()[:16]}' # comprimir demora: guarda o que ja fez
    if not c.exists(): c.parent.mkdir(exist_ok=True); c.write_bytes(xz_(b))
    return c.read_bytes()

def xz_(b):
    return min((lzma.compress(b, format=lzma.FORMAT_XZ, check=lzma.CHECK_CRC32, filters=[{'id': lzma.FILTER_LZMA2, 'preset': 9 | lzma.PRESET_EXTREME, 'dict_size': 1 << 24, 'lc': lc, 'lp': lp, 'pb': pb}]) for lc, lp, pb in ((3, 0, 2), (0, 2, 2), (3, 0, 0))), key=len)

def put(name, ext, b):
    f = f'{name}.{hashlib.sha256(b).hexdigest()[:10]}.{ext}'; (OUT / f).write_bytes(b); return f

def main():
    shutil.rmtree(OUT, ignore_errors=True); OUT.mkdir(parents=True)
    f = lambda d, only=None, skip=(): [(f'{d}/{p.name}', raw(p)) for p in sorted((ASSETS / d).iterdir()) if (not only or p.name in only) and p.name not in skip]
    big = ('island.z', 'world.bin', 'houses.bin')
    groups = {'ilha': f('data', ('island.z',)), 'estradas': f('data', ('world.bin', 'houses.bin')), 'dados': f('data', skip=big) + f('sh'), 'carros': f('cars')}
    blobs = {k: container(v) for k, v in groups.items()}
    with ProcessPoolExecutor() as ex: packed = dict(zip(blobs, ex.map(xz, blobs.values())))
    man = {'packs': [{'f': put(k, 'xz.bin', b), 'n': len(b), 'raw': len(blobs[k])} for k, b in packed.items()]}
    tex = container([(p.stem, p.read_bytes()) for p in sorted((ASSETS / 'tex').glob('*.webp'))]); man['tex'] = {'f': put('texturas', 'bin', tex), 'n': len(tex)}
    for n in ('land', 'sea', 'cars'): man[n] = put(n, 'webp', (ASSETS / f'ui/{n}.webp').read_bytes())
    from PIL import Image
    man['carsW'], man['carsH'] = Image.open(ASSETS / 'ui/cars.webp').size
    # etapas que o servidor aceita, com os metros de cada uma
    src = (HERE / '../tools/gerar/game_src.js').read_text(encoding='utf8'); short = {i: [float(x) for x in v.split(',')] for i, v in re.findall(r'^    (\w+): \{ name: "[^"]*", ss: \[[^]]*\], short: \[([^]]*)\]', src, re.M)}; et = {}
    for g in json.loads(raw(ASSETS / 'data/stages.json')):
        et[g['id'] + '-full'] = round(len(g['x']) * 4 - 54)
        if g['id'] != 'funchal': et[g['id'] + '-short'] = round(short[g['id']][1] - short[g['id']][0] - 10)
    (HERE / 'src/etapas.json').write_text(json.dumps(et, indent=1))
    man['outline'] = (ASSETS / 'ui/outline.txt').read_text().strip()
    # letras: so o alfabeto latino, em woff2
    from fontTools import subset
    css = ''
    for p in sorted((ASSETS / 'fonts').glob('*.ttf')):
        o = subset.Options(); o.flavor = 'woff2'; o.layout_features = ['kern', 'liga', 'mark', 'ccmp', 'tnum']; t = subset.load_font(str(p), o); s = subset.Subsetter(o); s.populate(unicodes=[*range(0x20, 0x180), 0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x2026, 0x20ac, 0x2212, 0x2713, 0xb7]); s.subset(t); b = io.BytesIO(); subset.save_font(t, b, o)
        m = re.match(r'barlow_(condensed_)?(\d+)(i?)', p.stem); css += f"@font-face{{font-family:'{'BC' if m[1] else 'B'}';font-weight:{m[2]};font-style:{'italic' if m[3] else 'normal'};font-display:swap;src:url(/app/{put(p.stem, 'woff2', b.getvalue())}) format('woff2')}}\n"
    # textos: os mesmos da app
    kt = (HERE / '../app/src/main/java/pt/voltaailha/app/Lang.kt').read_text(encoding='utf8'); S = r'"((?:[^"\\]|\\.)*)"'; un = lambda s: json.loads(f'"{s}"')
    about = un(re.search(r'const val ABOUT = ' + S, kt)[1]); pt = {un(a): un(b) for a, b in re.findall(S + r' to ' + S, kt)}; pt[about] = un(re.search(r'ABOUT to ' + S, kt)[1])
    B = HERE / 'build'; B.mkdir(exist_ok=True); (B / 'lang.json').write_text(json.dumps({'about': about, 'pt': pt}, ensure_ascii=False)); 
    man['wasm'] = put('volta', 'wasm', (B / 'volta.wasm').read_bytes()); man['js'] = put('volta', 'js', (B / 'volta.js').read_bytes())
    es = lambda src, *a: subprocess.run([str(HERE / 'node_modules/.bin/esbuild'), str(HERE / src), '--bundle', '--minify', '--target=es2022', '--charset=utf8', *a], check=True, stdout=subprocess.PIPE).stdout
    man['unpack'] = put('unpack', 'js', es('src/unpack.js', '--format=iife')); man['ring'] = put('ring', 'js', es('src/ring.js', '--format=iife'))
    (B / 'manifest.json').write_text(json.dumps(man)); mainjs = put('main', 'js', es('src/main.js', '--format=iife')); style = put('style', 'css', css.encode() + es('src/style.css'))
    html = (HERE / 'src/index.html').read_text(encoding='utf8').replace('%MAIN%', mainjs).replace('%STYLE%', style)
    pre = ''.join(f'<link rel="preload" as="fetch" crossorigin href="/app/{x}">' for x in [man['wasm'], man['tex']['f']]); html = html.replace('%PRELOAD%', pre); (HERE / 'public/index.html').write_text(html, encoding='utf8')
    ver = hashlib.sha256(html.encode()).hexdigest()[:10]; (HERE / 'public/sw.js').write_text((HERE / 'src/sw.js').read_text().replace('%VER%', ver).replace('%FILES%', json.dumps(['/', *sorted('/app/' + p.name for p in OUT.iterdir())])))
    tot = sum(p.stat().st_size for p in OUT.iterdir())
    for p in sorted(OUT.iterdir(), key=lambda p: -p.stat().st_size)[:12]: print(f'{p.stat().st_size / 1024:8.0f} KB  {p.name}')
    print(f'total {tot / 1048576:.1f} MB em {len(list(OUT.iterdir()))} ficheiros')
if __name__ == '__main__': main()
