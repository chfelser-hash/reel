// Reel – Oberfläche: Zustand, Server-Abgleich, Navigation.
import { h, toast, fill } from './ui.js';
import { cleanFilters, localStamp } from './reel.js';
import { renderProgram } from './views/program.js';
import { renderFilm } from './views/film.js';
import { renderPreview } from './views/preview.js';
import { renderWatch } from './views/watch.js';
import { renderSettings } from './views/settings.js';
import { renderSetup, renderLogin, renderInvite } from './views/auth.js';

const ROUTES = {
  programm: { label: 'Programm', icon: '▦', render: renderProgram },
  vorschau: { label: 'Vorschau', icon: '✦', render: renderPreview },
  merkliste: { label: 'Merkliste', icon: '★', render: renderWatch },
  einstellungen: { label: 'Einstellungen', icon: '⚙', render: renderSettings },
  film: { render: renderFilm, hidden: true },
};

export const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* ohne Speicher */ } return null; };
const readJson = (k) => { try { return JSON.parse(store(k) || 'null'); } catch { return null; } };

export const state = {
  data: null,
  online: true,
  dirty: false,
  filters: loadFilters(),
  status: null, // {needsSetup, me, hasLegacy}
  view: ['zeit', 'alle'].includes(store('reel-view')) ? store('reel-view') : 'film',
  sort: store('reel-sort') === 'naechste' ? 'naechste' : 'titel',
  day: null,
};

/** Gespeicherte Filter; ältere Stände (vor 1.1.0) bekommen den neuen Standard «Originalversion» */
function loadFilters() {
  const raw = readJson('reel-filters');
  if (raw && raw.v !== 2) raw.lang = 'ov';
  return cleanFilters(raw);
}

export function setSort(v) {
  state.sort = v;
  store('reel-sort', v);
  savePrefs();
  render();
}

// ---------- Anzeige-Einstellungen im Konto (auf allen Geräten gleich) ----------
// Auf dem Gerät bleibt eine Kopie (schneller Start, offline); massgebend ist der Stand im Konto.
let prefsTimer = null;
let savingPrefs = false; // solange gespeichert wird, keine älteren Stände vom Server übernehmen
function savePrefs() {
  clearTimeout(prefsTimer);
  savingPrefs = true;
  store('reel-prefs-dirty', '1'); // falls die Seite vor dem Speichern geschlossen wird: beim nächsten Start nachholen
  prefsTimer = setTimeout(async () => {
    const { q, ...filters } = state.filters;
    try {
      const r = await api('PUT', '/api/me/prefs', { filters, view: state.view, sort: state.sort });
      state.prefsAt = r.prefs.at;
      store('reel-prefs-dirty', null);
    } catch { /* beim nächsten Start */ } finally { savingPrefs = false; }
  }, 300);
}

/** Einstellungen aus dem Konto übernehmen (beim Start oder wenn ein anderes Gerät sie geändert hat) */
function applyPrefs(p) {
  if (savingPrefs) return;
  // Noch nichts im Konto, oder hier geändert und noch nicht gespeichert: Stand dieses Geräts ins Konto
  if (!p || (store('reel-prefs-dirty') && state.prefsAt === undefined)) {
    if (state.prefsAt === undefined) { state.prefsAt = -1; savePrefs(); }
    return;
  }
  if (p.at === state.prefsAt) return;
  state.prefsAt = p.at;
  state.filters = cleanFilters({ ...p.filters, q: state.filters.q });
  state.view = p.view;
  state.sort = p.sort;
  store('reel-filters', JSON.stringify({ ...p.filters, v: 2 }));
  store('reel-view', p.view);
  store('reel-sort', p.sort);
}

export function setFilters(patch) {
  state.filters = cleanFilters({ ...state.filters, ...patch });
  const { q, ...keep } = state.filters; // Suche nicht dauerhaft merken
  store('reel-filters', JSON.stringify({ ...keep, v: 2 }));
  if (!('q' in patch && Object.keys(patch).length === 1)) savePrefs();
  render();
}
export function setView(v) {
  state.view = v;
  store('reel-view', v);
  savePrefs();
  render();
}
export function setDay(d) {
  state.day = d;
  render();
}

