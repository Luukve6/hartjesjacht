# Hartjesjacht

Partyspel voor 2 tot 12 telefoons: van wie is dit TikTok-hartje? Een eigen spel, niet verbonden aan TikTok.

- Statische webapp, zonder bouwstap en zonder eigen server. GitHub Pages serveert de hoofdmap.
- Telefoons praten rechtstreeks met elkaar via WebRTC (PeerJS, met de openbare PeerJS-server om elkaar te vinden).
- Video's zijn altijd die van de spelers zelf: geplakte links of het gegevensbestand dat je bij TikTok aanvraagt. De lijst blijft op het toestel; per spel gaat een greep naar de host.
- `npm test` controleert de spelregels en het inlezen.
