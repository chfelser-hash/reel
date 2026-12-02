// Pathé Westside über search.ch – Ersatz, solange Pathé automatische Abfragen sperrt.
// search.ch erlaubt das Herunterladen für den persönlichen, nicht kommerziellen Gebrauch. Darum rücksichtsvoll:
// standardmässig aus, einmal pro Nacht, nur die Seiten des Westside (eine pro Tag, rund 6), 2 s Pause zwischen
// den Seiten (siehe HOST_DELAY in util.js), ehrliche Kennung, keine Bilder. Sperrt search.ch, bleibt es aus.
import { htmlText, decode } from '../util.js';
import { parseLang, normAge } from '../normalize.js';

export const id = 'searchch';
export const name = 'Pathé Westside (via search.ch)';
export const url = 'https://search.ch/kino/Bern/Pathe-Westside';
export const credit = { label: 'Pathé-Programm via search.ch', url };
// Ersatz für die Quelle «pathe»: wird nur geholt, wenn Pathé selbst ausgeschaltet ist
export const fallbackFor = 'pathe';
export const offReason = 'Standardmässig aus. Einschalten mit SOURCES_OFF=pathe (ohne «searchch»).';
const BASE = 'https://search.ch';
const PATHE = 'https://www.pathe.ch/en/cinemas/cinema-pathe-westside';
const MAX_DAYS = 10;

/** Tag, den eine Seite zeigt (ausgewählt im Feld «date») */
export function parseSelected(html) {
  const sel = String(html).match(/<select[^>]*name="date"[^>]*>([\s\S]*?)<\/select>/);
  return sel?.[1].match(/<option value="(\d{4}-\d{2}-\d{2})" selected/)?.[1] || null;
}

/** Tage, die search.ch für das Kino anbietet (Auswahlfeld «date») → ['YYYY-MM-DD', …] */
export function parseDays(html) {
  const sel = String(html).match(/<select[^>]*name="date"[^>]*>([\s\S]*?)<\/select>/);
  if (!sel) throw new Error('search.ch: Tagesauswahl nicht gefunden (Seite verändert?)');
  return [...new Set([...sel[1].matchAll(/value="(\d{4}-\d{2}-\d{2})"/g)].map((m) => m[1]))];
}

const cell = (row, cls) => row.match(new RegExp(`<td class="${cls}"[^>]*>([\\s\\S]*?)</td>`))?.[1] ?? '';
// Originalsprache aus den Vorstellungen: eine nicht deutsche Fassung zeigt, dass der Film nicht deutsch ist
const ORIG = { E: 'en', F: 'fr', I: 'it', Sp: 'es', Jap: 'ja', Kor: 'ko', Ru: 'ru', Heb: 'he', Hindi: 'hi', Alb: 'sq', Türk: 'tr', Port: 'pt', Serb: 'sr' };

/** Seite eines Tages → {films: [...], shows: [...]} (date = Tag der Seite) */
export function parseDay(html, date) {
  const h = String(html);
  if (!/class="[^"]*\bkino-(?:results|screenings)\b/.test(h)) throw new Error('search.ch: Programm nicht lesbar (Seite verändert?)');
  const films = [];
  const shows = [];
  for (const [, art] of h.matchAll(/<article class="kino-show">([\s\S]*?)<\/article>/g)) {
    const link = art.match(/<h1 class="kino-show-title"><a href="([^"]+)">([\s\S]*?)<\/a>/);
    if (!link) continue;
    const ext = decodeURIComponent(link[1].match(/^\/kino\/([^/]+)\//)?.[1] || '');
    if (!ext) continue;
    const orig = link[2].match(/<span class="kino-show-title-original">\(([\s\S]*?)\)<\/span>/);
    const title = htmlText(link[2].replace(/<span class="kino-show-title-original">[\s\S]*?<\/span>/, ''));
    const genre = htmlText(art.match(/<span class="kino-genre">([\s\S]*?)<\/span>/)?.[1] || '');
    const synopsis = htmlText(art.match(/<div class="kino-show-desc">([\s\S]*?)<\/div>/)?.[1] || '') || null;
    let age = null;
    for (const [, row] of art.matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
      const screen = htmlText(cell(row, 'kino-screen'));
      const hall = screen.match(/(\d+)\s*(?:\(|$)/)?.[1] || null;
      const lang = parseLang(htmlText(cell(row, 'kino-spoken')));
      age ||= normAge(htmlText(cell(row, 'kino-age'))) || null;
      for (const [, tag, time] of cell(row, 'kino-hours').matchAll(/(<span[^>]*>)?\s*(\d{1,2}:\d{2})/g)) {
        const t = time.padStart(5, '0');
        const formats = [...lang.formats];
        if (/\(3D\)/i.test(screen)) formats.push('3D');
        const note = decode(String(tag || '').match(/title="([^"]*)"/)?.[1] || '');
        for (const fm of ['IMAX', '4DX']) if (new RegExp(fm, 'i').test(note)) formats.push(fm);
        shows.push({
          id: `searchch:${ext}-${date}T${t}-${hall || 'x'}`,
          film: ext,
          cinema: 'pathe',
          hall,
          start: `${date}T${t}`,
          lang: { label: lang.label, audio: lang.audio, subs: lang.subs, de: lang.de },
          formats: [...new Set(formats)],
          url: PATHE,
        });
      }
    }
    films.push({
      ext,
      title,
      originalTitle: orig ? htmlText(orig[1]) : null,
      genres: genre ? genre.split(/\s*,\s*/) : [],
      synopsis,
      age,
      url: `${BASE}/kino/${encodeURIComponent(ext)}/Bern/Pathe-Westside`,
    });
  }
  return { films, shows };
}

/** Filme aus mehreren Tagen zusammenlegen; Originalsprache aus den Fassungen ableiten */
export function combine(days) {
  const films = new Map();
  const shows = new Map();
  for (const d of days) {
    for (const f of d.films) if (!films.has(f.ext)) films.set(f.ext, { ...f });
    for (const s of d.shows) shows.set(s.id, s);
  }
  for (const f of films.values()) {
    const foreign = [...shows.values()].find((s) => s.film === f.ext && s.lang.audio && !s.lang.de);
    // Eine fremdsprachige Fassung oder ein Originaltitel heisst: im Original nicht deutsch
    f.originalLanguage = foreign ? (ORIG[foreign.lang.audio] || foreign.lang.audio.toLowerCase()) : (f.originalTitle ? 'und' : null);
  }
  return { films: [...films.values()], shows: [...shows.values()].sort((a, b) => a.start.localeCompare(b.start)) };
}

export async function load(get, { today }) {
  const first = await get(url, { as: 'text' });
  const days = parseDays(first).filter((d) => d >= today).slice(0, MAX_DAYS);
  if (!days.length) throw new Error('search.ch: keine Tage im Programm');
  const shown = parseSelected(first);
  const parsed = [];
  for (const d of days) {
    const html = d === shown ? first : await get(`${url}/${d}`, { as: 'text' });
    parsed.push(parseDay(html, d));
  }
  const r = combine(parsed);
  if (!r.shows.length) throw new Error('search.ch: keine Vorstellungen gefunden');
  return r;
}
