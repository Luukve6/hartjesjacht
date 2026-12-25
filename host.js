// De spelleider: houdt de stand bij en stuurt iedereen alleen wat die mag weten.
import { kiesRondes, telRonde, telDief, jaarKeuzes, schud } from './spel.js';
import { BRONNEN, uitBron } from './tiktok.js';

export const DIEREN = ['🦊', '🦉', '🐻', '🐸', '🐙', '🦔', '🐝', '🦆', '🐢', '🦄', '🐧', '🦥'];
export const MAX = 12;
const ID = /^\d{15,21}$/, DATUM = /^(\d{4}-\d\d-\d\d)?$/;

export class Spel {
  constructor(pin, { wacht = 6000 } = {}) {
    Object.assign(this, { pin, wacht, spelers: [], fase: 'lobby', teller: 0, melding: '' });
    this.keuze = { modus: 'dief', bron: 'alles', rondes: 10, seconden: 30 };
    this.hartslag = setInterval(() => this.tik(), 3000);
  }
  stop() { clearInterval(this.hartslag); clearTimeout(this.klok); this.gestopt = true; }

  tik() {
    for (const s of this.spelers) if (s.online && s.lijn.gezien && Date.now() - s.lijn.gezien > 15000) this.weg(s.lijn);
    for (const s of this.spelers) if (s.online) s.lijn.send({ t: 'ping' });
  }

  bericht(lijn, d) {
    if (d.t === 'hallo') return this.hallo(lijn, d);
    const s = this.spelers.find(x => x.lijn === lijn);
    if (!s) return;
    if (d.t === 'aantal') { s.aantal = this.schoonAantal(d.aantal); this.deel(); }
    if (d.t === 'stem') this.stem(s, d);
    // De speler van TikTok meldt zelf dat een video weg is; de host of twee gasten is genoeg.
    if (d.t === 'lengte' && s.host && d.video === this.r?.video) this.rekOp(Number(d.s));
    if (d.t === 'stuk' && d.ronde === this.nr && d.video === this.r?.video) {
      this.stuk.add(s.id);
      if (s.host || this.stuk.size > 1) this.slaOver();
    }
    if (d.t === 'antwoord' && this.vraag && d.nr === this.vraag.nr) this.vraag.klaar(s.id, d.items);
  }

  schoonAantal(a) { return Object.fromEntries(BRONNEN.map(b => [b, Math.max(0, Math.floor(Number(a?.[b])) || 0)])); }

  hallo(lijn, d) {
    if (typeof d.geheim !== 'string' || d.geheim.length < 10) return;
    let s = this.spelers.find(x => x.geheim === d.geheim);
    if (!s) {
      if (this.spelers.length >= MAX) return lijn.send({ t: 'nee', tekst: 'Dit spel zit vol.' });
      s = { id: 'p' + ++this.teller, geheim: d.geheim, score: 0, reeks: 0, host: !this.spelers.length };
      this.spelers.push(s);
    }
    s.naam = String(d.naam ?? '').trim().slice(0, 14) || 'Speler';
    s.dier = DIEREN.includes(d.dier) ? d.dier : DIEREN[0];
    s.aantal = this.schoonAantal(d.aantal);
    s.lijn = lijn;
    s.online = true;
    this.deel();
  }

  weg(lijn) {
    const s = this.spelers.find(x => x.lijn === lijn);
    if (!s || !s.online) return;
    s.online = false;
    if (this.fase === 'lobby') this.spelers = this.spelers.filter(x => x !== s);
    this.deel();
    this.klaarMetStemmen();
  }

  verwijder(id) {
    const s = this.spelers.find(x => x.id === id && !x.host);
    if (!s || this.fase !== 'lobby') return;
    s.lijn.send({ t: 'nee', tekst: 'De host heeft je uit het spel gehaald.' });
    this.spelers = this.spelers.filter(x => x !== s);
    this.deel();
  }

  zet(k) { if (this.fase === 'lobby') { Object.assign(this.keuze, k); this.melding = ''; this.deel(); } }

  // Vraagt alle telefoons iets en wacht tot iedereen antwoordt, of tot de tijd om is.
  vraagAllen(d) {
    return new Promise(ok => {
      const uit = {}, doel = this.spelers.filter(s => s.online).map(s => s.id), nr = Math.random();
      const af = () => { clearTimeout(t); this.vraag = null; ok(uit); };
      const t = setTimeout(af, this.wacht);
      this.vraag = { nr, klaar: (id, items) => { uit[id] = Array.isArray(items) ? items.slice(0, 200) : []; if (doel.every(x => uit[x])) af(); } };
      for (const s of this.spelers) if (s.online) s.lijn.send({ ...d, nr });
    });
  }

