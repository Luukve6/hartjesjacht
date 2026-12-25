import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { kiesRondes, jaarKeuzes, telRonde, telDief, schoonPin, maakPin } from '../spel.js';
import { leesBestand, leesLinks } from '../tiktok.js';
import { Spel, antwoord } from '../host.js';

const id = n => String(7000000000000000000n + BigInt(n));
const link = n => `https://www.tiktokv.com/share/video/${id(n)}/`;
const json = JSON.stringify({ 'Likes and Favorites': { 'Like List': { ItemFavoriteList: [{ date: '2023-05-01 10:00:00', link: link(1) }, { date: '2023-05-01 10:00:00', link: link(1) }] }, 'Favorite Videos': { FavoriteVideoList: [{ Date: '2022-01-01 10:00:00', Link: link(2) }] } }, 'Watch History': { VideoList: [{ Date: '2022-01-01', Link: link(9) }] } });

function zip(naam, inhoud) {
  const n = Buffer.from(naam), d = deflateRawSync(Buffer.from(inhoud));
  const k = Buffer.alloc(30); k.writeUInt32LE(0x04034b50, 0); k.writeUInt16LE(8, 8); k.writeUInt16LE(n.length, 26);
  const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(d.length, 20); c.writeUInt16LE(n.length, 28);
  const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt32LE(46 + n.length, 12); e.writeUInt32LE(30 + n.length + d.length, 16);
  return new File([k, n, d, c, n, e], 'tiktok.zip');
}

test('leest json, zip en txt; kijkgeschiedenis telt niet mee', async () => {
  for (const f of [new File([json], 'user_data.json'), zip('user_data_tiktok.json', json)]) {
    const v = await leesBestand(f);
    assert.deepEqual(v, { hartjes: [{ id: id(1), d: '2023-05-01' }], bewaard: [{ id: id(2), d: '2022-01-01' }], gedeeld: [] });
  }
  const t = await leesBestand(zip('Your Activity/Like List.txt', `Date: 2021-02-03 10:00:00 UTC\nLink: ${link(5)}\n`));
  assert.deepEqual(t.hartjes, [{ id: id(5), d: '2021-02-03' }]);
  await assert.rejects(leesBestand(new File(['{}'], 'a.json')), /Geen likes/);
  await assert.rejects(leesBestand(new File(['kapot'], 'a.json')), /geen leesbaar/);
});

test('geplakte links', async () => {
  globalThis.fetch = async u => new Response(decodeURIComponent(u).endsWith('ZGgoed/') ? JSON.stringify({ embed_product_id: id(4) }) : '{}');
  const r = await leesLinks(`kijk https://www.tiktok.com/@a/video/${id(3)}?x=1 en https://vm.tiktok.com/ZGgoed/ en https://vm.tiktok.com/ZGfout/`);
  assert.deepEqual([r.items.map(v => v.id), r.mislukt], [[id(3), id(4)], 1]);
});

test('rondes: geen dubbele video, eerlijk verdeeld', () => {
  const r = kiesRondes({ a: [1, 2, 3, 4].map(n => ({ id: id(n) })), b: [1, 5, 6].map(n => ({ id: id(n) })) }, 4);
  assert.equal(new Set(r.map(x => x.video)).size, 4);
  assert.equal(r.filter(x => x.eigenaren[0] === 'a').length, 2);
  assert.equal(kiesRondes({ a: [] }, 5).length, 0);
});

test('jaren en codes', () => {
  assert.equal(jaarKeuzes(2023, 2026).length, 4);
  assert.ok(jaarKeuzes(2018, 2026).includes('2018'));
  assert.equal(schoonPin(' ab-c12x'), 'ABC12');
  assert.match(maakPin(), /^[A-Z2-9]{5}$/);
});

test('punten: snel, reeks en foppen', () => {
  const sp = [{ id: 'a', reeks: 2 }, { id: 'b', reeks: 1 }, { id: 'c', reeks: 0 }];
  const u = telRonde({ modus: 'wie', eigenaren: ['a'], goed: ['a'], duur: 1000 }, sp, { b: { keuze: 'a', ms: 500 }, c: { keuze: 'b', ms: 0 } });
  assert.deepEqual([u.a.punten, u.a.reeks, u.b.punten, u.b.reeks, u.c.punten], [150, 2, 850, 2, 0]);
});

