// Worker: descarrega e descomprime um pacote de dados sem prender a pagina.
import { XzReadableStream } from 'xz-decompress'
onmessage = async ({ data: { url, raw, i } }) => {
  try {
    const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`)
    let got = 0
    const count = new TransformStream({ transform(c, k) { got += c.byteLength; postMessage({ i, got }); k.enqueue(c) } })
    const rd = new XzReadableStream(r.body.pipeThrough(count)).getReader(), out = new Uint8Array(raw); let o = 0
    for (;;) { const { done, value } = await rd.read(); if (done) break; out.set(value, o); o += value.length }
    if (o !== raw) throw new Error(`${url}: tamanho errado`)
    postMessage({ i, out }, [out.buffer])
  } catch (e) { postMessage({ i, err: String(e) }) }
}
