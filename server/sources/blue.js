// blue Cinema Cinedome in Muri bei Bern – bluecinema.ch (eine JSON-Abfrage liefert alle Vorstellungen und Filme)
import { toLocal, int } from '../util.js';
import { makeLang, normAge, parseLang } from '../normalize.js';

export const id = 'cinedome';
export const name = 'Cinedome Muri';
export const url = 'https://www.bluecinema.ch/de/cinemas/cinedome-bern';
const BASE = 'https://www.bluecinema.ch';
export const CINEMA_ID = '231ac792-6dab-4f2e-babe-c78dd0221a18';

const AUDIO = { DE: 'D', GSW: 'Dialekt', EN: 'E', FR: 'F', IT: 'I', ES: 'Sp', MIS: 'OV', JA: 'Jap', KO: 'Kor' };
const SUB = { DE: 'd', FR: 'f', EN: 'e', IT: 'i' };

export function blueLang(sd = {}) {
  const formats = [];
  const print = String(sd.printType || '');
  if (/3D/i.test(print)) formats.push('3D');
  if (/IMAX/i.test(print) || (sd.screenFeatures || []).some((f) => /IMAX/i.test(f))) formats.push('IMAX');
  if ((sd.screenFeatures || []).some((f) => /4DX/i.test(f))) formats.push('4DX');
  if (sd.language) {
    const audio = AUDIO[String(sd.language).toUpperCase()] || String(sd.language).toUpperCase();
    const subs = [sd.subtitles, sd.subtitles2].filter(Boolean).map((s) => SUB[String(s).toUpperCase()] || String(s).toLowerCase());
    return makeLang(audio, subs, formats);
  }
  // Ersatz: Text wie «2D / E/d/f»
  const rel = String(sd.release || '');
  const l = parseLang(rel.split(' / ').pop());
  const relFormats = parseLang(rel.includes(' / ') ? rel.split(' / ')[0] : '').formats;
  return makeLang(l.audio, l.subs, [...formats, ...relFormats, ...l.formats]);
}

export function parse(json) {
  if (!Array.isArray(json?.screenings) || !Array.isArray(json?.movies)) throw new Error('bluecinema.ch: Programm nicht lesbar');
  const films = [];
  const shows = [];
  for (const m of json.movies) {
    const ext = String(m.systemdata?.documentId || '');
    const md = m.metadata || {};
    const d = md.movieData?.de || Object.values(md.movieData || {})[0] || {};
    if (!ext || !(md.title || d.title)) continue;
    films.push({
      ext,
      title: md.title || d.title,
      originalTitle: d.originalTitle || null,
      altTitles: [md.titleEn, md.titleFr].filter(Boolean),
      genres: (d.genres || []).map((g) => g.name),
      duration: int(d.duration),
      age: normAge(d.ratings?.[0]?.value) || null,
      director: d.director || null,
      cast: d.filmCast || null,
      synopsis: (d.description || md.description || d.shortDescription || '').trim() || null,
      poster: d.posters?.[0] || md.posterImage?.url || null,
      year: int(d.yearOfProduction),
      country: d.country || null,
      originalLanguage: d.originalLanguage || null,
      release: (md.premiereDate || d.premiereDate || '').slice(0, 10) || null,
      url: `${BASE}/de/movies/${ext}?cinemas=${CINEMA_ID}`,
    });
  }
  for (const s of json.screenings) {
    const md = s.metadata || {};
    const sd = md.screeningData || {};
    if (md.cinemaId && md.cinemaId !== CINEMA_ID) continue;
    const film = String(md.movieReference?.reference?.id || '');
    const start = toLocal(sd.screeningTimeFrom || md.screeningTimeFrom);
    if (!film || !start) continue;
    const lang = blueLang({ ...sd, screenFeatures: md.screenFeatures || sd.screenFeatures, printType: md.printType || sd.printType });
    const screen = md.screenData?.name || '';
    shows.push({
      id: `cinedome:${sd.id || s.systemdata?.documentId}`,
      film,
      cinema: 'cinedome',
      hall: screen.match(/(\d+)\s*$/)?.[1] || (/imax/i.test(screen) ? 'IMAX' : null),
      start,
      lang: { label: lang.label, audio: lang.audio, subs: lang.subs, de: lang.de },
      formats: lang.formats,
      url: `${BASE}/de/movies/${film}?cinemas=${CINEMA_ID}`,
    });
  }
  return { films, shows };
}

export async function load(get) {
  const r = parse(await get(`${BASE}/api/screenings/list?cinemaIds=${CINEMA_ID}&locale=de`));
  if (!r.shows.length) throw new Error('bluecinema.ch: keine Vorstellungen gefunden');
  return r;
}
