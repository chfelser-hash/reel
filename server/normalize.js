// Vereinheitlichen: Sprachversion, Formate, Genres, Altersfreigabe, Titel – und gleiche Filme aus mehreren
// Kinos zu einem Film zusammenführen.

// ---------- Kinos ----------
/** Kino sichtbar, wenn seine Quelle oder ein Ersatz (alt) eingeschaltet ist */
export const cinemaOn = (c, off) => !off.has(c.source) || (c.alt || []).some((a) => !off.has(a));
export const CINEMAS = [
  { id: 'pathe', name: 'Pathé Westside', short: 'Pathé', group: 'Pathé', source: 'pathe', alt: ['outnow', 'searchch'], url: 'https://www.pathe.ch/en/cinemas/cinema-pathe-westside' },
  { id: 'cinedome', name: 'Cinedome Muri', short: 'Cinedome', group: 'blue Cinema', source: 'cinedome', url: 'https://www.bluecinema.ch/de/cinemas/cinedome-bern' },
  { id: 'bubenberg', name: 'cineBubenberg', short: 'Bubenberg', group: 'Quinnie', source: 'quinnie', url: 'https://quinnie.ch/' },
  { id: 'club', name: 'cineClub', short: 'cineClub', group: 'Quinnie', source: 'quinnie', url: 'https://quinnie.ch/' },
  { id: 'movie', name: 'cineMovie', short: 'cineMovie', group: 'Quinnie', source: 'quinnie', url: 'https://quinnie.ch/' },
  { id: 'camera', name: 'cineCamera', short: 'cineCamera', group: 'Quinnie', source: 'quinnie', url: 'https://quinnie.ch/' },
  { id: 'abc', name: 'cineABC', short: 'cineABC', group: 'Quinnie', source: 'quinnie', url: 'https://quinnie.ch/' },
  { id: 'rex', name: 'Rex', short: 'Rex', group: 'Rex', source: 'rex', url: 'https://www.rexbern.ch/programm' },
  { id: 'kellerkino', name: 'Kellerkino', short: 'Kellerkino', group: 'Rex', source: 'rex', url: 'https://www.rexbern.ch/programm' },
];

// ---------- Sprache ----------
const AUDIO = {
  d: 'D', de: 'D', deu: 'D', deutsch: 'D', ger: 'D',
  dialekt: 'Dialekt', mundart: 'Dialekt', gsw: 'Dialekt', chd: 'Dialekt', 'ch-d': 'Dialekt', schweizerdeutsch: 'Dialekt',
  e: 'E', en: 'E', eng: 'E', engl: 'E', englisch: 'E',
  f: 'F', fr: 'F', franz: 'F', französisch: 'F',
  i: 'I', it: 'I', ital: 'I', italienisch: 'I',
  sp: 'Sp', es: 'Sp', span: 'Sp', spanisch: 'Sp',
  ov: 'OV', o: 'OV', orig: 'OV', mis: 'OV', multi: 'OV',
  jap: 'Jap', ja: 'Jap', alb: 'Alb', türk: 'Türk', turk: 'Türk', tür: 'Türk', hin: 'Hindi', port: 'Port', kor: 'Kor', ko: 'Kor', ru: 'Ru', heb: 'Heb', he: 'Heb', hindi: 'Hindi', ind: 'Hindi', se: 'Serb',
};
const SUB = { d: 'd', de: 'd', f: 'f', fr: 'f', e: 'e', en: 'e', i: 'i', it: 'i', serb: 'serb' };

/**
 * Freier Sprachtext («Ov/df», «3D E/df», «OV/d/f/e», «Dialekt», «D») → einheitlich
 * {label: 'E/d/f', audio: 'E', subs: ['d','f'], de: false, formats: ['3D']}
 */
export function parseLang(raw) {
  let s = String(raw || '').replace(/[\u200b\u00ad]/g, '').trim();
  const formats = [];
  s = s.replace(/\b(3D|IMAX|4DX|HFR)\b/gi, (m) => { formats.push(m.toUpperCase() === 'HFR' ? 'HFR' : m.toUpperCase()); return ' '; }).replace(/\b2D\b/gi, ' ').trim();
  if (!s) return { label: '', audio: '', subs: [], de: false, formats };
  const [a, ...rest] = s.split('/');
  const plain = a.trim().replace(/\.$/, '');
  const audio = AUDIO[plain.toLowerCase()] || (plain.length <= 3 || plain.includes('+') ? plain.toUpperCase() : cap(plain));
  const subs = [];
  for (const part of rest) {
    const p = part.trim().toLowerCase().replace(/[.\s]/g, '');
    if (!p) continue;
    // «df» / «dfe» = mehrere Untertitel in einem Teil; «serb» als Ganzes
    const items = SUB[p] && p.length > 1 ? [p] : p.split('');
    for (const x of items) { const v = SUB[x] || x; if (!subs.includes(v)) subs.push(v); }
  }
  return makeLang(audio, subs, formats);
}

