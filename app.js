import { maakPin, schoonPin, PIN_LENGTE } from './spel.js';
import { leesBestand, leesLinks, laadVideos, bewaarVideos, wisVideos, voegSamen, BRONNEN } from './tiktok.js';
import { Spel, DIEREN, antwoord } from './host.js';
import { startHost, startGast } from './net.js';

const $ = s => document.querySelector(s);
const esc = t => String(t).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const BRONNAAM = { alles: 'Alles', hartjes: 'Hartjes', bewaard: 'Bewaard', gedeeld: 'Reposts' };
const MODI = { dief: ['Hartendief', 'Kijk samen jullie eigen TikToks, geef stiekem 1 tot 4 hartjes en raad wat de ander gaf. Vanaf 2 spelers.'], wie: ['Wie was het?', 'Raad van wie deze video komt. Vanaf 3 spelers.'], jaar: ['Tijdreis', 'Raad uit welk jaar het hartje is. Vanaf 2 spelers.'] };
const EXPORT = 'https://www.tiktok.com/setting/download-your-data';

const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const alsApp = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

const profiel = { naam: '', dier: DIEREN[Math.floor(Math.random() * DIEREN.length)], geheim: '', ...lees('profiel') };
profiel.geheim ||= [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
let videos = { hartjes: [], bewaard: [], gedeeld: [] };
let scherm = 'thuis', stand = null, lijn = null, spel = null, host = null, eindtijd = 0, bezig = '', wekslot = null, installeer = null;
let pinVeld = schoonPin(new URLSearchParams(location.search).get('code') || '');

function lees(k) { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } }
const bewaarProfiel = () => { try { localStorage.setItem('profiel', JSON.stringify(profiel)); } catch { /* privémodus: dan alleen deze keer */ } };
const aantallen = () => Object.fromEntries(BRONNEN.map(b => [b, videos[b].length]));
const totaal = () => BRONNEN.reduce((n, b) => n + videos[b].length, 0);

let balkKlok, gemeten = '';
function meld(tekst, blijf) {
  clearTimeout(balkKlok);
  $('#balk').textContent = tekst || '';
  $('#balk').hidden = !tekst;
  if (tekst && !blijf) balkKlok = setTimeout(() => meld(''), 4500);
}

const hallo = () => ({ t: 'hallo', geheim: profiel.geheim, naam: profiel.naam, dier: profiel.dier, aantal: aantallen() });

function ontvang(d) {
  if (d.t === 'nee') { verlaat(); return meld(d.tekst); }
  if (d.t === 'monster' || d.t === 'heeft') return lijn.stuur({ t: 'antwoord', nr: d.nr, items: antwoord(d, videos) });
  if (d.t === 'ping') return lijn.stuur({ t: 'pong' });
  if (d.t !== 'stand') return;
  stand = d;
  scherm = 'spel';
  if (d.fase === 'ronde') eindtijd = Date.now() + d.rest;
  teken();
}

function naamKlaar() {
  if (profiel.naam.trim()) return true;
  meld('Vul eerst je naam in.');
  $('#naam')?.focus();
  return false;
}

function begin() {
  if (!naamKlaar()) return;
  if (!navigator.onLine) return meld('Geen internet. Samen spelen kan alleen online.');
  bezig = 'Spel klaarzetten…'; scherm = 'wacht'; teken();
  const pin = maakPin();
  spel = new Spel(pin);
  const eigen = { send: d => queueMicrotask(() => ontvang(structuredClone(d))) };
  lijn = { stuur: d => spel?.bericht(eigen, structuredClone(d)), stop() {} };
  host = startHost(pin, {
    klaar: () => { if (!stand) lijn?.stuur(hallo()); houdWakker(); },
    bericht: (c, d) => spel?.bericht(c, d),
    weg: c => spel?.weg(c),
    fout: soort => {
      if (stand) return;
      verlaat();
      meld(soort === 'unavailable-id' ? 'Deze code was al bezet. Probeer het opnieuw.' : 'Kon geen spel openen. Controleer je internet en probeer opnieuw.');
    },
  });
}

