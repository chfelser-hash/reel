// Die wichtigsten Wege im Browser (Handy-Grösse): Programm holen, Tag wählen, suchen, filtern,
// Ansicht wechseln, Film öffnen, merken, Vorschau. Nur erfundene Kinodaten.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startServer } from './helpers.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
let srv, browser, page;
const errors = [];

before(async () => {
  srv = await startServer();
  browser = await chromium.launch();
  page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'de-CH', timezoneId: 'Europe/Zurich' });
  // Plakate der Testdaten zeigen auf example.org – nicht laden
  await page.route(/example\.org/, (r) => r.abort());
  page.on('pageerror', (e) => errors.push(String(e)));
});
after(async () => {
  await browser?.close();
  await srv?.stop();
});

test('Erster Start: einrichten mit Code, dann Programm über die Einstellungen holen', { timeout: 60000 }, async () => {
  await page.goto(srv.base + '/');
  await page.waitForSelector('h1:has-text("Reel einrichten")');
  await page.fill('input[name=code]', 'FALS-CH00');
  await page.fill('input[name=name]', 'Christoph');
  await page.fill('input[name=password]', 'geheim-123');
  await page.fill('input[name=password2]', 'geheim-123');
  await page.click('button:has-text("Einrichten")');
  await page.waitForSelector('.form-error:has-text("Einrichtungscode falsch")');
  await page.fill('input[name=code]', srv.setupCode().toLowerCase());
  await page.click('button:has-text("Einrichten")');
  await page.waitForSelector('text=Noch kein Programm geholt.');
  await page.click('text=Zu den Quellen');
  await page.waitForSelector('#set-quellen');
  await page.click('button:has-text("Jetzt aktualisieren")');
  await page.waitForFunction(() => document.querySelectorAll('.source.good').length === 4, null, { timeout: 20000 });
  assert.equal(await page.locator('.source.good').count(), 4);
});

test('Programm: Morgen, nach Film gruppiert, Suche', { timeout: 60000 }, async () => {
  await page.click('.tab:has-text("Programm")');
  await page.click('.day:has-text("Morgen")');
  await page.waitForSelector('.film-card');
  // Standard: Originalversion – Synchronfassungen und Anlässe ohne Sprache fallen weg
  assert.equal(await page.locator('.filter-tag').textContent(), 'Originalversion ✕');
  const titles = await page.locator('.film-card .film-title').allTextContents();
  assert.deepEqual(titles, ['Nebelhorn', 'The Glass Orchard: Second Harvest']);
  assert.equal(await page.locator('.film-card', { hasText: 'Glass' }).locator('.time').count(), 1, 'deutsche Synchronfassung ausgeblendet');
  const neb = page.locator('.film-card', { hasText: 'Nebelhorn' });
  assert.deepEqual(await neb.locator('.cinema-name').allTextContents(), ['Pathé', 'Cinedome', 'cineMovie']);
  await page.fill('input.search', 'glass');
  await page.waitForFunction(() => document.querySelectorAll('.film-card').length === 1);
  assert.equal(await page.locator('input.search').inputValue(), 'glass', 'Suche behält den Text beim Tippen');
  await page.fill('input.search', 'gibtsnicht');
  await page.waitForSelector('text=Alle Vorstellungen zeigen');
  await page.click('text=Alle Vorstellungen zeigen');
  await page.waitForFunction(() => document.querySelectorAll('.film-card').length === 3);
});

test('Filter: nur Deutsch, dann über das Filter-Schildchen wieder weg', { timeout: 60000 }, async () => {
  await page.click('.filter-btn');
  await page.click('dialog .chip:has-text("Deutsch")');
  await page.click('dialog button:has-text("Fertig")');
  await page.waitForSelector('.filter-tag');
  const chips = page.locator('.film-card .time');
  const n = await chips.count();
  assert.ok(n >= 1);
  for (let i = 0; i < n; i++) assert.match(await chips.nth(i).getAttribute('class'), /\bde\b/);
  assert.equal(await page.locator('.filter-btn .badge').textContent(), '1');
  await page.click('.filter-tag');
  await page.waitForFunction(() => !document.querySelector('.filter-tag'));
  // Filter bleibt nach dem Neuladen (auf dem Gerät gespeichert) – hier: Kino wählen und neu laden
  await page.click('.filter-btn');
  await page.click('dialog label.pick:has-text("Kellerkino")');
  await page.click('dialog button:has-text("Fertig")');
  await page.reload();
  await page.waitForSelector('.filter-tag:has-text("Kellerkino")');
  // warten, bis die Einstellung im Konto gespeichert ist
  for (let i = 0; i < 100; i++) {
    if (await page.evaluate(async () => (await (await fetch('/api/data')).json()).prefs?.filters.cinemas.includes('kellerkino'))) break;
    await page.waitForTimeout(100);
  }
  // … und auf einem anderen Gerät mit demselben Konto (gehört zum Konto)
  const other = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'de-CH', timezoneId: 'Europe/Zurich' });
  const p3 = await other.newPage();
  await p3.goto(srv.base + '/');
  await p3.fill('input[name=name]', 'Christoph');
  await p3.fill('input[name=password]', 'geheim-123');
  await p3.click('button:has-text("Anmelden")');
  await p3.waitForSelector('.filter-tag:has-text("Kellerkino")');
  await other.close();
  await page.click('.filter-tag');
});