export const route = () => (location.hash.slice(1).split('/')[0] || 'programm');
export const routeArg = () => decodeURIComponent(location.hash.slice(1).split('/')[1] || '');
export const now = () => localStamp();

// ---------- Server ----------
async function rawFetch(method, url, body) {
  return fetch(url, {
    method,
    headers: method === 'GET' ? {} : { 'Content-Type': 'application/json', 'X-Reel': '1' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  });
}

export async function api(method, url, body) {
  let res;
  try {
    res = await rawFetch(method, url, body);
  } catch {
    setOnline(false);
    throw new Error('Keine Verbindung zum Reel-Server');
  }
  setOnline(true);
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
  if (res.status === 401 && !/^\/api\/(login|setup|invite|me\/password)/.test(url)) { signedOut(); throw new Error('Bitte anmelden'); }
  if (!res.ok) throw new Error(data?.error || 'Fehler ' + res.status);
  return data;
}

/** API-Aufruf mit Fehlermeldung als Toast; lädt danach die Daten neu */
export async function act(method, url, body, opts = {}) {
  try {
    const r = await api(method, url, body);
    await refresh(true);
    if (opts.done) toast(opts.done);
    return r ?? true;
  } catch (e) {
    toast(e.message, { error: true });
    return null;
  }
}

function setOnline(v) {
  if (state.online === v) return;
  state.online = v;
  document.body.classList.toggle('offline', !v);
}

export async function refresh(force = false) {
  const d = state.data;
  let r;
  if (!state.status?.me) return;
  try {
    const q = !force && d ? `/api/data?rev=${d.rev}&fetching=${d.fetching}&today=${d.today}` : '/api/data';
    const res = await rawFetch('GET', q);
    setOnline(true);
    if (res.status === 401) return signedOut();
    r = await res.json();
  } catch {
    setOnline(false);
    return;
  }
  if (r.same) return;
  const wasFetching = d?.fetching;
  state.data = r;
  applyPrefs(r.prefs);
  if (wasFetching && !r.fetching) toast('Programm aktualisiert');
  render();
}

// Abgleich: alle 30 Sekunden, während eines Abrufs alle 3 Sekunden
(function poll() {
  setTimeout(async () => { if (!document.hidden) await refresh(); poll(); }, state.data?.fetching ? 3000 : 30000);
})();
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });

/** Merkliste umschalten */
export async function toggleWatch(film) {
  const on = state.data.watch.some((w) => w.id === film.id);
  return on
    ? act('DELETE', `/api/watch/${encodeURIComponent(film.id)}`, undefined, { done: 'Von der Merkliste entfernt' })
    : act('POST', '/api/watch', { id: film.id, title: film.title }, { done: 'Auf der Merkliste' });
}
export const isWatched = (id) => !!state.data?.watch.some((w) => w.id === id);

export const HIDE_LABEL = { seen: 'Gesehen', skip: 'Interessiert mich nicht' };
export const hiddenOf = (id) => state.data?.hidden?.find((x) => x.id === id) || null;

/** Film ausblenden – mit «Rückgängig» in der Meldung */
export async function hideFilm(film, reason) {
  const wasWatched = isWatched(film.id);
  const r = await act('POST', '/api/hidden', { id: film.id, title: film.title, reason });
  if (!r) return;
  toast(`«${film.title}» ausgeblendet (${HIDE_LABEL[reason]})`, { action: { label: 'Rückgängig', fn: async () => {
    await act('DELETE', `/api/hidden/${encodeURIComponent(film.id)}`);
    if (wasWatched && !isWatched(film.id)) await act('POST', '/api/watch', { id: film.id, title: film.title });
  } } });
}
export const unhideFilm = (id) => act('DELETE', `/api/hidden/${encodeURIComponent(id)}`, undefined, { done: 'Wird wieder angezeigt' });

// ---------- Anmeldung ----------
/** Sitzung abgelaufen oder abgemeldet → Anmeldeseite */
export function signedOut() {
  state.data = null;
  state.prefsAt = undefined;
  state.status = { ...(state.status || {}), me: null };
  render();
}

export async function logout() {
  try { await api('POST', '/api/logout'); } catch { /* egal */ }
  signedOut();
}

