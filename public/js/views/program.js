// Programm: Tag wählen, nach Film gruppiert oder nach Uhrzeit, Suche und Filter.
import { h, fill, modal, chips } from '../ui.js';
import { state, setFilters, setView, setDay, setSort, now } from '../app.js';
import { showsOfDay, daysWithShows, groupByFilm, allFilms, fmtDay, fmtDateLong, activeFilterCount, genresOf, LANGS, FROM, FORMATS, RANGES, rangeEnd, timeOf, dayOf, DEFAULT_FILTERS } from '../reel.js';
import { poster, filmMeta, timeChip, watchButton, filmMenu, filmLink, cinemaName, emptyState, hallLabel } from './shared.js';

export function renderProgram(root) {
  const d = state.data;
  const f = state.filters;
  const n = now();
  const today = n.slice(0, 10);
  const days = daysWithShows(d, f, n);
  // Gewählter Tag bleibt, auch wenn Suche/Filter dort gerade nichts finden (nur vergangene Tage und Tage
  // ausserhalb des Zeitraums fallen weg)
  const end = rangeEnd(today, f.days);
  if (!state.day || state.day < today || (end && state.day >= end)) state.day = days[0]?.date || today;
  const day = state.day;
  if (!days.some((x) => x.date === day)) days.push({ date: day, count: 0 }) && days.sort((a, b) => a.date.localeCompare(b.date));
  const shows = showsOfDay(d, f, day, n);

  fill(root, 
    h('div', { class: 'toolbar' },
      h('input', {
        type: 'search', class: 'search', placeholder: 'Film, Regie, Darsteller …', value: f.q, 'aria-label': 'Suche', 'data-keep': 'search',
        oninput: (e) => setFilters({ q: e.target.value }),
      }),
      filterButton(),
      chips([{ value: 'film', label: 'Filme' }, { value: 'zeit', label: 'Zeit' }, { value: 'alle', label: 'Alle' }], state.view, setView, 'view-toggle')),
    state.view === 'alle' ? null : dayBar(days, day),
    activeFilters(),
    state.view === 'alle' ? null : h('h1', { class: 'day-title' }, fmtDateLong(day, n.slice(0, 10)), h('span', { class: 'muted small' }, ` ${shows.length} Vorstellungen`)),
    !d.shows.length ? firstRun() : null,
    state.view === 'alle' ? allView(n) : shows.length ? (state.view === 'zeit' ? byTime(shows) : byFilm(shows)) : (d.shows.length ? noMatch() : null),
    elsewhere());
}