function doeMee() {
  if (!naamKlaar()) return;
  if (pinVeld.length !== PIN_LENGTE) { meld(`De code heeft ${PIN_LENGTE} tekens.`); return $('#pin')?.focus(); }
  bezig = 'Spel zoeken…'; scherm = 'wacht'; teken();
  lijn = startGast(pinVeld, hallo, {
    bericht: ontvang,
    status: (s, poging) => {
      if (s === 'open') { meld(''); return houdWakker(); }
      if (!stand && (s === 'onbekend' || poging > 5)) {
        verlaat();
        return meld(s === 'onbekend' ? 'Geen spel met deze code gevonden.' : 'Verbinden lukt niet. Probeer een ander netwerk.');
      }
      if (poging > 40) { verlaat(); return meld('De host is weg. Het spel is gestopt.'); }
      meld('Verbinding kwijt, opnieuw verbinden…', true);
    },
  });
}

function verlaat() {
  lijn?.stop(); host?.stop(); spel?.stop(); wekslot?.release().catch(() => {});
  lijn = host = spel = stand = wekslot = null;
  scherm = 'thuis';
  teken();
}

async function houdWakker() {
  try { wekslot = await navigator.wakeLock?.request('screen'); } catch { /* mag van het toestel niet */ }
}

const knop = (actie, tekst, soort = '', extra = '') => `<button class="knop ${soort}" data-doe="${actie}" ${extra}>${tekst}</button>`;
const keuzes = (naam, opties, nu) => `<div class="chips" role="group" aria-label="${naam}">${opties.map(([w, t]) => `<button data-doe="zet" data-veld="${naam}" data-waarde="${w}" aria-pressed="${w === nu}">${t}</button>`).join('')}</div>`;