// ---------- Darstellung ----------
const main = () => document.getElementById('main');

export function render() {
  // Einladungslink, Einrichten, Anmelden – ohne Daten
  // Schon angezeigte Formulare nicht neu aufbauen – sonst wäre Eingetipptes weg
  const authView = route() === 'einladung' ? 'auth:einladung/' + routeArg() : state.status?.needsSetup ? 'auth:setup' : state.status && !state.status.me ? 'auth:login' : null;
  if (authView) {
    if (main().dataset.view === authView) return;
    if (authView === 'auth:setup') renderSetup(main(), state.status);
    else if (authView === 'auth:login') renderLogin(main());
    else renderInvite(main(), routeArg());
    main().dataset.view = authView;
    return;
  }
  if (!state.data) return;
  // Läuft gerade ein Dialog, nicht dazwischenfunken
  if (document.querySelector('dialog[open]')) { state.dirty = true; return; }
  // Während getippt wird (Suche), Fokus und Cursor behalten
  const active = document.activeElement;
  const keepFocus = active?.dataset?.keep ? { key: active.dataset.keep, pos: active.selectionStart } : null;
  state.dirty = false;
  const r = ROUTES[route()] ? route() : 'programm';
  document.body.dataset.route = r;
  renderTopbar(r);
  const scroll = window.scrollY;
  const viewKey = r + '/' + routeArg();
  const keep = main().dataset.view === viewKey;
  main().dataset.view = viewKey;
  ROUTES[r].render(main());
  if (keep) window.scrollTo(0, scroll);
  if (keepFocus) {
    const el = document.querySelector(`[data-keep="${keepFocus.key}"]`);
    if (el) { el.focus(); try { el.setSelectionRange(keepFocus.pos, keepFocus.pos); } catch { /* egal */ } }
  }
}

// Nach dem Schliessen eines Dialogs aufgeschobene Aktualisierung nachholen
new MutationObserver(() => { if (state.dirty && !document.querySelector('dialog[open]')) render(); }).observe(document.body, { childList: true });

export const isAdmin = () => !!state.data?.me?.admin;

const brand = () => h('a', { class: 'brand', href: '#programm' }, h('img', { class: 'logo', src: '/icons/icon.svg', alt: '' }), h('span', null, 'Reel'));

function renderTopbar(r) {
  const tabRoute = r === 'film' ? null : r;
  fill(document.getElementById('topbar'),
    brand(),
    h('span', { class: 'spacer' }),
    state.data.fetching ? h('span', { class: 'fetching', title: 'Das Programm wird gerade geholt' }, 'aktualisiert …') : null,
    h('span', { class: 'conn', title: 'Keine Verbindung zum Server' }, 'offline'));
  document.getElementById('tabbar').replaceChildren(...Object.entries(ROUTES).filter(([, v]) => !v.hidden).map(([k, v]) =>
    h('a', { href: '#' + k, class: 'tab' + (k === tabRoute ? ' on' : ''), 'aria-current': k === tabRoute ? 'page' : null },
      h('span', { class: 'tab-icon', 'aria-hidden': 'true' }, v.icon), h('span', null, v.label),
      k === 'merkliste' && state.data.watch.length ? h('span', { class: 'badge' }, String(state.data.watch.length)) : null)));
}

// ---------- Start ----------
// Zurück vom Film ins Programm: an derselben Stelle weiterlesen
const scrolls = {};
let lastRoute = route();
window.addEventListener('hashchange', () => {
  scrolls[lastRoute] = window.scrollY;
  lastRoute = route();
  render();
  window.scrollTo(0, lastRoute === 'film' ? 0 : scrolls[lastRoute] || 0);
});

/** Start (auch nach Anmelden/Einrichten): Status holen, dann Daten oder Anmeldeseite */
export async function start() {
  try {
    state.status = await (await rawFetch('GET', '/api/status')).json();
    setOnline(true);
  } catch {
    setOnline(false);
    main().replaceChildren(h('p', { class: 'loading' }, 'Der Reel-Server ist nicht erreichbar. Ich versuche es weiter …'));
    setTimeout(start, 3000);
    return;
  }
  if (state.status.me) await refresh(true);
  render();
}

start();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});