function dayBar(days, day) {
  const today = now().slice(0, 10);
  if (days.length < 2 && !days[0]?.count) return null;
  const bar = h('div', { class: 'daybar', role: 'tablist', 'aria-label': 'Tag' },
    ...days.map((x) => h('button', {
      type: 'button', role: 'tab', class: 'day' + (x.date === day ? ' on' : ''), 'aria-selected': String(x.date === day),
      onclick: () => setDay(x.date),
    }, h('span', { class: 'day-name' }, fmtDay(x.date, today)), h('span', { class: 'day-count' }, String(x.count)))));
  // gewählten Tag sichtbar halten
  requestAnimationFrame(() => bar.querySelector('.day.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  return bar;
}

function byFilm(shows) {
  return h('ul', { class: 'films' }, ...groupByFilm(shows, state.data).map((g) => h('li', { class: 'film-card' },
    filmLink(g.film, poster(g.film, 'small')),
    h('div', { class: 'film-body' },
      h('div', { class: 'film-head' },
        filmLink(g.film, h('h2', { class: 'film-title' }, g.film.title)),
        watchButton(g.film), filmMenu(g.film)),
      filmMeta(g.film),
      h('div', { class: 'by-cinema' }, ...g.byCinema.map((c) => h('div', { class: 'cinema-row' },
        h('span', { class: 'cinema-name' }, cinemaName(c.cinema)),
        h('div', { class: 'times' }, ...c.shows.map((s) => timeChip(s))))))))));
}

/** Alle Filme, die irgendwo angekündigt sind – mit Zeitraum, Kinos und nächster Vorstellung */
function allView(n) {
  const today = n.slice(0, 10);
  const list = allFilms(state.data, state.filters, n, state.sort);
  if (!state.data.shows.length) return null;
  const range = RANGES.find((x) => x.value === state.filters.days);
  const head = h('div', { class: 'all-head' },
    h('h1', { class: 'day-title' }, 'Alle Filme', h('span', { class: 'muted small' }, ` ${range.value ? range.long + ' · ' : ''}${list.length} Filme`)),
    h('div', { class: 'all-controls' },
      chips([{ value: 'titel', label: 'A–Z' }, { value: 'naechste', label: 'Nächste zuerst' }], state.sort, setSort, 'sort-toggle'),
      chips(RANGES, state.filters.days, (v) => setFilters({ days: v }), 'range-toggle')));
  if (!list.length) return [head, noMatch()];
  const span = (a, b) => (dayOf(a) === dayOf(b) ? fmtDay(dayOf(a), today) : `${fmtDay(dayOf(a), today)} – ${fmtDay(dayOf(b), today)}`);
  return [head, h('ul', { class: 'films' }, ...list.map((g) => h('li', { class: 'film-card' },
    filmLink(g.film, poster(g.film, 'small')),
    h('div', { class: 'film-body' },
      h('div', { class: 'film-head' },
        filmLink(g.film, h('h2', { class: 'film-title' }, g.film.title)),
        watchButton(g.film), filmMenu(g.film)),
      filmMeta(g.film),
      h('div', { class: 'all-when' }, h('strong', null, span(g.first, g.last)), ` · ${g.shows.length} ${g.shows.length === 1 ? 'Vorstellung' : 'Vorstellungen'}`),
      h('div', { class: 'all-where small muted' }, g.cinemas.map((c) => cinemaName(c)).join(' · ')),
      h('div', { class: 'times' }, ...g.shows.slice(0, 3).map((s) => timeChip(s, { withDay: fmtDay(dayOf(s.start), today), withHall: false })),
        g.shows.length > 3 ? filmLink(g.film, h('span', { class: 'more small' }, `+${g.shows.length - 3} ›`)) : null)))))];
}

function byTime(shows) {
  const out = [];
  let hour = null;
  for (const s of shows) {
    const hh = timeOf(s.start).slice(0, 2);
    if (hh !== hour) { hour = hh; out.push(h('li', { class: 'hour' }, `${hh}:00`)); }
    const film = state.data.films[s.film];
    out.push(h('li', { class: 'row-show' },
      timeChip(s, { withHall: false }),
      h('div', { class: 'row-main' },
        filmLink(film, h('span', { class: 'row-title' }, film.title)),
        h('span', { class: 'row-place' }, [cinemaName(s.cinema), hallLabel(s.hall), film.duration && `${film.duration} min`, s.note].filter(Boolean).join(' · '))),
      watchButton(film), filmMenu(film)));
  }
  return h('ul', { class: 'timeline' }, ...out);
}

function activeFilters() {
  const f = state.filters;
  const items = [];
  if (f.cinemas.length) items.push([f.cinemas.map((c) => cinemaName(c)).join(', '), { cinemas: [] }]);
  if (f.lang !== 'all') items.push([LANGS.find((l) => l.value === f.lang).label, { lang: 'all' }]);
  if (f.from) items.push([FROM.find((x) => x.value === f.from).label, { from: 0 }]);
  if (f.formats.length) items.push([f.formats.join(', '), { formats: [] }]);
  if (f.genre) items.push([f.genre, { genre: '' }]);
  if (!items.length) return null;
  return h('div', { class: 'active-filters' }, ...items.map(([label, reset]) =>
    h('button', { type: 'button', class: 'filter-tag', onclick: () => setFilters(reset), 'aria-label': `Filter ${label} entfernen` }, label, h('span', { 'aria-hidden': 'true' }, ' ✕'))));
}

function filterButton() {
  const n = activeFilterCount(state.filters);
  return h('button', { type: 'button', class: 'btn filter-btn' + (n ? ' active' : ''), onclick: openFilters },
    'Filter', n ? h('span', { class: 'badge' }, String(n)) : null);
}

/** Filter-Dialog: wirkt sofort, «Zurücksetzen» stellt alles auf Standard */
export function openFilters() {
  const d = state.data;
  const f = state.filters;
  const groups = [...new Set(d.cinemas.map((c) => c.group))];
  const cinemaBox = h('div', { class: 'cinema-picks' }, ...groups.map((g) => h('div', { class: 'cinema-group' },
    h('div', { class: 'group-name' }, g),
    h('div', { class: 'checks' }, ...d.cinemas.filter((c) => c.group === g).map((c) => h('label', { class: 'pick' },
      h('input', { type: 'checkbox', checked: f.cinemas.includes(c.id), onchange: (e) => {
        const set = new Set(state.filters.cinemas);
        if (e.target.checked) set.add(c.id); else set.delete(c.id);
        setFilters({ cinemas: d.cinemas.map((x) => x.id).filter((x) => set.has(x)) });
      } }),
      h('span', null, c.name)))))));
  const genres = genresOf(d);
  const content = h('div', { class: 'filters', 'data-noautofocus': '' },
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Kinos'), h('p', { class: 'hint' }, 'Nichts angehakt = alle Kinos.'), cinemaBox),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Sprache'), chips(LANGS, f.lang, (v) => setFilters({ lang: v }))),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Beginn'), chips(FROM, f.from, (v) => setFilters({ from: v }))),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Zeitraum'), h('p', { class: 'hint' }, 'Welche Tage die Tagesleiste und «Alle» zeigen.'),
      chips(RANGES, f.days, (v) => setFilters({ days: v }))),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Format'),
      h('div', { class: 'checks' }, ...FORMATS.map((x) => h('label', { class: 'pick' },
        h('input', { type: 'checkbox', checked: f.formats.includes(x), onchange: (e) => {
          const set = new Set(state.filters.formats);
          if (e.target.checked) set.add(x); else set.delete(x);
          setFilters({ formats: FORMATS.filter((y) => set.has(y)) });
        } }), h('span', null, x))))),
    genres.length ? h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Genre'),
      h('select', { onchange: (e) => setFilters({ genre: e.target.value }) },
        h('option', { value: '' }, 'Alle Genres'),
        ...genres.map((g) => h('option', { value: g, selected: g === f.genre }, g)))) : null);
  modal('Filter', content, [
    { label: 'Zurücksetzen', onClick: () => { setFilters({ ...DEFAULT_FILTERS, q: state.filters.q, days: state.filters.days }); } },
    { label: 'Fertig', primary: true },
  ]);
}

