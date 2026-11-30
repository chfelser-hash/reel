// Quinnie (cineBubenberg, cineClub, cineMovie, cineCamera, cineABC) – quinnie.ch
// 1. Startseite: Sicherheits-Token («nonce») für die Programm-Abfrage
// 2. Programm als JSON (alle Filme mit Vorstellungen: Datum, Zeit, Kino, Sprachversion als Nummer)
// 3. Pro Film die Detailseite: Saal und Sprachversion als Text pro Vorstellung, dazu Filmangaben
import { htmlText, decode, parseDate, int } from '../util.js';
import { parseLang, normAge } from '../normalize.js';

export const id = 'quinnie';
export const name = 'Quinnie';
export const url = 'https://quinnie.ch/';
const BASE = 'https://quinnie.ch';

// Kino-Nummern bei Quinnie → Kino in Reel
export const SITES = { 100015: 'bubenberg', 100016: 'camera', 100019: 'club', 100020: 'movie', 100021: 'abc' };
// Sprachversionen (Nummern) → Text – nur Ersatz, falls eine Vorstellung auf der Detailseite fehlt
export const VERSIONS = {
  10308: 'D', 10309: 'OV/df', 10311: 'E/df', 10312: 'F/d', 10313: 'It/df', 10315: 'E', 10319: 'Dialekt', 10321: 'E/d',
  100001: 'It/d', 100011: '3D E/df', 100049: 'OV+D/d', 100074: 'Jap./d', 100091: 'OV/d', 100166: 'OV/d/f/e',
  100325: 'Musik', 100392: '3D OV/dfe', 100399: 'UK/e',
};

export function parseNonce(html) {
  const m = String(html).match(/tiaktuellesprogramm_cfg\s*=\s*(\{[^;]*?\})\s*;/);
  if (!m) throw new Error('quinnie.ch: Programm-Schlüssel nicht gefunden (Seite verändert?)');
  const cfg = JSON.parse(m[1]);
  if (!cfg.nonce) throw new Error('quinnie.ch: Programm-Schlüssel leer');
  return cfg.nonce;
}

/** Programm-JSON → [{eventID, name, image, shows: [{showID, start, siteID, versionIDs}]}] */
export function parseProgram(json) {
  const movies = json?.data?.movies;
  if (!json?.success || !movies) throw new Error('quinnie.ch: Programm nicht lesbar');
  const list = Array.isArray(movies) ? movies : movies.All || Object.values(movies).flat();
  const seen = new Set();
  const out = [];
  for (const m of list) {
    if (!m?.eventID || seen.has(m.eventID)) continue;
    seen.add(m.eventID);
    out.push({
      eventID: m.eventID,
      name: String(m.name || '').trim(),
      image: m.image || null,
      shows: (m.shows || []).filter((s) => s.showID && s.date && s.time).map((s) => ({
        showID: s.showID,
        start: `${s.date}T${String(s.time).slice(0, 5)}`,
        siteID: s.siteID,
        versionIDs: Object.values(s.filters?.versions || {}).map((v) => v.iD),
      })),
    });
  }
  return out;
}

