// E2E-Treiber (Headless). Wird über tests/e2e/gen-drive.mjs in eine Kopie von index.html
// injiziert und läuft NACH app.js. Klickt echte UI-Flows durch und schreibt:
//   RESULT::name=ok|name=FAIL:…::END   (kompakt, für Pass/Fail)
//   TRACE64::<base64-JSON>::END         (detailliertes Protokoll mit Notizen je Schritt)
// Der Runner (run-e2e.ps1) bzw. der Aufrufer dekodiert TRACE64 → tests/e2e/last-run.log
//
// ERWEITERN: für jedes neue Feature unten einen `await step('name', async () => { … })`
// ergänzen; mit note('…') beobachtete Werte protokollieren; assert(cond,msg) für Prüfungen.

const R = [];
const trace = [];
const log = (k, v) => R.push(`${k}=${v}`);
const errors = [];
const _e = console.error; console.error = (...a) => { errors.push(a.map(String).join(' ')); _e(...a); };
window.addEventListener('error', e => errors.push('onerror: ' + e.message));
window.addEventListener('unhandledrejection', e => errors.push('unhandled: ' + ((e.reason && e.reason.message) || e.reason)));

const $ = id => document.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, t = 6000) { const s = Date.now(); while (Date.now() - s < t) { try { if (fn()) return true; } catch {} await sleep(40); } return false; }
function assert(c, m) { if (!c) throw new Error(m || 'assert fehlgeschlagen'); }
function note(m) { trace.push('     · ' + m); }
let stepNo = 0;
async function step(name, fn) {
  stepNo++;
  const t0 = performance.now();
  trace.push(`\n▶ [${stepNo}] ${name}`);
  try { await fn(); const ms = Math.round(performance.now() - t0); log(name, 'ok'); trace.push(`     ✓ OK (${ms} ms)`); }
  catch (e) { const ms = Math.round(performance.now() - t0); log(name, 'FAIL:' + ((e && e.message) || e)); trace.push(`     ✗ FAIL: ${(e && e.message) || e} (${ms} ms)`); }
}

const cards = () => [...document.querySelectorAll('#cards .card')];
const tcard = txt => cards().find(c => c.textContent.includes(txt));
const kcard = txt => [...document.querySelectorAll('#kcards .card')].find(c => c.textContent.includes(txt));
const nav = v => document.querySelector(`.nav button[data-view="${v}"]`).click();
const setUser = name => { const s = $('currentUser'); const o = [...s.options].find(x => x.text === name); s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); note(`angemeldet als: ${name}`); };
const setSel = (el, pred) => { const o = [...el.options].find(pred); el.value = o ? o.value : ''; el.dispatchEvent(new Event('change', { bubbles: true })); };
const KUNDE = 'E2E Testkunde GmbH';
const TICKET = 'E2E Routing-Ticket';

