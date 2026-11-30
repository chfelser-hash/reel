// Einstellungen: Quellen (Stand, Fehler, jetzt holen), Kinos und Startansicht, Über Reel / Aktualisieren.
import { h, fill, chips, confirmDialog } from '../ui.js';
import { state, api, act, setFilters, setView } from '../app.js';
import { fmtDay } from '../reel.js';

const p2 = (n) => String(n).padStart(2, '0');
function fmtStamp(ms) {
  if (!ms) return '–';
  const d = new Date(ms);
  const iso = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  const today = new Date();
  const t = `${today.getFullYear()}-${p2(today.getMonth() + 1)}-${p2(today.getDate())}`;
  const back = new Date(today); back.setDate(back.getDate() - 1);
  const y = `${back.getFullYear()}-${p2(back.getMonth() + 1)}-${p2(back.getDate())}`;
  const day = iso === t ? 'heute' : iso === y ? 'gestern' : fmtDay(iso, t);
  return `${day} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}
const fmtVersionDate = (iso) => (iso ? `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}.${iso.slice(0, 4)}` : '');

const block = (id, title, ...content) => h('section', { class: 'block', id: 'set-' + id }, h('h2', null, title), h('div', { class: 'setup' }, ...content));

export function renderSettings(root) {
  const d = state.data;
  fill(root, 
    h('h1', { class: 'page-title' }, 'Einstellungen'),
    sources(d),
    cinemas(d),
    view(),
    about(d));
}

// ---------- Quellen ----------
function sources(d) {
  return block('quellen', 'Quellen',
    h('p', { class: 'hint' }, /^\d\d:\d\d$/.test(d.fetchAt) ? `Reel holt das Programm jede Nacht um ${d.fetchAt} Uhr direkt bei den Kinos. Fällt eine Quelle aus, bleibt ihr letzter Stand stehen.` : 'Der nächtliche Abruf ist ausgeschaltet (FETCH_AT). Das Programm lässt sich hier von Hand holen.'),
    h('ul', { class: 'sources' }, ...d.sources.map((s) => s.off ? h('li', { class: 'source off' },
      h('span', { class: 'source-dot', 'aria-hidden': 'true' }, '↗'),
      h('div', { class: 'grow' },
        h('div', { class: 'source-name' }, s.name),
        h('div', { class: 'small muted' }, s.reason, ' ', s.url ? h('a', { href: s.url, target: '_blank', rel: 'noopener' }, 'Zum Programm') : null))) : h('li', { class: 'source ' + (s.ok === false ? 'bad' : s.ok ? 'good' : 'none') },
      h('span', { class: 'source-dot', 'aria-hidden': 'true' }, s.ok === false ? '✕' : s.ok ? '✓' : '·'),
      h('div', { class: 'grow' },
        h('div', { class: 'source-name' }, s.name),
        h('div', { class: 'small muted' },
          s.lastSuccess ? `Stand ${fmtStamp(s.lastSuccess)} · ${s.shows} Vorstellungen` : 'Noch nie erfolgreich geholt'),
        s.ok === false ? h('div', { class: 'small neg' }, `Letzter Versuch ${fmtStamp(s.lastTry)}: ${s.error}`) : null)))),
    h('div', { class: 'row gap wrap' },
      h('button', {
        class: 'btn primary', disabled: d.fetching,
        onclick: () => act('POST', '/api/fetch', undefined, { done: 'Programm wird geholt …' }),
      }, d.fetching ? 'Wird gerade geholt …' : 'Jetzt aktualisieren')));
}

// ---------- Kinos ----------
function cinemas(d) {
  const f = state.filters;
  const all = !f.cinemas.length;
  return block('kinos', 'Kinos im Programm',
    h('p', { class: 'hint' }, 'Welche Kinos das Programm zeigt (gleich wie im Filter, gilt auf diesem Gerät). Nichts angehakt = alle.'),
    h('div', { class: 'checks cols' }, ...d.cinemas.map((c) => h('label', { class: 'pick' },
      h('input', { type: 'checkbox', checked: !all && f.cinemas.includes(c.id), onchange: (e) => {
        const set = new Set(state.filters.cinemas);
        if (e.target.checked) set.add(c.id); else set.delete(c.id);
        setFilters({ cinemas: d.cinemas.map((x) => x.id).filter((x) => set.has(x)) });
      } }),
      h('span', null, c.name, h('span', { class: 'muted small' }, ` · ${c.group}`))))),
    all ? null : h('button', { class: 'btn small ghost', onclick: () => setFilters({ cinemas: [] }) }, 'Alle Kinos zeigen'));
}

function view() {
  return block('ansicht', 'Programm anzeigen',
    h('p', { class: 'hint' }, 'Nach Film gruppiert (jeder Film einmal mit allen Zeiten) oder nach Uhrzeit.'),
    chips([{ value: 'film', label: 'Nach Film' }, { value: 'zeit', label: 'Nach Uhrzeit' }], state.view, setView));
}

// ---------- Über Reel / Aktualisieren ----------
function about(d) {
  const box = h('div', { class: 'update-box' });
  const btn = h('button', { class: 'btn small', onclick: () => checkUpdates(box, btn) }, 'Nach Updates suchen');
  return block('about', 'Über Reel',
    h('p', null, h('strong', null, `Version ${d.version}`), d.versionDate ? h('span', { class: 'muted' }, ` vom ${fmtVersionDate(d.versionDate)}`) : null),
    h('p', { class: 'hint' }, 'Reel zeigt nur, was die Kinos selbst veröffentlichen. Tickets kaufst du wie gewohnt beim Kino – ein Tipp auf die Zeit öffnet die Ticketseite.'),
    h('div', { class: 'row gap wrap' }, btn),
    box);
}

async function checkUpdates(box, btn) {
  btn.disabled = true;
  box.replaceChildren(h('p', { class: 'muted small' }, 'Frage GitHub nach neuen Versionen …'));
  let r;
  try { r = await api('GET', '/api/update'); } catch (ex) { btn.disabled = false; return box.replaceChildren(h('p', { class: 'form-error' }, ex.message)); }
  btn.disabled = false;
  if (!r.enabled) return box.replaceChildren(h('p', { class: 'muted small' }, r.reason));
  const parts = [];
  if (r.dirty?.length) parts.push(h('p', { class: 'warn small' }, `Achtung: ${r.dirty.length} Programmdatei(en) wurden auf der NAS von Hand geändert – eine Aktualisierung überschreibt sie.`));
  if (r.newer.length) {
    const target = r.newer[0];
    parts.push(
      h('p', null, h('strong', null, `Version ${target} verfügbar`)),
      r.changelog.length ? h('div', { class: 'changelog' }, r.changelog.map((x) => h('div', null, h('strong', null, x.version), h('span', { class: 'muted small' }, ' vom ' + fmtVersionDate(x.date)), h('ul', null, x.changes.map((y) => h('li', null, y)))))) : null,
      h('button', { class: 'btn primary', onclick: () => applyUpdate(box, target, false) }, `Jetzt auf ${target} aktualisieren`));
  } else parts.push(h('p', { class: 'pos small' }, `Reel ist aktuell (${r.current}).`));
  const others = r.versions.filter((x) => x !== r.current && !r.newer.includes(x));
  if (others.length) {
    const sel = h('select', null, others.map((x) => h('option', { value: x }, x)));
    parts.push(h('details', { class: 'help' }, h('summary', null, 'Zu einer früheren Version zurück'),
      h('div', { class: 'row gap' }, sel, h('button', { class: 'btn small', onclick: () => applyUpdate(box, sel.value, true) }, 'Wechseln'))));
  }
  box.replaceChildren(...parts.filter(Boolean));
}

async function applyUpdate(box, target, back) {
  if (!(await confirmDialog(back ? 'Frühere Version' : 'Aktualisieren', `Reel auf Version ${target} umstellen? Die Merkliste wird vorher gesichert. Reel startet danach neu (ein paar Sekunden).`, back ? 'Wechseln' : 'Aktualisieren', back))) return;
  box.replaceChildren(h('p', null, `Stelle auf ${target} um …`));
  let r;
  try { r = await api('POST', '/api/update', { version: target }); } catch (ex) { return box.replaceChildren(h('p', { class: 'form-error' }, ex.message)); }
  if (!r?.restart) return box.replaceChildren(h('p', { class: 'warn' }, `Version ${target} ist eingespielt. Bitte Reel jetzt neu starten.`));
  box.replaceChildren(h('p', null, 'Reel startet neu …'));
  for (let i = 0; i < 60; i++) {
    await new Promise((res) => setTimeout(res, 2000));
    try {
      const st = await (await fetch('/api/status', { cache: 'no-store' })).json();
      if (st.version === target) { location.reload(); return; }
    } catch { /* startet noch */ }
  }
  box.replaceChildren(h('p', { class: 'warn' }, 'Reel antwortet noch nicht mit der neuen Version. Seite in einer Minute neu laden.'));
}