test('Alle Filme der nächsten Tage', { timeout: 60000 }, async () => {
  await page.click('.view-toggle .chip:has-text("Alle")');
  await page.waitForSelector('.all-head');
  assert.equal(await page.locator('.daybar').count(), 0);
  const titles = await page.locator('.film-card .film-title').allTextContents();
  assert.ok(titles.includes('Nebelhorn') && titles.includes('Rex Quiz'));
  assert.deepEqual(titles, [...titles].sort((a, b) => a.localeCompare(b, 'de-CH')));
  assert.match(await page.locator('.film-card', { hasText: 'Nebelhorn' }).locator('.all-when').textContent(), /Vorstellungen/);
  await page.click('.sort-toggle .chip:has-text("Nächste zuerst")');
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => localStorage.getItem('reel-sort')), 'naechste');
  // Zeitraum: Standard 1 Woche, umschaltbar, im Konto gespeichert
  assert.match(await page.textContent('.all-head .day-title'), /nächste Woche/);
  assert.match(await page.textContent('.range-toggle .chip.on'), /1 Woche/);
  await page.click('.range-toggle .chip:has-text("1 Monat")');
  await page.waitForFunction(() => document.querySelector('.all-head .day-title')?.textContent.includes('nächster Monat'));
  assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('reel-filters'))).days, 30);
  await page.click('.range-toggle .chip:has-text("1 Woche")');
  await page.waitForFunction(() => document.querySelector('.all-head .day-title')?.textContent.includes('nächste Woche'));
  await page.click('.view-toggle .chip:has-text("Filme")');
});

test('Ansicht nach Uhrzeit', { timeout: 60000 }, async () => {
  await page.click('.day:has-text("Morgen")');
  await page.click('.view-toggle .chip:has-text("Zeit")');
  await page.waitForSelector('.timeline');
  const times = await page.locator('.row-show .time strong').allTextContents();
  assert.deepEqual(times, [...times].sort());
  assert.equal(times.length, 6);
  await page.click('.view-toggle .chip:has-text("Filme")');
  await page.waitForSelector('.films');
});

test('Film öffnen, merken, Merkliste, Vorschau', { timeout: 60000 }, async () => {
  await page.click('.film-card .film-title:has-text("Nebelhorn")');
  await page.waitForSelector('.film-detail h1:has-text("Nebelhorn")');
  assert.match(await page.locator('.facts').textContent(), /Foghorn/);
  await page.click('.watch-btn');
  await page.waitForSelector('.watch-btn.on');
  await page.waitForSelector('.tab .badge:has-text("1")');
  await page.click('.back');
  await page.waitForSelector('.films');
  await page.click('.tab:has-text("Merkliste")');
  await page.waitForSelector('.film-card .film-title:has-text("Nebelhorn")');
  assert.ok(await page.locator('.film-card .time').count() >= 1);
  await page.click('.tab:has-text("Vorschau")');
  await page.waitForSelector('.preview-card:has-text("Sternenstaub")');
  assert.match(await page.locator('.preview-card', { hasText: 'Sternenstaub' }).textContent(), /ab /);
  // Von der Merkliste nehmen (Stern im Programm)
  await page.click('.tab:has-text("Merkliste")');
  await page.click('.film-card .star.on');
  await page.waitForSelector('text=Noch nichts gemerkt.');
});

