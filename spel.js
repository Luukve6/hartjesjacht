// Spelregels zonder scherm of netwerk, zodat ze los te testen zijn.
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const PIN_LENGTE = 5;
export const maakPin = () => [...crypto.getRandomValues(new Uint8Array(PIN_LENGTE))].map(b => LETTERS[b % LETTERS.length]).join('');
export const schoonPin = t => String(t).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, PIN_LENGTE);

export function schud(lijst) {
  const a = [...lijst];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Iedereen komt om de beurt aan bod; een video komt nooit twee keer.
export function kiesRondes(voorraad, aantal) {
  const stapels = schud(Object.keys(voorraad)).map(id => [id, schud(voorraad[id])]);
  const gebruikt = new Set(), rondes = [];
  while (rondes.length < aantal && stapels.some(([, s]) => s.length)) {
    for (const [eigenaar, stapel] of stapels) {
      let v;
      do v = stapel.pop(); while (v && gebruikt.has(v.id));
      if (!v || rondes.length >= aantal) continue;
      gebruikt.add(v.id);
      rondes.push({ video: v.id, datum: v.d || '', eigenaren: [eigenaar] });
    }
  }
  return rondes;
}

export function jaarKeuzes(jaar, nu = new Date().getFullYear()) {
  const alle = [];
  for (let j = Math.min(2018, jaar); j <= Math.max(nu, jaar); j++) if (j !== jaar) alle.push(j);
  const dichtbij = schud(alle).sort((a, b) => Math.abs(a - jaar) - Math.abs(b - jaar)).slice(0, 3);
  return [jaar, ...dichtbij].sort((a, b) => a - b).map(String);
}

export const puntenVoor = (ms, duur) => 500 + Math.round(500 * Math.max(0, 1 - ms / duur));

// spelers: [{id, reeks}], stemmen: {id: {keuze, ms}}. Geeft per speler {punten, goed, reeks}.
export function telRonde({ modus, eigenaren, goed, duur }, spelers, stemmen) {
  const uit = {};
  const jagers = spelers.filter(s => modus !== 'wie' || !eigenaren.includes(s.id));
  for (const s of jagers) {
    const stem = stemmen[s.id];
    const raak = !!stem && goed.includes(stem.keuze);
    const reeks = raak ? s.reeks + 1 : 0;
    uit[s.id] = { goed: raak, reeks, punten: raak ? puntenVoor(stem.ms, duur) + Math.min(reeks - 1, 3) * 100 : 0 };
  }
  // Wie zijn eigen video ziet, verdient punten aan iedereen die ernaast zit.
  const gefopt = jagers.filter(s => stemmen[s.id] && !uit[s.id].goed).length;
  for (const s of spelers) if (!uit[s.id]) uit[s.id] = { goed: null, reeks: s.reeks, punten: gefopt * 150 };
  return uit;
}

// Hartendief: doelen = {dief: slachtoffer}, eigen = eigen hartjes, gokken = wat elke dief raadde.
export function telDief(doelen, eigen, gokken, spelers) {
  const uit = {};
  for (const s of spelers) {
    const hart = eigen[doelen[s.id]], telt = hart !== undefined, raak = telt && gokken[s.id] === hart;
    const reeks = raak ? s.reeks + 1 : telt ? 0 : s.reeks;
    const dief = Object.keys(doelen).find(d => doelen[d] === s.id);
    const veilig = eigen[s.id] !== undefined && gokken[dief] !== undefined && gokken[dief] !== eigen[s.id];
    uit[s.id] = { goed: telt ? raak : null, veilig, reeks, punten: (raak ? 500 + Math.min(reeks - 1, 3) * 100 : 0) + (veilig ? 200 : 0) };
  }
  return uit;
}