async function speel(aantal, keuze = {}) {
  const spel = new Spel('ABCDE', { wacht: 300 }), g = [];
  for (let i = 0; i < aantal; i++) {
    const p = { videos: { hartjes: [0, 1, 2, 3, 4, 5].map(n => ({ id: id(i * 10 + n), d: '2022-01-01' })), bewaard: [], gedeeld: [] } };
    p.lijn = { send: d => { if (d.t === 'stand') p.stand = structuredClone(d); else if (d.nr) queueMicrotask(() => spel.bericht(p.lijn, { t: 'antwoord', nr: d.nr, items: antwoord(d, p.videos) })); } };
    p.hallo = () => spel.bericht(p.lijn, { t: 'hallo', geheim: 'geheim-geheim' + i, naam: 'S' + i, dier: '🦊' });
    p.hallo(); g.push(p);
  }
  spel.zet({ modus: 'wie', rondes: 5, ...keuze });
  await spel.start();
  return { spel, g };
}

test('heel spel: dader blijft geheim tot de onthulling', async () => {
  const { spel, g } = await speel(3);
  for (let r = 0; r < 5; r++) {
    const dader = spel.r.eigenaren[0];
    for (const p of g) {
      assert.equal(p.stand.fase, 'ronde');
      assert.ok(!('eigenaren' in p.stand) && !('goed' in p.stand));
      assert.equal(p.stand.vanMij, p.stand.ik === dader);
    }
    for (const p of g) spel.bericht(p.lijn, { t: 'stem', ronde: r, keuze: dader });
    assert.equal(g[0].stand.fase, 'uitslag');
    spel.volgende();
  }
  assert.equal(g[0].stand.fase, 'eind');
  assert.ok(g.some(p => p.stand.spelers.find(s => s.id === p.stand.ik).score > 0));
  spel.opnieuw(); assert.equal(g[0].stand.fase, 'lobby'); spel.stop();
});

test('ongeldige stemmen, terugkomen, kapotte video, te weinig spelers', async () => {
  const { spel, g } = await speel(3);
  const jager = g.find(p => !p.stand.vanMij);
  for (const m of [{ ronde: 0, keuze: 'x' }, { ronde: 3, keuze: 'p1' }, { ronde: 0, keuze: jager.stand.ik }]) spel.bericht(jager.lijn, { t: 'stem', ...m });
  assert.equal(Object.keys(spel.stemmen).length, 0);
  const wasId = g[1].stand.ik; spel.weg(g[1].lijn); assert.equal(spel.spelers.length, 3);
  g[1].hallo(); assert.equal(g[1].stand.ik, wasId);
  const oud = spel.r.video; spel.bericht(g[0].lijn, { t: 'stuk', ronde: 0, video: oud });
  assert.notEqual(spel.r.video, oud); assert.equal(spel.nr, 0); spel.stop();
  const twee = await speel(2); assert.match(twee.g[0].stand.melding, /3 spelers/); twee.spel.stop();
  const jaar = await speel(2, { modus: 'jaar' }); assert.equal(jaar.g[0].stand.fase, 'ronde'); assert.ok(jaar.g[0].stand.opties.includes('2022')); jaar.spel.stop();
});

test('Hartendief: punten', () => {
  const u = telDief({ a: 'b', b: 'a' }, { a: '1', b: '2' }, { a: '2', b: '3' }, [{ id: 'a', reeks: 1 }, { id: 'b', reeks: 2 }]);
  assert.deepEqual([u.a.punten, u.a.reeks, u.b.punten, u.b.reeks], [800, 2, 0, 0]);
  const niets = telDief({ a: 'b', b: 'a' }, {}, {}, [{ id: 'a', reeks: 1 }, { id: 'b', reeks: 0 }]);
  assert.deepEqual([niets.a.goed, niets.a.punten, niets.a.reeks], [null, 0, 1]);
});

test('Hartendief: twee spelers met eigen videos, keuze blijft geheim', async () => {
  const { spel, g } = await speel(2, { modus: 'dief' });
  const [a, b] = g, stem = (p, keuze, stap) => spel.bericht(p.lijn, { t: 'stem', ronde: 0, keuze, stap });
  spel.bericht(b.lijn, { t: 'lengte', video: a.stand.video, s: 90 }); assert.equal(a.stand.duur, 30000);
  spel.bericht(a.lijn, { t: 'lengte', video: a.stand.video, s: 90 }); assert.ok(a.stand.duur >= 100000);
  assert.ok([...a.videos.hartjes, ...b.videos.hartjes].some(v => v.id === a.stand.video)); assert.equal(a.stand.doel, b.stand.ik);
  stem(a, '1', 'hart'); stem(a, '3', 'hart');
  assert.equal(a.stand.mijnHart, '1'); assert.equal(a.stand.mijnStem, null);
  assert.ok(!('eigen' in b.stand) && b.stand.mijnHart === null);
  stem(b, '2', 'hart'); stem(b, '1', 'gok'); assert.equal(a.stand.fase, 'ronde');
  stem(a, '4', 'gok'); assert.equal(a.stand.fase, 'uitslag');
  assert.deepEqual([a.stand.uitslag.p1.punten, a.stand.uitslag.p2.punten], [0, 700]);
  spel.stop();
});