export function makeLang(audio, subs = [], formats = []) {
  const label = [audio, ...subs].filter(Boolean).join('/');
  return { label, audio, subs, de: audio === 'D' || audio === 'Dialekt', formats: [...new Set(formats)] };
}

const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();

// ---------- Genres ----------
const GENRES = {
  action: 'Action', abenteuer: 'Abenteuer', adventure: 'Abenteuer', animation: 'Animation', animationsfilm: 'Animation',
  komödie: 'Komödie', komoedie: 'Komödie', comedy: 'Komödie', tragikomödie: 'Tragikomödie', drama: 'Drama',
  dokumentarfilm: 'Dokumentarfilm', dokumentation: 'Dokumentarfilm', documentary: 'Dokumentarfilm', doku: 'Dokumentarfilm', documentaire: 'Dokumentarfilm',
  familie: 'Familie', family: 'Familie', familienfilm: 'Familie', kinderfilm: 'Familie', fantasy: 'Fantasy',
  horror: 'Horror', thriller: 'Thriller', krimi: 'Krimi', crime: 'Krimi', mystery: 'Mystery',
  'sci-fi': 'Sci-Fi', 'science fiction': 'Sci-Fi', 'science-fiction': 'Sci-Fi', scifi: 'Sci-Fi',
  romantik: 'Romantik', romance: 'Romantik', liebesfilm: 'Romantik', musik: 'Musik', music: 'Musik', musical: 'Musical',
  biografie: 'Biografie', biopic: 'Biografie', biography: 'Biografie', kriegsfilm: 'Kriegsfilm', war: 'Kriegsfilm',
  historisch: 'Historienfilm', historischer: 'Historienfilm', 'historischer film': 'Historienfilm', history: 'Historienfilm', historienfilm: 'Historienfilm',
  western: 'Western', sport: 'Sport', oper: 'Oper', opera: 'Oper', ballett: 'Ballett', ballet: 'Ballett', konzert: 'Konzert', concert: 'Konzert',
};
const NOT_A_GENRE = new Set(['fiction', 'event', 'other', 'andere', 'diverse', 'film', 'spielfilm']);
export function normGenres(list) {
  const out = [];
  for (const g of list || []) {
    const k = String(g || '').trim().toLowerCase();
    if (!k || NOT_A_GENRE.has(k)) continue;
    const v = GENRES[k] || cap(k);
    if (!out.includes(v)) out.push(v);
  }
  return out;
}

// ---------- Altersfreigabe ----------
/** «12 (16)», «6/6», «Ab 16 (18) J.», «16» → «12 (16)» / «6» / «16 (18)» / «16» */
export function normAge(raw) {
  const s = String(raw ?? '').trim();
  let m = s.match(/(\d{1,2})\s*\/\s*(\d{1,2})/);
  if (m) return m[1] === m[2] ? m[1] : `${m[1]} (${m[2]})`;
  m = s.match(/(\d{1,2})(?:\s*\((\d{1,2})\))?/);
  if (!m) return '';
  return m[2] && m[2] !== m[1] ? `${m[1]} (${m[2]})` : m[1];
}

// ---------- Titel ----------
/** Vergleichsschlüssel: klein, ohne Akzente, Satzzeichen und Zusätze wie «(OV)» oder «– Vorpremiere» */
export function titleKey(t) {
  return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/ß/g, 'ss').replace(/&/g, ' und ')
    .replace(/\((?:ov|3d|2d|imax|4dx|omu|vorpremiere|premiere|preview|\d{4})\)/g, ' ')
    .replace(/\s[-–:|]\s*(?:vorpremiere|premiere|preview|sneak preview|ov|3d|imax|4dx)\s*$/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}