  async start() {
    if (this.fase !== 'lobby') return;
    const { modus, bron, rondes } = this.keuze, minstens = modus === 'wie' ? 3 : 2;
    const klaag = m => { this.melding = m; this.fase = 'lobby'; this.deel(); };
    if (this.spelers.length < minstens) return klaag(`Deze modus begint bij ${minstens} spelers.`);
    this.fase = 'laden'; this.melding = ''; this.deel();
    const ruw = await this.vraagAllen({ t: 'monster', bron, aantal: rondes * 2 + 10, datum: modus === 'jaar' });
    if (this.gestopt) return;
    const voorraad = {};
    for (const [id, items] of Object.entries(ruw)) voorraad[id] = items
      .filter(v => ID.test(v?.id) && DATUM.test(v.d ?? '') && (modus !== 'jaar' || v.d)).map(v => ({ id: v.id, d: v.d || '' }));
    const metVideo = Object.values(voorraad).filter(v => v.length).length;
    if (!metVideo || (modus === 'wie' && metVideo < 2)) return klaag(modus === 'jaar'
      ? 'Niemand heeft video\'s met een datum. Laad eerst een TikTok-bestand in.'
      : modus === 'dief' ? 'Nog niemand heeft eigen video\'s. Voeg ze toe op het beginscherm.' : 'Minstens twee spelers hebben video\'s nodig voor deze keuze.');
    this.lijst = kiesRondes(voorraad, rondes + 10);
    if (modus === 'wie' && this.lijst.length) {
      const heeft = await this.vraagAllen({ t: 'heeft', bron, ids: this.lijst.map(r => r.video) });
      for (const r of this.lijst) for (const [id, ids] of Object.entries(heeft)) if (ids.includes(r.video) && !r.eigenaren.includes(id)) r.eigenaren.push(id);
      // Heeft iedereen hem geliket, dan valt er niets te raden.
      this.lijst = this.lijst.filter(r => r.eigenaren.length < this.spelers.length);
    }
    if (this.gestopt) return;
    if (!this.lijst.length) return klaag('Geen bruikbare video\'s gevonden. Probeer een andere bron.');
    this.reserve = this.lijst.splice(rondes);
    this.totaal = this.lijst.length;
    this.nr = 0;
    for (const s of this.spelers) Object.assign(s, { score: 0, reeks: 0 });
    this.ronde();
  }

  // Elke ronde een ander slachtoffer; met twee spelers is dat steeds de ander.
  maakDoelen() {
    const online = this.spelers.filter(s => s.online), k = online.length > 1 ? online : this.spelers, n = k.length;
    return Object.fromEntries(k.map((s, i) => [s.id, k[(i + 1 + this.nr % (n - 1)) % n].id]));
  }

  ronde() {
    clearTimeout(this.klok);
    this.r = this.lijst[this.nr];
    const jaar = this.keuze.modus === 'jaar', dief = this.keuze.modus === 'dief';
    this.eigen = {};
    this.doelen = dief ? this.maakDoelen() : {};
    this.goed = jaar ? [this.r.datum.slice(0, 4)] : this.r.eigenaren;
    this.opties = jaar ? jaarKeuzes(Number(this.goed[0])) : dief ? ['1', '2', '3', '4'] : null;
    this.stemmen = {}; this.stuk = new Set(); this.uitslag = null; this.fase = 'ronde';
    this.duur = this.keuze.seconden * 1000;
    this.begin = Date.now();
    this.klok = setTimeout(() => this.onthul(), this.duur);
    this.deel();
  }

  // De tijd stopt nooit voordat de video helemaal gespeeld is.
  rekOp(s) {
    if (this.fase !== 'ronde' || !(s > 0)) return;
    const nodig = Date.now() - this.begin + (Math.min(s, 600) + 10) * 1000;
    if (nodig <= this.duur) return;
    this.duur = nodig;
    clearTimeout(this.klok);
    this.klok = setTimeout(() => this.onthul(), this.begin + nodig - Date.now());
    this.deel();
  }

  jagers() { return this.spelers.filter(s => this.keuze.modus === 'dief' ? this.doelen[s.id] : this.keuze.modus !== 'wie' || !this.r.eigenaren.includes(s.id)); }

