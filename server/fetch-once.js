// Prüft alle Quellen einmal von Hand, ohne etwas zu speichern: «npm run fetch»
// (auf der NAS: sudo docker exec reel node server/fetch-once.js)
import { SOURCES } from './fetcher.js';
import { createGetter, zurichNow } from './util.js';

const get = createGetter();
const today = zurichNow().date;
let failed = 0;
// Hier werden bewusst alle Quellen geprüft, auch ausgeschaltete (SOURCES_OFF) – so sieht man, ob z.B. Pathé wieder geht
await Promise.all(SOURCES.map(async (s) => {
  const t = Date.now();
  try {
    const r = await s.load(get, { today });
    console.log(`✓ ${s.name}: ${r.films.length} Filme, ${r.shows.length} Vorstellungen (${((Date.now() - t) / 1000).toFixed(1)} s)`);
  } catch (e) {
    failed++;
    console.log(`✗ ${s.name}: ${e.message}`);
  }
}));
process.exit(failed ? 1 : 0);
