// Verbinding tussen telefoons. De host bepaalt alles; gasten sturen alleen hun keuzes.
const VOOR = 'hartjesjacht-v1-';
const Peer = () => globalThis.peerjs.Peer;

export function startHost(pin, { bericht, weg, fout, klaar }) {
  const peer = new (Peer())(VOOR + pin);
  peer.on('open', klaar);
  peer.on('disconnected', () => { if (!peer.destroyed) setTimeout(() => !peer.destroyed && peer.disconnected && peer.reconnect(), 1000); });
  peer.on('error', e => fout(e.type));
  peer.on('connection', c => {
    c.on('data', d => { if (d && typeof d === 'object') { c.gezien = Date.now(); bericht(c, d); } });
    c.on('close', () => weg(c));
    c.on('error', () => weg(c));
  });
  return { stop: () => peer.destroy() };
}

export function startGast(pin, hallo, { bericht, status }) {
  let peer, conn, gestopt = false, laatst = Date.now(), poging = 0, wachter;
  const opnieuw = reden => {
    if (gestopt || wachter) return;
    status(reden, ++poging);
    wachter = setTimeout(() => { wachter = null; verbind(); }, 1500);
  };
  function verbind() {
    if (gestopt) return;
    peer?.destroy();
    const p = peer = new (Peer())();
    laatst = Date.now();
    p.on('open', () => {
      const c = conn = p.connect(VOOR + pin, { reliable: true });
      c.on('open', () => { laatst = Date.now(); poging = 0; status('open', 0); c.send(hallo()); });
      c.on('data', d => { laatst = Date.now(); if (d && typeof d === 'object') bericht(d); });
      c.on('close', () => p === peer && opnieuw('weg'));
    });
    p.on('error', e => p === peer && opnieuw(e.type === 'peer-unavailable' ? 'onbekend' : 'weg'));
  }
  // De host stuurt elke 3 seconden iets; blijft het stil, dan opnieuw verbinden.
  const klok = setInterval(() => { if (Date.now() - laatst > 12000) { laatst = Date.now(); opnieuw('weg'); } }, 2000);
  verbind();
  return {
    stuur: d => { if (conn?.open) conn.send(d); },
    stop: () => { gestopt = true; clearInterval(klok); clearTimeout(wachter); peer?.destroy(); },
  };
}
