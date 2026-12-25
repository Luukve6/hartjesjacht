// Leest het gegevensbestand van TikTok (.zip, .json of .txt). Alles blijft op dit toestel.
const VIDEO = /\/(?:video|photo|v1)\/(\d{15,21})/;
export const BRONNEN = ['hartjes', 'bewaard', 'gedeeld'];
const leeg = () => ({ hartjes: [], bewaard: [], gedeeld: [] });

export function soortVan(naam) {
  if (/like\s*list|^likes?$|liked[\s_]*videos/i.test(naam)) return 'hartjes';
  if (/favou?rite\s*videos?(list)?/i.test(naam)) return 'bewaard';
  if (/repost/i.test(naam)) return 'gedeeld';
  return null;
}

export const idUitLink = t => VIDEO.exec(t)?.[1] ?? null;

function loop(knoop, soort, uit) {
  if (Array.isArray(knoop)) return knoop.forEach(k => loop(k, soort, uit));
  if (!knoop || typeof knoop !== 'object') return;
  if (soort) {
    const waarden = Object.values(knoop).filter(w => typeof w === 'string');
    const id = waarden.map(idUitLink).find(Boolean);
    if (id) return void uit[soort].push({ id, d: waarden.map(w => /^\d{4}-\d\d-\d\d/.exec(w)?.[0]).find(Boolean) || '' });
  }
  for (const [naam, w] of Object.entries(knoop)) loop(w, soortVan(naam) || soort, uit);
}

function leesTekst(naam, tekst, uit) {
  if (/\.json$/i.test(naam)) return loop(JSON.parse(tekst), soortVan(naam.split('/').pop().replace(/\.json$/i, '')), uit);
  const soort = soortVan(naam.split('/').pop().replace(/\.txt$/i, ''));
  if (!soort) return;
  let d = '';
  for (const regel of tekst.split(/\r?\n/)) {
    d = /(\d{4}-\d\d-\d\d)/.exec(regel)?.[1] ?? d;
    const id = idUitLink(regel);
    if (id) { uit[soort].push({ id, d }); d = ''; }
  }
}

async function* bestandenUitZip(bestand) {
  const staart = new DataView(await bestand.slice(Math.max(0, bestand.size - 65557)).arrayBuffer());
  let e = staart.byteLength - 22;
  while (e >= 0 && staart.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Dit zip-bestand is beschadigd of niet compleet.');
  const begin = staart.getUint32(e + 16, true), lengte = staart.getUint32(e + 12, true);
  if (begin === 0xffffffff) throw new Error('Dit zip-bestand is te groot. Kies het json-bestand dat erin zit.');
  const lijst = new DataView(await bestand.slice(begin, begin + lengte).arrayBuffer());
  for (let p = 0; p + 46 <= lijst.byteLength && lijst.getUint32(p, true) === 0x02014b50;) {
    const [methode, klein, n, x, c, plek] = [lijst.getUint16(p + 10, true), lijst.getUint32(p + 20, true),
      lijst.getUint16(p + 28, true), lijst.getUint16(p + 30, true), lijst.getUint16(p + 32, true), lijst.getUint32(p + 42, true)];
    const naam = new TextDecoder().decode(new Uint8Array(lijst.buffer, p + 46, n));
    p += 46 + n + x + c;
    if (!/\.(json|txt)$/i.test(naam)) continue;
    const kop = new DataView(await bestand.slice(plek, plek + 30).arrayBuffer());
    const start = plek + 30 + kop.getUint16(26, true) + kop.getUint16(28, true);
    const data = bestand.slice(start, start + klein);
    yield [naam, await (methode === 0 ? data.text() : new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text())];
  }
}

export const uitBron = (videos, bron) => BRONNEN.includes(bron) ? videos[bron] : uniek(BRONNEN.flatMap(b => videos[b]));
const uniek = lijst => [...new Map(lijst.map(v => [v.id, v])).values()];

export async function leesBestand(bestand) {
  const uit = leeg();
  const kop = new Uint8Array(await bestand.slice(0, 2).arrayBuffer());
  if (kop[0] === 0x50 && kop[1] === 0x4b) for await (const [n, t] of bestandenUitZip(bestand)) leesTekst(n, t, uit);
  else {
    try { leesTekst(bestand.name, await bestand.text(), uit); }
    catch { throw new Error('Dit bestand is geen leesbaar TikTok-bestand.'); }
  }
  for (const b of BRONNEN) uit[b] = uniek(uit[b]);
  if (!BRONNEN.some(b => uit[b].length)) throw new Error('Geen likes gevonden. Kies bij TikTok voor alle gegevens, of in elk geval voor je activiteit.');
  return uit;
}

// Korte links (vm.tiktok.com) bevatten geen videonummer; TikTok's openbare oEmbed zoekt dat op.
async function zoekKort(link) {
  try {
    const a = await fetch('https://www.tiktok.com/oembed?url=' + encodeURIComponent(link), { signal: AbortSignal.timeout(8000) });
    const j = await a.json(), id = String(j.embed_product_id ?? '');
    return /^\d{15,21}$/.test(id) ? id : idUitLink(String(j.html));
  } catch { return null; }
}

export async function leesLinks(tekst) {
  const links = [...new Set(tekst.match(/https?:\/\/[^\s"'<>]+/g) || [])].slice(0, 100);
  const ids = [];
  let mislukt = 0;
  for (const l of links) {
    const id = idUitLink(l) ?? (/\/\/(vm|vt)\.tiktok\.com\/|tiktok\.com\/t\//.test(l) ? await zoekKort(l) : null);
    id ? ids.push(id) : mislukt++;
  }
  return { items: uniek(ids.map(id => ({ id, d: '' }))), mislukt };
}

function db() {
  return new Promise((ok, fout) => {
    const v = indexedDB.open('hartjesjacht', 1);
    v.onupgradeneeded = () => v.result.createObjectStore('kast');
    v.onsuccess = () => ok(v.result);
    v.onerror = () => fout(v.error);
  });
}
async function kast(modus, doe) {
  const d = await db();
  return new Promise((ok, fout) => {
    const t = d.transaction('kast', modus), v = doe(t.objectStore('kast'));
    t.oncomplete = () => { d.close(); ok(v.result); };
    t.onerror = t.onabort = () => { d.close(); fout(t.error); };
  });
}
export const laadVideos = async () => ({ ...leeg(), ...(await kast('readonly', k => k.get('videos'))) });
export const bewaarVideos = v => kast('readwrite', k => k.put(v, 'videos'));
export const wisVideos = () => kast('readwrite', k => k.delete('videos'));
export function voegSamen(a, b) {
  const uit = leeg();
  for (const s of BRONNEN) uit[s] = uniek([...a[s], ...b[s]]);
  return uit;
}
