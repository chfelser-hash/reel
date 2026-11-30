// Bausteine, die mehrere Ansichten brauchen: Plakat, Zeit-Knopf, Filmangaben, Merken-Knopf.
import { h } from '../ui.js';
import { state, toggleWatch, isWatched } from '../app.js';
import { fmtDuration, fmtAge, timeOf } from '../reel.js';

export function poster(film, cls = '') {
  const initials = (film?.title || '?').replace(/^(der|die|das|the|le|la)\s+/i, '').slice(0, 2);
  return h('div', { class: 'poster ' + cls, 'aria-hidden': 'true' },
    h('span', { class: 'poster-fallback' }, initials),
    film?.poster ? h('img', { src: film.poster, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer', onerror: (e) => e.target.remove() }) : null);
}

/** «1 h 52 · ab 12 · Drama, Thriller» */
export function filmMeta(film, { genres = true } = {}) {
  const parts = [fmtDuration(film.duration), fmtAge(film.age), genres ? (film.genres || []).slice(0, 3).join(', ') : ''].filter(Boolean);
  return h('div', { class: 'film-meta' }, parts.join(' · '));
}

export const cinemaName = (id, short = true) => {
  const c = state.data.cinemas.find((x) => x.id === id);
  return c ? (short ? c.short : c.name) : id;
};

/** Zeit-Knopf → Ticket-Seite des Kinos */
export function timeChip(s, { withDay = false, withPlace = false, withHall = true } = {}) {
  const hall = hallLabel(s.hall);
  const title = [cinemaName(s.cinema, false), hall, s.lang?.label, ...(s.formats || []), s.note].filter(Boolean).join(' · ');
  return h('a', { class: 'time' + (s.lang?.de ? ' de' : s.lang?.audio ? ' ov' : ''), href: s.url, target: '_blank', rel: 'noopener', title },
    withDay ? h('span', { class: 'time-day' }, withDay) : null,
    h('strong', null, timeOf(s.start)),
    s.lang?.label ? h('span', { class: 'lang' }, s.lang.label) : null,
    ...(s.formats || []).map((f) => h('span', { class: 'fmt' }, f)),
    withPlace ? h('span', { class: 'place' }, [cinemaName(s.cinema), s.hall].filter(Boolean).join(' ')) : (withHall && s.hall && s.hall.length <= 4 && !(s.formats || []).includes(s.hall) ? h('span', { class: 'hall', 'aria-label': `Saal ${s.hall}` }, s.hall) : null));
}

/** «Saal 2», aber «IMAX» */
export const hallLabel = (hall) => (!hall ? '' : /^\d+$/.test(hall) ? `Saal ${hall}` : hall);

export function watchButton(film, { label = false } = {}) {
  const on = isWatched(film.id);
  return h('button', {
    type: 'button',
    class: (label ? 'btn small watch-btn' : 'star') + (on ? ' on' : ''),
    'aria-pressed': String(on),
    'aria-label': on ? 'Von der Merkliste nehmen' : 'Auf die Merkliste',
    title: on ? 'Von der Merkliste nehmen' : 'Auf die Merkliste',
    onclick: (e) => { e.preventDefault(); e.stopPropagation(); toggleWatch(film); },
  }, on ? '★' : '☆', label ? (on ? ' Gemerkt' : ' Merken') : null);
}

export const filmLink = (film, ...children) => h('a', { class: 'film-link', href: '#film/' + encodeURIComponent(film.id) }, ...children);

export function emptyState(text, ...extra) {
  return h('div', { class: 'empty-state' }, h('p', null, text), ...extra);
}