  stem(s, d) {
    if (this.fase !== 'ronde' || d.ronde !== this.nr || this.stemmen[s.id] || !this.jagers().includes(s)) return;
    const mag = this.opties ?? this.spelers.filter(x => x !== s).map(x => x.id);
    if (!mag.includes(d.keuze)) return;
    // Bij Hartendief is de eerste keuze je eigen hartje en de tweede je gok.
    if (this.keuze.modus === 'dief' && this.eigen[s.id] === undefined) { this.eigen[s.id] = d.keuze; return this.deel(); }
    if (this.keuze.modus === 'dief' && d.stap !== 'gok') return;
    this.stemmen[s.id] = { keuze: d.keuze, ms: Date.now() - this.begin };
    this.deel();
    this.klaarMetStemmen();
  }

  klaarMetStemmen() {
    if (this.fase !== 'ronde') return;
    const actief = this.jagers().filter(s => s.online);
    if (actief.length && actief.every(s => this.stemmen[s.id])) this.onthul();
  }

  onthul() {
    if (this.fase !== 'ronde') return;
    clearTimeout(this.klok);
    this.uitslag = this.keuze.modus === 'dief'
      ? telDief(this.doelen, this.eigen, Object.fromEntries(Object.entries(this.stemmen).map(([id, s]) => [id, s.keuze])), this.spelers)
      : telRonde({ modus: this.keuze.modus, eigenaren: this.r.eigenaren, goed: this.goed, duur: this.keuze.seconden * 1000 }, this.spelers, this.stemmen);
    for (const s of this.spelers) { s.score += this.uitslag[s.id].punten; s.reeks = this.uitslag[s.id].reeks; }
    this.fase = 'uitslag';
    this.deel();
  }

  // Werkt een video niet, dan komt er een reserve voor in de plaats.
  slaOver() {
    if (this.fase !== 'ronde') return;
    const ander = this.reserve.shift();
    if (ander) { this.lijst[this.nr] = ander; return this.ronde(); }
    this.lijst.splice(this.nr, 1);
    this.totaal--;
    this.nr < this.totaal ? this.ronde() : this.einde();
  }

  volgende() {
    if (this.fase !== 'uitslag') return;
    ++this.nr < this.totaal ? this.ronde() : this.einde();
  }
  einde() { clearTimeout(this.klok); this.fase = 'eind'; this.deel(); }
  opnieuw() { clearTimeout(this.klok); this.fase = 'lobby'; this.spelers = this.spelers.filter(s => s.online); this.deel(); }

  deel() {
    const bezig = this.fase === 'ronde' || this.fase === 'uitslag', open = this.fase === 'uitslag';
    const basis = {
      t: 'stand', pin: this.pin, fase: this.fase, keuze: this.keuze, melding: this.melding,
      spelers: this.spelers.map(s => ({ id: s.id, naam: s.naam, dier: s.dier, score: s.score, reeks: s.reeks, online: s.online, host: s.host, aantal: s.aantal, gestemd: bezig && !!this.stemmen[s.id] })),
      ...(bezig && { nr: this.nr, totaal: this.totaal, video: this.r.video, opties: this.opties, duur: this.duur, rest: Math.max(0, this.begin + this.duur - Date.now()) }),
      ...(open && { goed: this.goed, eigenaren: this.r.eigenaren, datum: this.r.datum, eigen: this.eigen, doelen: this.doelen, uitslag: this.uitslag, stemmen: Object.fromEntries(Object.entries(this.stemmen).map(([id, s]) => [id, s.keuze])) }),
    };
    for (const s of this.spelers) if (s.online) s.lijn.send({
      ...basis, ik: s.id,
      vanMij: bezig && this.keuze.modus === 'wie' && this.r.eigenaren.includes(s.id),
      doel: bezig ? this.doelen[s.id] ?? null : null,
      mijnHart: bezig ? this.eigen[s.id] ?? null : null,
      mijnStem: bezig ? this.stemmen[s.id]?.keuze ?? null : null,
    });
  }
}

// Wat een telefoon terugstuurt op vragen van de host.
export function antwoord(d, videos) {
  const lijst = uitBron(videos, d.bron);
  if (d.t === 'monster') return schud(lijst.filter(v => !d.datum || v.d)).slice(0, Math.min(Number(d.aantal) || 0, 100));
  const vraag = new Set(Array.isArray(d.ids) ? d.ids.slice(0, 100) : []);
  return lijst.filter(v => vraag.has(v.id)).map(v => v.id);
}