test('Ausblenden: Menü, Rückgängig, Filmseite, wieder anzeigen', { timeout: 60000 }, async () => {
  await page.click('.tab:has-text("Programm")');
  await page.click('.view-toggle .chip:has-text("Alle")');
  await page.waitForSelector('.film-card:has-text("Nebelhorn")');
  // Gesehen → weg, Rückgängig → wieder da
  await page.locator('.film-card', { hasText: 'Nebelhorn' }).locator('.more-btn').click();
  await page.click('dialog .menu-item:has-text("Gesehen")');
  await page.waitForFunction(() => ![...document.querySelectorAll('.film-card .film-title')].some((e) => e.textContent === 'Nebelhorn'));
  await page.click('.toast button:has-text("Rückgängig")');
  await page.waitForSelector('.film-card:has-text("Nebelhorn")');
  // Interessiert nicht → unter Merkliste → Ausgeblendet wieder anzeigen
  await page.locator('.film-card', { hasText: 'Nebelhorn' }).locator('.more-btn').click();
  await page.click('dialog .menu-item:has-text("Interessiert mich nicht")');
  await page.waitForFunction(() => ![...document.querySelectorAll('.film-card .film-title')].some((e) => e.textContent === 'Nebelhorn'));
  await page.click('.tab:has-text("Merkliste")');
  await page.click('.hidden-block summary');
  await page.waitForSelector('.hidden-row:has-text("Nebelhorn")');
  assert.match(await page.locator('.hidden-group').textContent(), /Interessiert mich nicht/);
  // Filmseite zeigt den Hinweis
  await page.click('.hidden-row .film-link');
  await page.waitForSelector('.hidden-note:has-text("Interessiert mich nicht")');
  await page.click('.hidden-note button:has-text("Wieder anzeigen")');
  await page.waitForSelector('.detail-actions button:has-text("Gesehen")');
  await page.click('.tab:has-text("Programm")');
  await page.waitForSelector('.film-card:has-text("Nebelhorn")');
  await page.click('.view-toggle .chip:has-text("Filme")');
});

test('Freund einladen: eigenes Konto ohne Admin-Bereiche, abmelden, anmelden', { timeout: 60000 }, async () => {
  await page.click('.tab:has-text("Einstellungen")');
  await page.waitForSelector('#set-konten .user');
  await page.fill('#set-konten input', 'Anna');
  await page.click('button:has-text("Einladungslink erstellen")');
  const link = await page.inputValue('dialog input[readonly]');
  assert.match(link, /\/#einladung\/[\w-]+$/);
  await page.click('dialog button:has-text("Schliessen")').catch(() => page.keyboard.press('Escape'));
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'de-CH', timezoneId: 'Europe/Zurich' });
  const p2 = await ctx.newPage();
  await p2.route(/example\.org/, (r) => r.abort());
  p2.on('pageerror', (e) => errors.push(String(e)));
  await p2.goto(link);
  await p2.waitForSelector('h1:has-text("Willkommen bei Reel")');
  await p2.fill('input[name=name]', 'Anna');
  await p2.fill('input[name=password]', 'passwort-1');
  await p2.fill('input[name=password2]', 'passwort-2');
  await p2.click('button:has-text("Konto anlegen")');
  await p2.waitForSelector('.form-error:has-text("nicht gleich")');
  await p2.fill('input[name=password2]', 'passwort-1');
  await p2.click('button:has-text("Konto anlegen")');
  await p2.waitForSelector('.tab:has-text("Programm")');
  await p2.click('.tab:has-text("Merkliste")');
  await p2.waitForSelector('text=Noch nichts gemerkt.');
  await p2.click('.tab:has-text("Einstellungen")');
  await p2.waitForSelector('#set-konto:has-text("Anna")');
  assert.equal(await p2.locator('#set-quellen, #set-konten').count(), 0, 'keine Admin-Bereiche');
  assert.equal(await p2.locator('button:has-text("Nach Updates suchen")').count(), 0);
  await p2.click('button:has-text("Abmelden")');
  await p2.click('dialog button:has-text("Abmelden")');
  await p2.waitForSelector('h1:has-text("Anmelden")');
  await p2.fill('input[name=name]', 'anna');
  await p2.fill('input[name=password]', 'passwort-1');
  await p2.click('button:has-text("Anmelden")');
  await p2.waitForSelector('.tab:has-text("Programm")');
  await ctx.close();
  // Konto erscheint beim Admin
  await page.reload();
  await page.waitForSelector('#set-konten .user:has-text("Anna")');
  assert.doesNotMatch(await page.locator('#set-konten').textContent(), /null|undefined/);
});

test('Keine Fehler in der Seite', () => {
  assert.deepEqual(errors, []);
});