const tekeningen = {
  thuis: () => `
    <header class="merk"><img src="icons/icoon.svg" alt="" width="104" height="104"><h1>Hartjesjacht</h1><p>Eén TikTok, één dader. Van wie is dit hartje?</p></header>
    ${pinVeld && ios && !alsApp ? '' : installatie()}
    <section class="kaart">
      <label for="naam">Jouw naam</label>
      <input id="naam" maxlength="14" autocomplete="nickname" value="${esc(profiel.naam)}" placeholder="Bijvoorbeeld Sam">
      <div class="dieren" role="group" aria-label="Kies je dier">${DIEREN.map(d => `<button data-doe="dier" data-waarde="${d}" aria-label="Dier ${d}" aria-pressed="${d === profiel.dier}">${d}</button>`).join('')}</div>
    </section>
    <button class="kaart tiktok" data-doe="naar" data-waarde="tiktok"><span><b>${totaal() ? 'TikTok gekoppeld' : 'Koppel je TikTok'}</b><small>${totaal() ? `${totaal().toLocaleString('nl')} video's op dit toestel` : 'Plak links of laad je likes in'}</small></span><span aria-hidden="true">${totaal() ? '✓' : '›'}</span></button>
    <section class="kaart">
      <label for="pin">Spelcode</label>
      <div class="rij"><input id="pin" class="pin" maxlength="${PIN_LENGTE}" autocapitalize="characters" autocomplete="off" spellcheck="false" value="${esc(pinVeld)}" placeholder="•••••">${knop('mee', 'Doe mee')}</div>
    </section>
    ${knop('begin', 'Nieuw spel maken', 'groot')}
    ${knop('naar', 'Zo werkt het', 'stil', 'data-waarde="uitleg"')}`,

  wacht: () => `<div class="midden"><div class="klopt" aria-hidden="true">🧡</div><p>${esc(bezig)}</p>${knop('weg', 'Annuleren', 'stil')}</div>`,

  uitleg: () => `${kop('Zo werkt het')}
    <ol class="kaart stappen">
      <li>Eén speler maakt een spel en deelt de code.</li>
      <li><b>Hartendief</b>: kijk een TikTok van een van jullie, geef stiekem 1 tot 4 hartjes en raad wat de ander gaf. Goed geraden is 500 punten, zelf niet geraden worden 200.</li>
      <li><b>Wie was het?</b>: iedereen ziet dezelfde TikTok uit de verzameling van een van jullie.</li>
      <li>Tik op de dader. Snel en goed levert tot 1000 punten op, een reeks geeft extra.</li>
      <li>Is de video van jou? Houd je gezicht in de plooi: elke misser van een ander is 150 punten voor jou.</li>
    </ol>
    <p class="klein">Hartjesjacht is een eigen spel en hoort niet bij TikTok. Je video-lijst blijft op je toestel. Tijdens een spel gaat een kleine greep naar de telefoon van de host.</p>`,

  tiktok: () => `${kop('Koppel je TikTok')}
    ${ios && !alsApp ? '<p class="let">Zet het spel eerst op je beginscherm. De app daar heeft een eigen geheugen en ziet niet wat je hier inlaadt.</p>' : ''}
    ${totaal() ? `<section class="kaart"><div class="tellers">${BRONNEN.map(b => `<span><b>${videos[b].length.toLocaleString('nl')}</b>${BRONNAAM[b]}</span>`).join('')}</div>${knop('wis', 'Verwijder van dit toestel', 'stil')}</section>` : ''}
    <section class="kaart"><h2>Nu meteen spelen</h2>
      <p>Open in TikTok je likes, bewaarde video's of reposts. Tik bij een video op <b>Deel</b> en <b>Kopieer link</b> en plak hem hier. Vijf per speler is genoeg.</p>
      <label for="links">Links van jouw video's</label>
      <textarea id="links" rows="4" placeholder="Plak hier een of meer TikTok-links"></textarea>
      <label for="soort">Dit zijn video's die ik heb</label>
      <select id="soort"><option value="hartjes">Geliket</option><option value="bewaard">Bewaard</option><option value="gedeeld">Gerepost</option></select>
      ${knop('links', 'Voeg toe')}
    </section>
    <section class="kaart"><h2>Al je likes in één keer</h2>
      <ol class="stappen">
        <li>Open TikTok's exportpagina en log daar in.</li>
        <li>Vraag je gegevens aan en kies <b>JSON</b>. TikTok maakt het bestand klaar; dat kan een paar dagen duren.</li>
        <li>Download het bestand op dezelfde pagina en kies het hier. Uitpakken hoeft niet.</li>
      </ol>
      <a class="knop stil" href="${EXPORT}" target="_blank" rel="noopener">Open TikTok-export</a>
      <label class="knop" for="bestand">Kies bestand</label><input id="bestand" class="weg" type="file" accept=".zip,.json,.txt,application/zip,application/json,text/plain">
    </section>`,

  spel: () => ({ lobby, laden: () => '<div class="midden"><div class="klopt" aria-hidden="true">🧡</div><p>Hartjes verzamelen…</p></div>', ronde: rondeBoven, uitslag: rondeBoven, eind })[stand.fase](),
};

const kop = t => `<header class="kop"><button data-doe="naar" data-waarde="thuis" aria-label="Terug">‹</button><h1>${t}</h1></header>`;
const ik = () => stand.spelers.find(s => s.id === stand.ik);
const van = id => stand.spelers.find(s => s.id === id);

function installatie() {
  if (alsApp) return '';
  if (ios) return `<details class="kaart install"><summary>Zet op je beginscherm</summary><ol class="stappen"><li>Tik op <b>Deel</b> <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 15V3m0 0L8 7m4-4 4 4M7 11H5v10h14V11h-2" fill="none" stroke="currentColor" stroke-width="2"/></svg> in je browser (soms achter <b>•••</b>).</li><li>Kies <b>Zet op beginscherm</b>.</li><li>Tik op <b>Voeg toe</b> en open het spel vanaf je beginscherm.</li></ol></details>`;
  return installeer ? knop('installeer', 'Installeer als app', 'stil') : '';
}