/** Detailseite eines Films → Angaben und {showID: {lang, venue}} */
export function parseEvent(html) {
  const h = String(html);
  const shows = {};
  const re = /<a\s+href="[^"]*?showID=(\d+)[^"]*"[^>]*>([\s\S]*?)<\/a>/g;
  let m;
  while ((m = re.exec(h))) {
    const t = m[2].match(/tispielplan_show_version"[^>]*title="([^"]*)"/);
    if (!t) continue;
    const parts = decode(t[1]).match(/^(.*?)\s+[-–]\s+(.+)$/);
    if (parts) shows[m[1]] = { lang: parts[1].trim(), venue: parts[2].trim() };
  }
  const info = {};
  const ire = /medieninfos_movieinfos_heading">([^<]*)<\/p>((?:\s*<p class="medieninfos-text[^"]*">[\s\S]*?<\/p>)+)/g;
  while ((m = ire.exec(h))) {
    const vals = [...m[2].matchAll(/<p class="medieninfos-text[^"]*">([\s\S]*?)<\/p>/g)].map((x) => htmlText(x[1])).filter(Boolean);
    info[decode(m[1]).replace(/:\s*$/, '').trim()] = vals;
  }
  const one = (k) => info[k]?.[0] || '';
  const title = htmlText(h.match(/class="medieninfos_title"[^>]*>([\s\S]*?)<\/(?:p|div|h\d)>/)?.[1] || '');
  const genres = htmlText(h.match(/class="medieninfos_attributes"[^>]*>([\s\S]*?)<\/(?:p|div)>/)?.[1] || '').split(/\s*,\s*/).filter(Boolean);
  const synopsis = htmlText(h.match(/medieninfos-truncate"[^>]*>([\s\S]*?)<\/(?:p|div)>/)?.[1] || '');
  const ageText = htmlText(h.match(/tifilminfo_fsk_text[^"]*"[^>]*>([\s\S]*?)<\/div>/)?.[1] || '');
  const age = normAge(ageText.match(/(\d{1,2}(?:\s*\(\d{1,2}\))?)\s+freigegeben/)?.[1] || '');
  const yc = one('Jahr und Herstellungsland');
  const yt = h.match(/youtube(?:-nocookie)?\.com\/embed\/([\w-]{6,})/);
  return {
    title,
    genres,
    synopsis,
    age,
    release: parseDate(one('Filmstart')),
    duration: int(one('Dauer')),
    year: int(yc.match(/\b(19|20)\d{2}\b/)?.[0]),
    country: yc.replace(/,?\s*\b(19|20)\d{2}\b/, '').trim() || null,
    director: (info.Regie || []).join(', ') || null,
    cast: (info.Schauspieler || info.Darsteller || []).slice(0, 8).join(', ') || null,
    poster: decode(h.match(/<meta property="og:image" content="([^"]+)"/)?.[1] || '') || null,
    trailer: yt ? `https://www.youtube.com/watch?v=${yt[1]}` : null,
    shows,
  };
}

/** Saalbezeichnung «cineMovie 2» → Kino «movie», Saal «2» */
export function venue(text, siteID) {
  const cinema = SITES[siteID] || null;
  const hall = String(text || '').match(/\s(\d+)$/)?.[1] || null;
  return { cinema, hall };
}

export async function load(get) {
  const home = await get(BASE + '/', { as: 'text' });
  const nonce = parseNonce(home);
  const program = parseProgram(await get(BASE + '/wp-admin/admin-ajax.php', {
    method: 'POST',
    as: 'json',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest', Referer: BASE + '/' },
    body: new URLSearchParams({ action: 'tiaktuellesprogramm_load_ajax_content', nonce }).toString(),
  }));
  if (!program.length) throw new Error('quinnie.ch: Programm ist leer');
  const films = [];
  const shows = [];
  for (const p of program) {
    let ev = { shows: {} };
    try {
      ev = parseEvent(await get(`${BASE}/eventdetails/?eventID=${p.eventID}`, { as: 'text' }));
    } catch { /* ohne Details – Programm reicht für die Zeiten */ }
    const ext = String(p.eventID);
    films.push({
      ext,
      title: ev.title || p.name,
      genres: ev.genres,
      synopsis: ev.synopsis || null,
      age: ev.age || null,
      release: ev.release || null,
      duration: ev.duration || null,
      year: ev.year || null,
      country: ev.country || null,
      director: ev.director || null,
      cast: ev.cast || null,
      poster: ev.poster || p.image,
      trailer: ev.trailer || null,
      url: `${BASE}/eventdetails/?eventID=${p.eventID}`,
    });
    for (const s of p.shows) {
      const d = ev.shows[s.showID];
      const { cinema, hall } = venue(d?.venue, s.siteID);
      if (!cinema) continue;
      const lang = parseLang(d?.lang ?? s.versionIDs.map((v) => VERSIONS[v]).find(Boolean) ?? '');
      shows.push({
        id: `quinnie:${s.showID}`,
        film: ext,
        cinema,
        hall,
        start: s.start,
        lang: { label: lang.label, audio: lang.audio, subs: lang.subs, de: lang.de },
        formats: lang.formats,
        url: `${BASE}/event/?showID=${s.showID}&eventID=${p.eventID}`,
      });
    }
  }
  return { films, shows };
}