(async () => {
  await waitFor(() => $('newTicketBtn') && cards().length > 0);
  trace.push(`Start: ${cards().length} Tickets, ${document.querySelectorAll('#kcards .card').length || '?'} Kunden (Demo geladen)`);

  // 1) Kunde anlegen (Modal) inkl. Zuweisung (Verantwortlich)
  await step('kunde_anlegen', async () => {
    nav('kunden'); await waitFor(() => $('view-kunden').style.display !== 'none');
    const before = document.querySelectorAll('#kcards .card').length; note(`Kunden vorher: ${before}`);
    $('kAddBtn').click(); await waitFor(() => $('kov').classList.contains('show')); note('Kunden-Modal geöffnet');
    $('kf_kunde').value = KUNDE; $('kf_verantwortlich').value = 'A. Berger'; $('kf_land').value = 'DE';
    note(`eingegeben: Name="${KUNDE}", Verantwortlich="A. Berger", Land="DE"`);
    $('kf_save').click(); await waitFor(() => !$('kov').classList.contains('show'));
    await waitFor(() => !!kcard(KUNDE));
    note(`Kunden nachher: ${document.querySelectorAll('#kcards .card').length}, neuer Kunde sichtbar: ${!!kcard(KUNDE)}`);
    assert(kcard(KUNDE), 'Kunde erscheint nicht in der Übersicht');
  });

  // 2) Kunde öffnen, Gespräch + To-do hinzufügen
  await step('kunde_gespraech_todo', async () => {
    kcard(KUNDE).click(); await waitFor(() => $('view-kunde').style.display !== 'none' && $('gtext')); note('Kunden-Detailseite offen');
    $('gtext').value = 'E2E Erstkontakt'; $('gsave').click();
    await waitFor(() => $('view-kunde').textContent.includes('E2E Erstkontakt'));
    note('Gespräch „E2E Erstkontakt" hinzugefügt → in Verlauf/Timeline sichtbar');
    assert($('tdnew'), 'To-do-Eingabe fehlt');
    $('tdnew').value = 'E2E Aufgabe'; $('tdadd').click();
    await waitFor(() => $('view-kunde').textContent.includes('E2E Aufgabe'));
    note('To-do „E2E Aufgabe" hinzugefügt');
    note(`Verlauf-Einträge: ${$('view-kunde').querySelectorAll('.tlrow').length}`);
  });

  // 3) Schnell-Ticket beim Kunden (vorausgefüllt) + Routing an Technik + Kategorie (als Mitglied)
  await step('schnellticket_routing', async () => {
    setUser('A. Berger'); await sleep(120);
    kcard(KUNDE).click(); await waitFor(() => $('view-kunde').querySelector('.ktnew'));
    $('view-kunde').querySelector('.ktnew').click(); await waitFor(() => $('ov').classList.contains('show'));
    note(`Schnell-Ticket-Dialog: Kunde vorausgewählt="${$('f_kunde').options[$('f_kunde').selectedIndex]?.text}"`);
    assert($('f_kunde').value !== '', 'Kunde nicht vorausgewählt');
    $('f_titel').value = TICKET;
    setSel($('f_team'), o => o.text === 'Technik'); await sleep(80);
    note(`Gruppe=Technik gewählt; Kategorie editierbar (Mitglied): ${!$('f_kategorie').disabled}`);
    assert(!$('f_kategorie').disabled, 'Kategorie für Mitglied gesperrt');
    setSel($('f_kategorie'), o => o.text === 'Datenbank'); note('Kategorie=Datenbank gesetzt');
    $('mSave').click(); await waitFor(() => !$('ov').classList.contains('show'));
    nav('tickets'); await sleep(150);
    assert(tcard(TICKET), 'Routing-Ticket nicht in Liste'); note('Ticket in Liste sichtbar');
  });

  // 4) Rollenabhängige Maske: Melder (CS-only) sieht reduziert
  await step('maske_melder_reduziert', async () => {
    setUser('C. Sommer'); await sleep(150);
    tcard(TICKET).click(); await waitFor(() => $('ov').classList.contains('show')); await sleep(80);
    note(`als C. Sommer (nicht Technik): Kategorie gesperrt=${$('f_kategorie').disabled}, Status ausgeblendet=${$('fld_status').style.display === 'none'}, Zuständig ausgeblendet=${$('fld_zustaendig').style.display === 'none'}`);
    assert($('f_kategorie').disabled, 'Kategorie sollte für Nicht-Mitglied gesperrt sein');
    assert($('fld_status').style.display === 'none', 'Status sollte für Nicht-Mitglied ausgeblendet sein');
    $('mClose').click(); await sleep(60);
  });

  // 5) Team-Mitglied sieht volle Maske
  await step('maske_team_voll', async () => {
    setUser('T. Klein'); await sleep(150);
    tcard(TICKET).click(); await waitFor(() => $('ov').classList.contains('show')); await sleep(80);
    note(`als T. Klein (Technik): Kategorie editierbar=${!$('f_kategorie').disabled}, Status sichtbar=${$('fld_status').style.display !== 'none'}`);
    assert(!$('f_kategorie').disabled, 'Kategorie sollte für Mitglied editierbar sein');
    assert($('fld_status').style.display !== 'none', 'Status sollte für Mitglied sichtbar sein');
    $('mClose').click(); await sleep(60);
  });

  // 6) Board: Spalten=Bereich, Karte per Drag in anderen Bereich → Kategorie gesetzt
  await step('board_bereich_move', async () => {
    nav('board'); await waitFor(() => $('view-board').style.display !== 'none');
    setSel($('boardTeam'), o => o.text === 'Technik'); setSel($('boardGroup'), o => o.value === 'bereich'); await sleep(150);
    const col = b => [...document.querySelectorAll('#board .bcol-body')].find(x => (x.dataset.bereich || '') === b);
    const inCol = (b, txt) => { const c = col(b); return !!(c && [...c.querySelectorAll('.bcard')].some(k => k.textContent.includes(txt))); };
    const offen = col(''); const item = [...offen.querySelectorAll('.bcard')][0];
    note(`Bereich-Board Technik; Karten in (offen): ${offen.querySelectorAll('.bcard').length}; draggable: ${!!(window.Sortable && Sortable.get(offen))}`);
    assert(item, 'Kein Ticket in Spalte (offen)');
    assert(window.Sortable && Sortable.get(offen), 'Bereich-Board nicht draggable (Mitglied?)');
    const tag = item.textContent.trim().split(' ')[0];
    Sortable.get(offen).options.onEnd({ item, to: col('Datenbank'), from: offen });
    await waitFor(() => inCol('Datenbank', tag));
    note(`Karte ${tag} nach „Datenbank" verschoben → Kategorie gesetzt: ${inCol('Datenbank', tag)}`);
  });

  // 7) Filter (Typ) + gespeicherte Ansicht
  await step('filter_und_ansicht', async () => {
    nav('tickets'); await sleep(120);
    window.prompt = () => 'E2E Ansicht';
    const all = cards().length;
    setSel($('fTyp'), o => o.value === 'bug'); await sleep(80);
    note(`Filter Typ=Bug: ${cards().length} von ${all} Tickets`);
    $('viewSave').click(); await sleep(120);
    assert([...$('viewSelect').options].some(o => o.text === 'E2E Ansicht'), 'Ansicht nicht gespeichert');
    note('Ansicht „E2E Ansicht" gespeichert');
    setSel($('fTyp'), o => o.value === ''); await sleep(60);
    setSel($('viewSelect'), o => o.text === 'E2E Ansicht'); await sleep(120);
    note(`Ansicht angewendet → fTyp=${$('fTyp').value}`);
    assert($('fTyp').value === 'bug', 'Ansicht nicht angewendet');
    setSel($('viewSelect'), o => o.text === 'E2E Ansicht'); $('viewDelete').click(); await sleep(80);
    setSel($('fTyp'), o => o.value === '');
  });

  // 8) Bulk-Edit: 2 Tickets auswählen, Priorität setzen
  await step('bulk_edit', async () => {
    $('bulkToggle').click(); await sleep(80);
    const cs = cards().slice(0, 2); cs.forEach(c => c.click()); await sleep(60);
    note(`Auswahl: ${$('bulkCount').textContent}`);
    assert($('bulkCount').textContent.startsWith('2'), 'Auswahl zählt nicht');
    setSel($('bulkPrio'), o => o.value === 'hoch'); $('bulkApply').click(); await sleep(300);
    note('Sammelaktion Priorität=hoch angewendet');
    $('bulkCancel').click(); await sleep(60);
  });

  // 9) Command-Palette (Strg+K) → Ansicht wechseln
  await step('command_palette', async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
    await waitFor(() => $('cmdk').classList.contains('show')); note('Command-Palette via Strg+K geöffnet');
    $('cmdkInput').value = 'Kalender'; $('cmdkInput').dispatchEvent(new Event('input', { bubbles: true })); await sleep(60);
    $('cmdkInput').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await sleep(120);
    note(`„Kalender" ausgeführt → Kalender sichtbar: ${$('view-kalender').style.display !== 'none'}`);
    assert($('view-kalender').style.display !== 'none', 'Command-Palette wechselte nicht zum Kalender');
  });

  // 10) Kalender rendert
  await step('kalender', async () => {
    note(`Kalender: ${document.querySelectorAll('#kalGrid .kalwd').length} Wochentage, ${document.querySelectorAll('#kalGrid .kalcell').length} Zellen, Titel="${$('kalTitle').textContent}"`);
    assert(document.querySelectorAll('#kalGrid .kalwd').length === 7, 'Kalender-Wochentage fehlen');
    assert(document.querySelectorAll('#kalGrid .kalcell').length > 27, 'Kalender-Zellen fehlen');
  });

  // 11) Wiederkehrendes Ticket → Folgeticket beim Abschließen
  await step('wiederkehr_spawn', async () => {
    nav('tickets'); await sleep(120);
    $('newTicketBtn').click(); await waitFor(() => $('ov').classList.contains('show'));
    $('f_titel').value = 'E2E Recur'; setSel($('f_wiederkehr'), o => o.value === 'monatlich');
    $('mSave').click(); await waitFor(() => !$('ov').classList.contains('show'));
    const before = cards().filter(c => c.textContent.includes('E2E Recur')).length; note(`„E2E Recur" angelegt (monatlich); Anzahl: ${before}`);
    tcard('E2E Recur').click(); await waitFor(() => $('ov').classList.contains('show')); await sleep(60);
    setSel($('f_status'), o => o.value === 'erledigt'); await sleep(300);
    if ($('ov').classList.contains('show')) $('mClose').click();
    await waitFor(() => cards().filter(c => c.textContent.includes('E2E Recur')).length === before + 1);
    note(`nach Abschluss: ${cards().filter(c => c.textContent.includes('E2E Recur')).length} → Folgeticket angelegt`);
  });

  // 12) Löschen: Test-Tickets + Test-Kunde aufräumen
  await step('cleanup', async () => {
    window.confirm = () => true;
    let geloescht = 0;
    for (const txt of [TICKET, 'E2E Recur']) {
      let c; while ((c = tcard(txt))) { c.click(); await waitFor(() => $('ov').classList.contains('show')); $('mDelete').click(); await waitFor(() => !$('ov').classList.contains('show')); await sleep(60); geloescht++; }
    }
    note(`${geloescht} Test-Tickets gelöscht`);
    // Kunde löschen: zweistufige Sicherung = confirm + Eingabe des EXAKTEN Namens (prompt)
    nav('kunden'); await waitFor(() => $('view-kunden').style.display !== 'none');
    kcard(KUNDE).click(); await waitFor(() => $('kedit')); $('kedit').click(); await waitFor(() => $('kov').classList.contains('show'));
    window.prompt = () => KUNDE;                   // Sicherheitsabfrage: exakter Kundenname
    $('kf_delete').click();
    await waitFor(() => !kcard(KUNDE));
    note(`Test-Kunde entfernt: ${!kcard(KUNDE)}`);
    assert(!kcard(KUNDE), 'Test-Kunde wurde nicht gelöscht');
  });

  const okN = R.filter(x => x.endsWith('=ok')).length;
  const failN = R.filter(x => x.includes('=FAIL')).length;
  log('errors', errors.length ? JSON.stringify(errors.slice(0, 5)) : 'none');
  log('SUMMARY', `${okN} ok, ${failN} fail`);
  trace.push(`\n════════\nERGEBNIS: ${okN} ok, ${failN} fail · Konsolenfehler: ${errors.length ? errors.length : 'keine'}`);
  if (errors.length) errors.slice(0, 5).forEach(e => trace.push('  ! ' + e));

  const out = document.createElement('div');
  out.id = '__e2e';
  out.textContent = 'RESULT::' + R.join('|') + '::END';
  document.body.appendChild(out);
  const tr = document.createElement('div');
  tr.id = '__e2e_trace';
  tr.textContent = 'TRACE64::' + btoa(unescape(encodeURIComponent(JSON.stringify(trace)))) + '::END';
  document.body.appendChild(tr);
})();