function lobby() {
  const k = stand.keuze, h = ik()?.host;
  return `<header class="lobbykop"><p>Spelcode</p><strong class="code">${stand.pin}</strong>${knop('deel', 'Deel uitnodiging', 'stil')}</header>
    <section class="kaart"><h2>Jagers (${stand.spelers.length})</h2><ul class="spelers">${stand.spelers.map(s => `<li><span class="dier">${s.dier}</span><span>${esc(s.naam)}<small>${(k.bron === 'alles' ? BRONNEN.reduce((n, b) => n + s.aantal[b], 0) : s.aantal[k.bron]).toLocaleString('nl')} video's</small></span>${s.host ? '<em>host</em>' : h ? `<button data-doe="eruit" data-waarde="${s.id}" aria-label="Verwijder ${esc(s.naam)}">✕</button>` : ''}</li>`).join('')}</ul></section>
    ${h ? `<section class="kaart"><h2>Modus</h2>${keuzes('modus', Object.entries(MODI).map(([w, [t]]) => [w, t]), k.modus)}<p class="klein">${MODI[k.modus][1]}</p>
      <h2>Video's uit</h2>${keuzes('bron', Object.entries(BRONNAAM), k.bron)}
      <h2>Rondes</h2>${keuzes('rondes', [5, 10, 15, 20].map(n => [n, n]), k.rondes)}
      <h2>Tijd per ronde</h2>${keuzes('seconden', [15, 30, 45, 60].map(n => [n, n + ' s']), k.seconden)}</section>
      ${stand.melding ? `<p class="let" role="alert">${esc(stand.melding)}</p>` : ''}${knop('start', 'Start de jacht', 'groot')}`
    : `<section class="kaart"><p><b>${MODI[k.modus][0]}</b> · ${BRONNAAM[k.bron]} · ${k.rondes} rondes · ${k.seconden} s</p><p class="klein">Wachten tot de host start.</p></section>`}
    ${knop('weg', 'Verlaat spel', 'stil')}`;
}

const rondeBoven = () => `<header class="ronde"><span>Ronde ${stand.nr + 1} van ${stand.totaal}</span><span>${ik()?.score ?? 0} punten</span></header>
  <div class="tijd"><i id="tijd"></i></div>`;

const hartKnoppen = (nu, vast) => `<div class="opties vier">${stand.opties.map(n => `<button data-doe="stem" data-waarde="${n}" aria-label="${n} ${n === '1' ? 'hartje' : 'hartjes'}" aria-pressed="${nu === n}" ${vast ? 'disabled' : ''}><b>${n}</b> 🧡</button>`).join('')}</div>`;

function diefOnder(link) {
  const h = ik()?.host, doel = van(stand.doel), naam = doel ? `${doel.dier} ${esc(doel.naam)}` : '';
  if (stand.fase === 'ronde') {
    const over = h ? knop('over', 'Andere video', 'stil') : '';
    if (!doel) return `<h2 class="vraag">Je doet mee vanaf de volgende ronde.</h2>${link}`;
    if (stand.mijnHart === null) return `<h2 class="vraag">Hoeveel hartjes geef jij?</h2>${hartKnoppen(null)}<p class="klein">Niemand ziet dit tot de onthulling.</p>${link}${over}`;
    return `<h2 class="vraag">${stand.mijnStem === null ? `Hoeveel gaf ${naam}?` : 'Gegokt. Wachten op de rest…'}</h2>${hartKnoppen(stand.mijnStem, stand.mijnStem !== null)}<p class="klein">Jij gaf er ${stand.mijnHart}</p>${link}${over}`;
  }
  const u = stand.uitslag[stand.ik], bron = stand.eigenaren.map(van).filter(Boolean).map(s => esc(s.naam)).join(' en ');
  return `<h2 class="vraag">${!doel ? 'Volgende ronde doe je mee.' : u.goed === null ? `${naam} koos niets` : u.goed ? `Hart van ${naam} gestolen!` : `${naam} bleef je te slim af`}</h2>
    <p class="punten ${u?.punten ? '' : 'mis'}">+${u?.punten ?? 0}${u?.veilig ? ' · jouw hart bleef veilig' : ''}</p>
    <p class="klein">Deze video komt van ${bron}</p>
    <ul class="kaart spelers">${stand.spelers.filter(s => stand.doelen[s.id]).map(s => `<li><span class="dier">${s.dier}</span><span>${esc(s.naam)}</span><b>${stand.eigen[s.id] === undefined ? 'Geen keuze' : '🧡'.repeat(Number(stand.eigen[s.id]))}</b></li>`).join('')}</ul>
    ${ranglijst(s => stand.uitslag[s.id]?.punten ? '+' + stand.uitslag[s.id].punten : '')}
    ${h ? knop('volgende', stand.nr + 1 < stand.totaal ? 'Volgende ronde' : 'Naar de uitslag', 'groot') : '<p class="klein">De host gaat zo verder.</p>'}${link}`;
}

function rondeOnder() {
  const h = ik()?.host, open = stand.fase === 'uitslag', wie = stand.keuze.modus === 'wie';
  const link = `<a class="klein" href="https://www.tiktok.com/@_/video/${stand.video}" target="_blank" rel="noopener">Speelt hij niet? Open in TikTok</a>`;
  if (stand.keuze.modus === 'dief') return diefOnder(link);
  if (!open) {
    const opties = wie ? stand.spelers.filter(s => s.id !== stand.ik).map(s => [s.id, `<span class="dier">${s.dier}</span>${esc(s.naam)}`]) : stand.opties.map(j => [j, j]);
    return `<h2 class="vraag">${stand.vanMij ? 'Deze is van jou. Niks laten merken!' : wie ? 'Van wie is dit hartje?' : 'Uit welk jaar is dit hartje?'}</h2>
      ${stand.vanMij ? '' : `<div class="opties">${opties.map(([w, t]) => `<button data-doe="stem" data-waarde="${w}" aria-pressed="${stand.mijnStem === w}" ${stand.mijnStem ? 'disabled' : ''}>${t}</button>`).join('')}</div>`}
      <p class="klein">${stand.spelers.filter(s => s.gestemd).length} gestemd</p>${link}${h ? knop('over', 'Andere video', 'stil') : ''}`;
  }
  const u = stand.uitslag[stand.ik], namen = stand.eigenaren.map(van).filter(Boolean).map(s => `${s.dier} ${esc(s.naam)}`).join(' en ');
  return `<h2 class="vraag">${wie ? `Het was ${namen}!` : `Het was ${stand.goed[0]}, van ${namen}`}</h2>
    <p class="punten ${u?.goed === false ? 'mis' : ''}">${u?.goed === null ? `Gefopt: +${u.punten}` : u?.goed ? `Raak! +${u.punten}${u.reeks > 1 ? ` · reeks van ${u.reeks}` : ''}` : 'Mis'}</p>
    ${ranglijst(s => stand.uitslag[s.id]?.punten ? '+' + stand.uitslag[s.id].punten : '')}
    ${h ? knop('volgende', stand.nr + 1 < stand.totaal ? 'Volgende ronde' : 'Naar de uitslag', 'groot') : '<p class="klein">De host gaat zo verder.</p>'}${link}`;
}

const opScore = () => [...stand.spelers].sort((a, b) => b.score - a.score);
const ranglijst = extra => `<ol class="rang">${opScore().map(s => `<li class="${s.id === stand.ik ? 'ik' : ''} ${s.online ? '' : 'uit'}"><span class="dier">${s.dier}</span><span>${esc(s.naam)}</span><em>${extra(s)}</em><b>${s.score}</b></li>`).join('')}</ol>`;

function eind() {
  const top = opScore()[0], winnaars = stand.spelers.filter(s => s.score === top.score);
  return `<header class="merk"><div class="groot-dier">${winnaars.map(s => s.dier).join('')}</div><h1>${winnaars.map(s => esc(s.naam)).join(' en ')} ${winnaars.length > 1 ? 'winnen' : 'wint'}!</h1></header>
    ${ranglijst(() => '')}${knop('deeluitslag', 'Deel de uitslag', 'stil')}
    ${ik()?.host ? knop('opnieuw', 'Nog een keer', 'groot') : '<p class="klein">De host kan een nieuw spel starten.</p>'}${knop('weg', 'Verlaat spel', 'stil')}`;
}

// De video staat buiten de rest, anders begint hij bij elke stem opnieuw.
function tekenVideo() {
  const vak = $('#video'), id = scherm === 'spel' && ['ronde', 'uitslag'].includes(stand.fase) ? stand.video : '';
  vak.hidden = !id;
  if (vak.dataset.id === id) return;
  vak.dataset.id = id;
  vak.innerHTML = id ? `<iframe src="https://www.tiktok.com/player/v1/${id}?autoplay=1&loop=1&rel=0&music_info=0&description=0" allow="autoplay; encrypted-media; fullscreen" title="TikTok-video"></iframe>` : '';
}

let vorige = '';
function teken() {
  const waar = document.activeElement?.dataset, sleutel = scherm + (stand?.fase ?? '') + (stand?.nr ?? '');
  $('#app').innerHTML = tekeningen[scherm]();
  $('#onder').innerHTML = scherm === 'spel' && ['ronde', 'uitslag'].includes(stand.fase) ? rondeOnder() : '';
  tekenVideo();
  if (waar?.doe) document.querySelector(`[data-doe="${waar.doe}"]${waar.veld ? `[data-veld="${waar.veld}"]` : ''}${waar.waarde ? `[data-waarde="${waar.waarde}"]` : ''}`)?.focus({ preventScroll: true });
  if (sleutel !== vorige) scrollTo(0, 0);
  vorige = sleutel;
}

setInterval(() => {
  const t = $('#tijd');
  if (t) t.style.transform = `scaleX(${stand.fase === 'ronde' ? Math.max(0, (eindtijd - Date.now()) / stand.duur) : 0})`;
}, 200);

async function deel(gegevens) {
  try {
    if (navigator.share) return await navigator.share(gegevens);
    await navigator.clipboard.writeText([gegevens.text, gegevens.url].filter(Boolean).join(' '));
    meld('Gekopieerd.');
  } catch (e) { if (e.name !== 'AbortError') meld('Delen lukt niet op dit toestel.'); }
}

async function zetVideos(nieuw, tekst) {
  try { await bewaarVideos(nieuw); } catch { tekst += ' Opslaan lukte niet, dus dit geldt alleen nu.'; }
  videos = nieuw;
  teken();
  meld(tekst);
}

const adres = () => location.origin + location.pathname;
const doe = {
  naar: w => { scherm = w; teken(); },
  dier: w => { profiel.dier = w; bewaarProfiel(); teken(); },
  begin, mee: doeMee,
  weg: () => { if (!stand || ['lobby', 'eind'].includes(stand.fase) || confirm('Spel verlaten?')) verlaat(); },
  zet: (w, veld) => spel?.zet({ [veld]: ['rondes', 'seconden'].includes(veld) ? Number(w) : w }),
  start: () => spel?.start(),
  over: () => spel?.slaOver(),
  volgende: () => spel?.volgende(),
  opnieuw: () => spel?.opnieuw(),
  eruit: w => spel?.verwijder(w),
  stem: w => lijn?.stuur({ t: 'stem', ronde: stand.nr, keuze: w, stap: stand.mijnHart === null ? 'hart' : 'gok' }),
  deel: () => deel({ title: 'Hartjesjacht', text: `Doe mee met Hartjesjacht! Code: ${stand.pin}`, url: `${adres()}?code=${stand.pin}` }),
  deeluitslag: () => deel({ text: 'Hartjesjacht\n' + opScore().map((s, i) => `${i + 1}. ${s.dier} ${s.naam}: ${s.score}`).join('\n'), url: adres() }),
  links: async () => {
    const soort = $('#soort').value, tekst = $('#links').value;
    meld('Links opzoeken…', true);
    const { items, mislukt } = await leesLinks(tekst);
    if (!items.length) return meld(mislukt ? 'Deze links lukken niet. Open ze in Safari en kopieer daar het lange adres.' : 'Geen TikTok-links gevonden.');
    await zetVideos(voegSamen(videos, { hartjes: [], bewaard: [], gedeeld: [], [soort]: items }), `${items.length} toegevoegd.${mislukt ? ` ${mislukt} links lukten niet.` : ''}`);
  },
  wis: async () => {
    if (!confirm('Alle ingeladen video\'s van dit toestel verwijderen?')) return;
    try { await wisVideos(); } catch { return meld('Verwijderen lukte niet.'); }
    videos = { hartjes: [], bewaard: [], gedeeld: [] };
    teken();
  },
  installeer: async () => { await installeer?.prompt(); installeer = null; teken(); },
};

document.addEventListener('click', e => {
  const k = e.target.closest('[data-doe]');
  if (k) doe[k.dataset.doe](k.dataset.waarde, k.dataset.veld);
});
document.addEventListener('input', e => {
  if (e.target.id === 'naam') { profiel.naam = e.target.value; bewaarProfiel(); }
  if (e.target.id === 'pin') pinVeld = e.target.value = schoonPin(e.target.value);
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'pin') doeMee(); });
document.addEventListener('change', async e => {
  if (e.target.id !== 'bestand' || !e.target.files[0]) return;
  meld('Bestand lezen…', true);
  try {
    const nieuw = await leesBestand(e.target.files[0]);
    await zetVideos(voegSamen(nieuw, videos), 'TikTok gekoppeld.');
  } catch (f) { meld(f.message || 'Dit bestand kan niet gelezen worden.'); e.target.value = ''; }
});
// Alleen 1xxx betekent dat de video weg is; andere fouten gaan over netwerk, drukte of autoplay.
addEventListener('message', e => {
  if (e.origin !== 'https://www.tiktok.com' || e.source !== $('#video iframe')?.contentWindow) return;
  const lengte = e.data?.type === 'onCurrentTime' && e.data.value?.duration;
  if (lengte > 0 && gemeten !== stand?.video && stand?.fase === 'ronde') { gemeten = stand.video; lijn?.stuur({ t: 'lengte', video: stand.video, s: lengte }); }
  const code = e.data?.type === 'onPlayerError' && e.data.value?.errorCode;
  if (code >= 1000 && code < 2000 && stand?.fase === 'ronde') lijn?.stuur({ t: 'stuk', ronde: stand.nr, video: stand.video });
});
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installeer = e; if (scherm === 'thuis') teken(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && stand) houdWakker(); });
addEventListener('beforeunload', e => { if (spel && stand?.spelers.length > 1) e.preventDefault(); });

bewaarProfiel();
teken();
laadVideos().then(v => { videos = v; if (scherm === 'thuis' || scherm === 'tiktok') teken(); lijn?.stuur({ t: 'aantal', aantal: aantallen() }); }).catch(() => meld('Dit toestel bewaart geen gegevens. Zet privémodus uit.'));
navigator.serviceWorker?.register('sw.js').catch(() => {});