/** Umlaute ausgeschrieben («Rägebogefisch» → «Raegebogefisch»), damit beide Schreibweisen zusammenfinden */
const spellUmlauts = (t) => String(t || '').replace(/[äÄ]/g, 'ae').replace(/[öÖ]/g, 'oe').replace(/[üÜ]/g, 'ue');
// Teile wie «Part One», «Teil 2», «Chapter 3» sagen allein nichts über den Film
const GENERIC_PART = /^(part|teil|chapter|kapitel|vol|volume|episode|folge|chapitre|partie|parte|capitolo)\b/;

/**
 * Schlüssel eines Titels: full = ganzer Titel (auch mit ausgeschriebenen Umlauten),
 * parts = Haupt- und Untertitel einzeln (lang genug und nicht nur «Part Two»).
 */
export function titleKeySets(...titles) {
  const full = new Set();
  const parts = new Set();
  for (const raw of titles) {
    for (const t of [raw, spellUmlauts(raw)]) {
      const k = titleKey(t);
      if (!k) continue;
      full.add(k);
      const ps = String(t).split(/\s[-–]\s|:\s/);
      if (ps.length > 1) for (const p of ps) { const pk = titleKey(p); if (pk.length >= 8 && !GENERIC_PART.test(pk)) parts.add(pk); }
    }
  }
  for (const k of full) parts.delete(k);
  return { full: [...full], parts: [...parts] };
}
/** Alle Schlüssel eines Titels (ganzer Titel und Teile) */
export function titleKeys(...titles) {
  const { full, parts } = titleKeySets(...titles);
  return [...full, ...parts];
}
/** «DIE ODYSSEE» → «Die Odyssee»; normale Schreibweise bleibt, wie sie ist */
export function smartCase(t) {
  const s = String(t || '').trim();
  if (!s || s !== s.toUpperCase() || !/[A-ZÄÖÜ]{2}/.test(s)) return s;
  const small = new Set(['und', 'oder', 'der', 'die', 'das', 'des', 'dem', 'den', 'ein', 'eine', 'im', 'in', 'am', 'an', 'auf', 'von', 'vom', 'zu', 'zum', 'zur', 'mit', 'für', 'of', 'the', 'and', 'a', 'an', 'to', 'in', 'on', 'at', 'de', 'la', 'le', 'les', 'du', 'et', 'des', 'il', 'di', 'e']);
  return s.toLowerCase().replace(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu, (w, i) => {
    if (i > 0 && small.has(w) && !/[-–:]\s*$/.test(s.slice(0, i).toLowerCase())) return w;
    if (/^[ivx]+$/.test(w) && w.length <= 4) return w.toUpperCase(); // römische Zahlen
    return w.charAt(0).toUpperCase() + w.slice(1);
  });
}
export const slug = (t) => titleKey(t).replace(/\s+/g, '-').slice(0, 80) || 'film';

// ---------- Originalsprache ----------
const GERMAN_COUNTRY = /\b(deutschland|schweiz|österreich|oesterreich|germany|switzerland|austria|liechtenstein|brd|ddr|d|ch|a|de|at)\b/i;
/**
 * Ist der Film im Original deutschsprachig? true / false / null (unbekannt).
 * Wichtig für den Filter «Originalversion»: eine deutsche Fassung ist nur dann keine Synchronfassung.
 */
export function originalGerman(items) {
  for (const f of items) {
    if (f.originalLanguage) return /^(de|deu|ger|gsw|ch-?de)$/i.test(String(f.originalLanguage).trim());
  }
  for (const f of items) {
    if (f.country) return GERMAN_COUNTRY.test(String(f.country).replace(/[\u200b]/g, ''));
  }
  return null;
}

