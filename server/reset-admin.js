// Notfall: Admin-Passwort vergessen. Auf der NAS ausführen:
//   sudo docker exec reel node server/reset-admin.js
// Gibt einen Link aus (7 Tage gültig), über den der erste Admin ein neues Passwort setzt.
// Funktioniert nur direkt auf dem Server (localhost), nicht über das Internet.
const port = Number(process.env.PORT || 8086);
try {
  const res = await fetch(`http://127.0.0.1:${port}/api/local/reset-admin`, { method: 'POST', headers: { 'X-Reel': '1' } });
  const r = await res.json();
  if (!res.ok) throw new Error(r.error || 'Fehler ' + res.status);
  console.log(`Link für «${r.name}» (7 Tage gültig) – vorne die Adresse von Reel ergänzen:`);
  console.log(`  https://reel.<deine-domain>${r.path}`);
  console.log(`  http://<IP-der-NAS>:${port}${r.path}`);
} catch (e) {
  console.error('Zurücksetzen nicht möglich: ' + e.message);
  process.exit(1);
}