/** Kinos, deren Programm Reel nicht holen kann (z.B. Pathé) – mit Link zum Kino; dazu Quellenangaben */
function elsewhere() {
  const off = state.data.sources.filter((s) => s.off && s.url && s.elsewhere !== false);
  const credits = state.data.sources.filter((s) => !s.off && s.credit?.url);
  if (!off.length && !credits.length) return null;
  return h('p', { class: 'elsewhere small' },
    off.length ? 'Nicht in Reel: ' : null,
    ...off.flatMap((s, i) => [i ? ' · ' : null, h('a', { href: s.url, target: '_blank', rel: 'noopener' }, `${s.name} ↗`)]),
    off.length > 0 && credits.length > 0 ? ' · ' : null,
    ...credits.flatMap((s, i) => [i ? ' · ' : null, h('a', { href: s.credit.url, target: '_blank', rel: 'noopener' }, `${s.credit.label} ↗`)]));
}

function noMatch() {
  const any = activeFilterCount(state.filters) || state.filters.q;
  const alle = state.view === 'alle';
  return emptyState(any ? (alle ? 'Nichts passt zu Suche und Filtern.' : 'Für diesen Tag passt nichts zu Suche und Filtern.') : alle ? 'In diesem Zeitraum sind keine Vorstellungen.' : 'An diesem Tag sind keine Vorstellungen mehr.',
    any ? h('button', { class: 'btn', onclick: () => setFilters({ ...DEFAULT_FILTERS, lang: 'all', days: state.filters.days }) }, 'Alle Vorstellungen zeigen')
      : alle && state.filters.days && state.data.shows.length ? h('button', { class: 'btn', onclick: () => setFilters({ days: 0 }) }, 'Ganzen Zeitraum zeigen') : null);
}

function firstRun() {
  const d = state.data;
  const text = d.fetching ? 'Reel holt gerade das Programm. Das dauert etwa eine Minute …'
    : d.fetchedAt ? 'Im Moment ist kein Programm vorhanden. Unter «Einstellungen» siehst du, ob eine Quelle Probleme hat.' : 'Noch kein Programm geholt.';
  return emptyState(text,
    state.data.fetching ? null : h('a', { class: 'btn primary', href: '#einstellungen' }, 'Zu den Quellen'));
}