// ---------- Links ----------
/** Nur https-Adressen aus den Quellen übernehmen (kein javascript:, data: o.ä.) */
export function safeUrl(u) {
  if (typeof u !== 'string') return null;
  const v = u.trim().replace(/ /g, '%20');
  return /^https:\/\/[^\s"'<>\\]+$/i.test(v) ? v : null;
}

// ---------- Zusammenführen ----------
// Reihenfolge, aus welcher Quelle ein Feld bevorzugt genommen wird
const PREFER = {
  title: ['cinedome', 'pathe', 'quinnie', 'rex', 'outnow', 'searchch'], // deutsche Titel zuerst
  poster: ['pathe', 'cinedome', 'quinnie', 'rex', 'outnow', 'searchch'],
  synopsis: ['pathe', 'cinedome', 'quinnie', 'rex', 'outnow', 'searchch'],
  default: ['pathe', 'cinedome', 'quinnie', 'rex', 'outnow', 'searchch'],
};
const FIELDS = ['originalTitle', 'duration', 'age', 'year', 'country', 'director', 'cast', 'trailer', 'release'];

/**
 * Passen Dauer und Jahr zusammen? Bei gleichem ganzem Titel grosszügig (vor dem Kinostart sind Längen oft ungenau),
 * bei nur gleichem Haupt- oder Untertitel streng.
 */
const compatible = (a, b, exact) => {
  if (a.duration && b.duration && Math.abs(a.duration - b.duration) > (exact ? 25 : 8)) return false;
  if (a.year && b.year && Math.abs(a.year - b.year) > 1) return false;
  return true;
};

/**
 * results: [{source, films: [{ext, title, originalTitle?, ...}], shows: [{film: ext, ...}]}]
 * → { films: {id: film}, shows: [...] } – Filme mit gleichem Titel (oder Haupt-/Untertitel) werden zusammengeführt,
 *   sofern Dauer und Jahr nicht klar widersprechen.
 */
export function mergeAll(results) {
  const groups = []; // {keys:Set, items:[{source, film}], duration, year}
  const byExt = new Map(); // source:ext → group
  const order = ['pathe', 'outnow', 'searchch', 'cinedome', 'quinnie', 'rex'];
  const sorted = [...results].sort((a, b) => order.indexOf(a.source) - order.indexOf(b.source));
  for (const r of sorted) {
    for (const f of r.films) {
      const { full, parts } = titleKeySets(f.title, f.originalTitle, ...(f.altTitles || []));
      const free = (x) => !x.items.some((i) => i.source === r.source);
      let g = groups.find((x) => free(x) && full.some((k) => x.full.has(k)) && compatible(x, f, true))
        || groups.find((x) => free(x) && [...full, ...parts].some((k) => x.full.has(k) || x.parts.has(k)) && compatible(x, f, false));
      if (!g) { g = { full: new Set(), parts: new Set(), items: [], duration: null, year: null }; groups.push(g); }
      full.forEach((k) => g.full.add(k));
      parts.forEach((k) => g.parts.add(k));
      g.items.push({ source: r.source, film: f });
      g.duration ||= f.duration || null;
      g.year ||= f.year || null;
      byExt.set(`${r.source}:${f.ext}`, g);
    }
  }
  const films = {};
  const ids = new Map();
  for (const g of groups) {
    const pick = (field) => {
      const ranked = PREFER[field] || PREFER.default;
      const items = [...g.items].sort((a, b) => (ranked.indexOf(a.source) + 1 || 99) - (ranked.indexOf(b.source) + 1 || 99));
      for (const i of items) {
        const v = i.film[field];
        if (v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length)) return v;
      }
      return null;
    };
    const title = smartCase(pick('title'));
    let id = slug(title);
    for (let n = 2; films[id]; n++) id = `${slug(title)}-${n}`;
    const film = { id, title };
    for (const k of FIELDS) { const v = pick(k); if (v !== null) film[k] = k === 'originalTitle' ? smartCase(v) : v; }
    if (film.trailer && !safeUrl(film.trailer)) delete film.trailer;
    if (film.originalTitle && titleKey(film.originalTitle) === titleKey(title)) delete film.originalTitle;
    const poster = safeUrl(pick('poster'));
    if (poster) film.poster = poster;
    const synopsis = pick('synopsis');
    if (synopsis) film.synopsis = synopsis;
    film.genres = normGenres(g.items.flatMap((i) => i.film.genres || []));
    film.origDe = originalGerman(g.items.map((i) => i.film));
    film.links = Object.fromEntries(g.items.filter((i) => safeUrl(i.film.url)).map((i) => [i.source, safeUrl(i.film.url)]));
    films[id] = film;
    ids.set(g, id);
  }
  const shows = [];
  for (const r of results) {
    for (const s of r.shows) {
      const g = byExt.get(`${r.source}:${s.film}`);
      if (!g) continue;
      shows.push({ ...s, url: safeUrl(s.url), film: ids.get(g), source: r.source });
    }
  }
  shows.sort((a, b) => a.start.localeCompare(b.start) || a.cinema.localeCompare(b.cinema));
  return { films, shows };
}
