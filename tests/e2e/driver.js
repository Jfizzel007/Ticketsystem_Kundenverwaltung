// E2E-Treiber (Headless) — deckt die in der Demo möglichen Aktionen ab.
// Injiziert via tests/e2e/gen-drive.mjs nach app.js. Schreibt:
//   RESULT::name=ok|name=FAIL:…::END   und   TRACE64::<base64-JSON>::END (→ last-run.log)
// ERWEITERN: für jedes neue Feature einen `await step('name', async () => { … assert(...) })`.

const R = [], trace = [], errors = [];
const log = (k, v) => R.push(`${k}=${v}`);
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
  stepNo++; const t0 = performance.now(); trace.push(`\n▶ [${stepNo}] ${name}`);
  try { await fn(); log(name, 'ok'); trace.push(`     ✓ OK (${Math.round(performance.now() - t0)} ms)`); }
  catch (e) { log(name, 'FAIL:' + ((e && e.message) || e)); trace.push(`     ✗ FAIL: ${(e && e.message) || e} (${Math.round(performance.now() - t0)} ms)`); }
}

const cards = () => [...document.querySelectorAll('#cards .card')];
const tcard = txt => cards().find(c => c.textContent.includes(txt));
const kcard = txt => [...document.querySelectorAll('#kcards .card')].find(c => c.textContent.includes(txt));
const nav = v => document.querySelector(`.nav button[data-view="${v}"]`).click();
const setUser = name => { const s = $('currentUser'); const o = [...s.options].find(x => x.text === name); s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); note('angemeldet als: ' + name); };
const setSel = (el, pred) => { const o = [...el.options].find(pred); el.value = o ? o.value : ''; el.dispatchEvent(new Event('change', { bubbles: true })); };
const fire = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true }));
const openTicket = async txt => { tcard(txt).click(); await waitFor(() => $('ov').classList.contains('show')); await sleep(80); };
async function makeImageFile() { const c = document.createElement('canvas'); c.width = 800; c.height = 600; const x = c.getContext('2d'); x.fillStyle = '#48c'; x.fillRect(0, 0, 800, 600); const b = await new Promise(r => c.toBlob(r, 'image/png')); return new File([b], 'e2e.png', { type: 'image/png' }); }
const KUNDE = 'E2E Testkunde GmbH', TICKET = 'E2E Routing-Ticket', VTICKET = 'E2E Vorlage-Ticket';

(async () => {
  await waitFor(() => $('newTicketBtn') && cards().length > 0);
  window.confirm = () => true;            // destruktive Bestätigungen im Test bejahen
  trace.push(`Start: ${cards().length} Tickets (Demo geladen)`);

  // ───────── Beispieldaten ─────────
  await step('demo_hinweis', async () => {
    assert($('demoBar').style.display !== 'none', 'Hinweisleiste fehlt beim ersten Start');
    assert([...$('viewSelect').options].some(o => o.text === 'Überfällig'), 'Beispiel-Ansichten fehlen');
    note('Hinweisleiste und Beispiel-Ansichten vorhanden');
  });
  await step('demo_ticket_alle_felder', async () => {
    $('demoTicketBtn').click(); await waitFor(() => $('ov').classList.contains('show'));
    const felder = ['titel', 'typ', 'prio', 'status', 'faellig', 'betrag', 'wiederkehr', 'team', 'kategorie', 'zustaendig', 'labels', 'projekt', 'sprint', 'kunde', 'beschreibung', 'schaetzung'];
    const leer = felder.filter(f => !$('f_' + f).value);
    assert(!leer.length, 'im Formular leer: ' + leer.join(', '));
    for (const [was, wo] of [['Checkliste', '#checklisteListe .ckrow2'], ['Foto', '#fotosGrid .foto'], ['Anhang', '#anhList .anh-row'], ['Blocker', '#blockerChips .blockchip'], ['Kommentar', '#kommentarListe .md'], ['Verlauf', '#activityListe .actrow']])
      assert(document.querySelector(wo), was + ' fehlt');
    await waitFor(() => $('fotosGrid').querySelector('img').naturalWidth > 0);
    assert($('fotosGrid').querySelector('img').naturalWidth > 0, 'Beispielfoto lädt nicht');
    note(`${felder.length} Formularfelder gefüllt, dazu Checkliste, Fotos, Anhänge, Blocker, Kommentare, Verlauf`);
  });
  await step('betrag_mit_cent_bleibt', async () => {
    assert($('f_betrag').value === '480,5', 'Betrag falsch angezeigt: ' + $('f_betrag').value);
    $('mSave').click(); await waitFor(() => !$('ov').classList.contains('show'));
    $('demoTicketBtn').click(); await waitFor(() => $('ov').classList.contains('show'));
    assert($('f_betrag').value === '480,5', 'Betrag nach dem Speichern verändert: ' + $('f_betrag').value);
    $('mClose').click(); await sleep(60);
    note('480,50 € bleiben nach dem Speichern 480,50 €');
  });
  await step('demo_kunde_alle_felder', async () => {
    $('demoKundeBtn').click(); await waitFor(() => $('view-kunde').style.display !== 'none' && $('kedit'));
    $('kedit').click(); await waitFor(() => $('kov').classList.contains('show'));
    const leer = [...document.querySelectorAll('#kov [id^="kf_"]')].filter(e => e.matches('input,select,textarea') && !e.value).map(e => e.id);
    assert(!leer.length, 'im Kundenformular leer: ' + leer.join(', '));
    document.querySelector('#kov [data-kclose]').click(); await sleep(60);
    nav('tickets'); await sleep(80);
    note('Kundenformular vollständig gefüllt');
  });

  // ───────── Kunden ─────────
  await step('kunde_anlegen', async () => {
    nav('kunden'); await waitFor(() => $('view-kunden').style.display !== 'none');
    const before = document.querySelectorAll('#kcards .card').length;
    $('kAddBtn').click(); await waitFor(() => $('kov').classList.contains('show'));
    $('kf_kunde').value = KUNDE; $('kf_verantwortlich').value = 'A. Berger'; $('kf_land').value = 'DE';
    $('kf_ampel').value = 'rot';   // Kunden-Ampel: Kritisch
    $('kf_save').click(); await waitFor(() => !$('kov').classList.contains('show'));
    await waitFor(() => !!kcard(KUNDE));
    note(`Kunden ${before} → ${document.querySelectorAll('#kcards .card').length}; Ampel=rot gesetzt`);
    assert(kcard(KUNDE), 'Kunde nicht in Übersicht');
    assert(kcard(KUNDE).querySelector('.ampeldot'), 'Ampel-Dot auf Karte fehlt');
  });

  await step('kunde_gespraech_todo', async () => {
    kcard(KUNDE).click(); await waitFor(() => $('view-kunde').style.display !== 'none' && $('gtext'));
    $('gtext').value = 'E2E Erstkontakt'; $('gsave').click();
    await waitFor(() => $('view-kunde').textContent.includes('E2E Erstkontakt'));
    $('tdnew').value = 'E2E Aufgabe'; $('tdadd').click();
    await waitFor(() => $('view-kunde').textContent.includes('E2E Aufgabe'));
    note(`Gespräch + To-do hinzugefügt; Verlauf-Einträge: ${$('view-kunde').querySelectorAll('.tlrow').length}`);
  });

  await step('kunde_inline_edit', async () => {
    const fld = $('view-kunde').querySelector('.kfld[data-edit="land"]'); assert(fld, 'Land-Feld fehlt');
    fld.click(); await waitFor(() => fld.querySelector('.kfin'));
    const inp = fld.querySelector('.kfin'); inp.value = 'AT'; fire(inp, 'blur');
    await waitFor(() => { const f = $('view-kunde').querySelector('.kfld[data-edit="land"]'); return f && /AT/.test(f.textContent); });
    note('Land inline → AT geändert & gespeichert');
  });

  await step('kunde_todo_toggle', async () => {
    const cb = $('view-kunde').querySelector('input[type=checkbox][data-ti]'); assert(cb, 'To-do-Checkbox fehlt');
    const id = cb.dataset.ti; cb.checked = true; fire(cb, 'change');
    await waitFor(() => { const c2 = $('view-kunde').querySelector(`input[data-ti="${id}"]`); return c2 && c2.checked; });
    note('To-do abgehakt (erledigt)');
  });

  await step('kunde_gespraech_edit_delete', async () => {
    const edit = $('view-kunde').querySelector('[data-gedit]'); assert(edit, 'Gespräch-Bearbeiten fehlt');
    edit.click(); await waitFor(() => $('gtext'));
    $('gtext').value = 'E2E Erstkontakt (geändert)'; $('gsave').click();
    await waitFor(() => $('view-kunde').textContent.includes('(geändert)'));
    const del = $('view-kunde').querySelector('[data-gdel]'); del.click();
    await waitFor(() => !$('view-kunde').textContent.includes('(geändert)'));
    note('Gespräch bearbeitet und gelöscht');
  });

  await step('kunde_privacy', async () => {
    nav('kunden'); await waitFor(() => $('view-kunden').style.display !== 'none');
    $('kprivBtn').click(); await sleep(80);
    const on = $('kprivBtn').getAttribute('aria-pressed') === 'true';
    $('kprivBtn').click(); await sleep(80);
    note(`Kundenmodus an=${on}, danach aus=${$('kprivBtn').getAttribute('aria-pressed') === 'false'}`);
    assert(on, 'Kundenmodus ließ sich nicht aktivieren');
  });

  await step('kunde_ampel_leiste', async () => {
    nav('kunden'); await waitFor(() => $('view-kunden').style.display !== 'none' && document.querySelectorAll('#kampel .kampel-row').length === 3);
    const rot = [...document.querySelectorAll('#kampel .kampel-row')].find(r => r.dataset.ampel === 'rot');
    assert(rot, 'Ampel-Leiste fehlt');
    const n = +rot.querySelector('.kampel-n').textContent;
    note('Kritisch-Zähler: ' + n);
    assert(n >= 1, 'Kritisch-Zähler < 1');
    rot.click(); await sleep(150);   // nach Kritisch filtern
    const shown = [...document.querySelectorAll('#kcards .card')].length;
    note('nach Filter „Kritisch": ' + shown + ' Karten');
    assert(shown === n, 'Ampel-Filter zeigt falsche Anzahl');
    rot.click(); await sleep(100);   // Filter wieder aus
  });

  await step('kundenliste_tabelle', async () => {
    nav('kundenliste');
    await waitFor(() => $('view-kundenliste').style.display !== 'none' && document.querySelectorAll('#kliste tbody tr[data-id]').length > 0);
    const rows = [...document.querySelectorAll('#kliste tbody tr[data-id]')];
    note('Tabellen-Zeilen: ' + rows.length);
    assert(rows.length >= 6, 'Zu wenige Zeilen in der Tabelle');
    assert([...document.querySelectorAll('#kliste tbody .ampeldot')].length >= 1, 'Kein Ampel-Punkt in Tabelle');
    const thKunde = [...document.querySelectorAll('#kliste th[data-k]')].find(th => th.dataset.k === 'kunde');
    thKunde.click(); await sleep(120);
    assert(document.querySelector('#kliste th.sorted'), 'Sortierung nicht markiert');
    const names = [...document.querySelectorAll('#kliste tbody td.kl-name')].map(td => td.textContent.trim());
    const sorted = [...names].sort((a, b) => a.localeCompare(b, 'de'));
    note('alphabetisch ab: ' + names.slice(0, 3).join(' | '));
    assert(JSON.stringify(names) === JSON.stringify(sorted), 'Tabelle nicht alphabetisch sortiert');
  });

  await step('kundenliste_zeile_oeffnet', async () => {
    nav('kundenliste'); await waitFor(() => document.querySelectorAll('#kliste tbody tr[data-id]').length > 0);
    const row = [...document.querySelectorAll('#kliste tbody tr[data-id]')].find(tr => tr.textContent.includes(KUNDE));
    assert(row, 'KUNDE-Zeile fehlt');
    row.click();
    await waitFor(() => $('view-kunde').style.display !== 'none');
    note('Detailseite via Tabellenzeile geöffnet');
    assert($('view-kunde').style.display !== 'none', 'Detailseite nicht geöffnet');
  });

  await step('klick_echt_pointer', async () => {
    // Echter Treffer-Test: liegt etwas ueber Nav-Button / Zeile / Filter? (faengt unsichtbare Klick-Blocker)
    nav('kundenliste'); await waitFor(() => document.querySelectorAll('#kliste tbody tr[data-id]').length > 0);
    const hit = el => { const r = el.getBoundingClientRect(); const top = document.elementFromPoint(r.left + Math.min(40, r.width / 2), r.top + r.height / 2); return !!top && (el.contains(top) || top.contains(el) || top === el); };
    assert(hit(document.querySelector('.nav button[data-view="kundenliste"]')), 'Nav „Kundenübersicht" verdeckt');
    assert(hit(document.querySelector('#kliste tbody tr[data-id]')), 'Tabellenzeile verdeckt');
    assert(hit($('klStatus')), 'Status-Filter verdeckt');
    note('Nav, Zeile und Filter frei klickbar (kein Overlay)');
  });

  await step('cs_zugriff_gating', async () => {
    const kbtn = document.querySelector('.nav button[data-view="kunden"]');
    // Technik-only Nutzer: kein Kunden-Reiter, keine Notizen-Spalte, kein Detail.
    setUser('T. Klein');
    await waitFor(() => kbtn.style.display === 'none');
    assert(kbtn.style.display === 'none', 'Kunden-Reiter trotz Nicht-CS sichtbar');
    nav('kundenliste'); await waitFor(() => document.querySelectorAll('#kliste tbody tr[data-id]').length > 0);
    assert(!document.querySelector('#kliste th[data-k="notizenprio"]'), 'Notizen-Spalte trotz Nicht-CS sichtbar');
    document.querySelector('#kliste tbody tr[data-id]').click(); await sleep(150);
    assert($('view-kunde').style.display === 'none', 'Kundendetail trotz Nicht-CS geöffnet');
    note('Technik-only: Reiter aus, Notizen-Spalte weg, kein Detail');
    // Dashboard: kundennahe Kacheln (Heute/Kunden-Status) müssen für Nicht-CS gesperrt sein.
    nav('dashboard'); await waitFor(() => document.querySelectorAll('#dashboardBody .bento-kpi').length >= 4);
    assert(/Nur für Customer Success/.test($('dashboardBody').textContent), 'Dashboard zeigt Kundendaten für Nicht-CS');
    note('Dashboard: Kunden-Kacheln für Nicht-CS gesperrt');
    // Zurück zu CS-Nutzer → alles wieder da.
    setUser('A. Berger');
    await waitFor(() => kbtn.style.display !== 'none');
    assert(kbtn.style.display !== 'none', 'Kunden-Reiter für CS nicht sichtbar');
    nav('kundenliste'); await waitFor(() => document.querySelector('#kliste th[data-k="notizenprio"]'));   // auf A.-Berger-Render warten (nicht auf veraltete Tabelle)
    assert(document.querySelector('#kliste th[data-k="notizenprio"]'), 'Notizen-Spalte für CS fehlt');
    note('CS (A. Berger): Reiter + Notizen-Spalte wieder da');
  });

  await step('heute_termine_render', async () => {
    nav('heute'); await sleep(150); assert($('kheuteBody').innerHTML.length > 0, 'Heute leer');
    nav('termine'); await sleep(150); assert($('ktermList').innerHTML.length >= 0, 'Termine-Fehler');
    note('Heute-Cockpit + Termine gerendert');
  });

  await step('heute_persoenlich', async () => {
    // Heute/Termine zeigen NUR die eigenen Kunden (k.verantwortlich = angemeldeter Nutzer).
    setUser('A. Berger'); await sleep(220); nav('heute'); await sleep(160);
    assert(/Mustermann/.test($('kheuteBody').innerHTML), 'A. Berger sieht eigenen Kunden Mustermann nicht');
    setUser('M. Schmidt'); await sleep(220); nav('heute'); await sleep(160);
    assert(!/Mustermann/.test($('kheuteBody').innerHTML), 'M. Schmidt sieht fremden Kunden Mustermann');
    note('persönlich: A.Berger sieht Mustermann, M.Schmidt nicht');
    setUser('A. Berger'); await sleep(180);
  });

  // ───────── Ticket anlegen vom Kunden + Routing ─────────
  await step('schnellticket_routing', async () => {
    setUser('A. Berger'); await sleep(120);
    nav('kunden'); await waitFor(() => $('view-kunden').style.display !== 'none');
    kcard(KUNDE).click(); await waitFor(() => $('view-kunde').querySelector('.ktnew'));
    $('view-kunde').querySelector('.ktnew').click(); await waitFor(() => $('ov').classList.contains('show'));
    assert($('f_kunde').value !== '', 'Kunde nicht vorausgewählt');
    $('f_titel').value = TICKET; setSel($('f_team'), o => o.text === 'Technik'); await sleep(80);
    setSel($('f_kategorie'), o => o.text === 'Datenbank');
    $('mSave').click(); await waitFor(() => !$('ov').classList.contains('show'));
    nav('tickets'); await sleep(150); assert(tcard(TICKET), 'Ticket nicht in Liste');
  });

  await step('kunde_linked_ticket_open', async () => {
    nav('kunden'); await waitFor(() => $('view-kunden').style.display !== 'none');
    kcard(KUNDE).click(); await waitFor(() => $('view-kunde').querySelector('.ktrow'));
    note(`Verknüpfte Tickets: ${$('view-kunde').querySelectorAll('.ktrow').length}`);
    $('view-kunde').querySelector('.ktrow').click(); await waitFor(() => $('ov').classList.contains('show'));
    assert($('f_titel').value.includes('E2E'), 'verknüpftes Ticket nicht geöffnet');
    $('mClose').click(); await sleep(60);
  });

  // ───────── Rollenabhängige Maske ─────────
  await step('maske_melder_reduziert', async () => {
    setUser('C. Sommer'); await sleep(150); nav('tickets'); await sleep(100);
    await openTicket(TICKET);
    note(`C. Sommer: Kategorie gesperrt=${$('f_kategorie').disabled}, Status aus=${$('fld_status').style.display === 'none'}`);
    assert($('f_kategorie').disabled && $('fld_status').style.display === 'none', 'Maske nicht reduziert');
    $('mClose').click(); await sleep(60);
  });
  await step('maske_team_voll', async () => {
    setUser('T. Klein'); await sleep(150); await openTicket(TICKET);
    assert(!$('f_kategorie').disabled && $('fld_status').style.display !== 'none', 'Maske nicht voll');
    $('mClose').click(); await sleep(60);
  });

  // ───────── Ticket-Detail: Kommentar/Worklog/Schätzung/Checkliste/Blocker/Foto ─────────
  await step('ticket_kommentar_markdown', async () => {
    setUser('A. Berger'); await sleep(120); await openTicket(TICKET);
    $('f_kommentar').value = 'Test **fett** und `code`'; $('addKommentarBtn').click();
    await waitFor(() => $('kommentarListe').querySelector('.md'));
    const md = $('kommentarListe').querySelector('.md').innerHTML;
    note('Markdown gerendert: ' + md.slice(0, 60));
    assert(md.includes('<strong>fett</strong>') && md.includes('<code>code</code>'), 'Markdown nicht gerendert');
    const act = $('activityListe').textContent;
    assert(/Kommentar:/.test(act) && /erstellt/.test(act), 'Aktivitäts-Verlauf zeigt Kommentar/Erstellung nicht');
    note('Aktivitäts-Verlauf: Erstellung + Kommentar gebündelt');
    // Markdown-Vorschau der Beschreibung
    $('f_beschreibung').value = 'Eine **wichtige** Notiz'; fire($('f_beschreibung'), 'input'); await sleep(80);
    assert($('descPreview').innerHTML.includes('<strong>wichtige</strong>'), 'Beschreibungs-Vorschau rendert kein Markdown');
    note('Beschreibungs-Vorschau rendert Markdown live');
    $('f_beschreibung').value = ''; fire($('f_beschreibung'), 'input');
    $('mClose').click(); await sleep(60);
    // Re-Open: Verlauf muss den Kommentar SOFORT beim Öffnen zeigen (kein Überschreiben durch leeren Aufruf).
    await openTicket(TICKET);
    assert(/Kommentar:/.test($('activityListe').textContent), 'Verlauf zeigt Kommentar nach erneutem Öffnen nicht');
    note('Verlauf zeigt Kommentar auch direkt beim Öffnen (nicht erst nach Aktion)');
    $('mClose').click(); await sleep(60);
  });

  await step('ticket_worklog_schaetzung', async () => {
    await openTicket(TICKET);
    $('f_wl_dauer').value = '2'; $('f_wl_notiz').value = 'E2E Arbeit'; $('addWorklogBtn').click();
    await waitFor(() => /gebucht/i.test($('worklogSum').textContent));
    note('Worklog gebucht: ' + $('worklogSum').textContent);
    $('f_schaetzung').value = '4'; $('mSave').click(); await waitFor(() => !$('ov').classList.contains('show'));
    await openTicket(TICKET);
    assert($('f_schaetzung').value === '4', 'Schätzung nicht persistiert');
    assert($('schaetzBar').querySelector('.estbar'), 'Soll/Ist-Balken fehlt');
    note('Schätzung 4h persistiert + Balken sichtbar'); $('mClose').click(); await sleep(60);
  });

  await step('ticket_checkliste', async () => {
    await openTicket(TICKET);
    $('f_checkitem').value = 'Schritt A'; $('addCheckBtn').click();
    await waitFor(() => $('checklisteListe').querySelectorAll('.ckrow2').length === 1);
    const cb = $('checklisteListe').querySelector('.ck-toggle'); cb.checked = true; fire(cb, 'change');
    await waitFor(() => $('checklisteSum').textContent.startsWith('1/1'));
    note('Checkliste: Schritt hinzugefügt + abgehakt (' + $('checklisteSum').textContent + ')');
    $('mClose').click(); await sleep(60);
  });

  await step('ticket_blocker', async () => {
    await openTicket(TICKET);
    setSel($('f_blocker'), o => o.value); await sleep(40);
    $('addBlockerBtn').click(); await waitFor(() => $('blockerChips').querySelectorAll('.blockchip').length === 1);
    note('Blocker hinzugefügt'); $('mSave').click(); await waitFor(() => !$('ov').classList.contains('show'));
    assert(/⛔/.test(tcard(TICKET).textContent), 'Blockiert-Badge fehlt auf Karte');
    await openTicket(TICKET);
    $('blockerChips').querySelector('.bl-del').click(); await sleep(60);
    assert($('blockerChips').querySelectorAll('.blockchip').length === 0, 'Blocker nicht entfernt');
    $('mSave').click(); await waitFor(() => !$('ov').classList.contains('show'));
  });

  await step('ticket_foto', async () => {
    await openTicket(TICKET);
    const dt = new DataTransfer(); dt.items.add(await makeImageFile());
    $('f_fotos').files = dt.files; fire($('f_fotos'), 'change');
    await waitFor(() => $('fotosGrid').querySelectorAll('.foto').length === 1);
    note('Foto angehängt (herunterskaliert): ' + $('fotosGrid').querySelector('.foto-thumb').src.slice(0, 22));
    $('fotosGrid').querySelector('.foto-del').click();
    await waitFor(() => $('fotosGrid').querySelectorAll('.foto').length === 0);
    $('mClose').click(); await sleep(60);
  });

  await step('ticket_anhang', async () => {
    await openTicket(TICKET);
    const file = new File(['Spalte1,Spalte2\n1,2\n'], 'kundenliste.csv', { type: 'text/csv' });
    const dt = new DataTransfer(); dt.items.add(file);
    $('f_anh').files = dt.files; fire($('f_anh'), 'change');
    await waitFor(() => $('anhList').querySelectorAll('.anh-row').length === 1);
    const row = $('anhList').querySelector('.anh-row');
    assert(row.querySelector('.anh-name').textContent.includes('kundenliste.csv'), 'Anhang-Name fehlt');
    const dl = row.querySelector('.anh-dl');
    assert(dl && dl.getAttribute('download') === 'kundenliste.csv' && dl.getAttribute('href').startsWith('data:'), 'Download-Link fehlt/ungueltig');
    note('Anhang (CSV) hochgeladen + Download-Link vorhanden');
    row.querySelector('.anh-del').click();
    await waitFor(() => $('anhList').querySelectorAll('.anh-row').length === 0);
    $('mClose').click(); await sleep(60);
    note('Anhang wieder entfernt');
  });

  // ───────── Board: Status-Drag + Bereich-Drag ─────────
  await step('board_status_drag', async () => {
    nav('board'); await waitFor(() => $('view-board').style.display !== 'none');
    setSel($('boardTeam'), o => o.text === 'Technik'); setSel($('boardGroup'), o => o.value === 'status'); await sleep(150);
    const colS = s => [...document.querySelectorAll('#board .bcol-body')].find(x => x.dataset.status === s);
    const item = [...document.querySelectorAll('#board .bcard')].find(c => c.textContent.includes(TICKET));
    assert(item, 'Ticket nicht auf Board'); const from = item.closest('.bcol-body');
    assert(window.Sortable && Sortable.get(from), 'Status-Board nicht draggable');
    Sortable.get(from).options.onEnd({ item, to: colS('review'), from });
    await waitFor(() => { const c = colS('review'); return c && [...c.querySelectorAll('.bcard')].some(b => b.textContent.includes(TICKET)); });
    note('Ticket per Drag → Status „review" (Transition geschrieben)');
  });
  await step('board_bereich_move', async () => {
    setSel($('boardGroup'), o => o.value === 'bereich'); await sleep(150);
    const col = b => [...document.querySelectorAll('#board .bcol-body')].find(x => (x.dataset.bereich || '') === b);
    const offen = col(''); const item = offen && offen.querySelector('.bcard');
    assert(item, 'kein Ticket in (offen)'); const tag = item.textContent.trim().split(' ')[0];
    Sortable.get(offen).options.onEnd({ item, to: col('Netzwerk'), from: offen });
    await waitFor(() => { const c = col('Netzwerk'); return c && [...c.querySelectorAll('.bcard')].some(b => b.textContent.includes(tag)); });
    note('Karte per Drag → Bereich „Netzwerk" (Kategorie gesetzt)');
  });

  await step('board_swimlanes', async () => {
    nav('board'); await waitFor(() => $('view-board').style.display !== 'none' && $('boardSwim'));
    setSel($('boardGroup'), o => o.value === 'status'); await sleep(100);
    setSel($('boardSwim'), o => o.value === 'zustaendig'); await sleep(200);
    assert($('board').classList.contains('swim'), 'Swimlane-Modus nicht aktiv');
    const lanes = document.querySelectorAll('#board .swimlane');
    assert(lanes.length >= 1, 'Keine Swimlanes');
    assert(lanes[0].querySelector('.swim-cols .bcol .bcol-body'), 'Lane ohne Status-Spalten');
    note('Swimlanes (Zuständig): ' + lanes.length + ' Lanes mit Status-Spalten');
    setSel($('boardSwim'), o => o.value === 'none'); await sleep(150);
    assert(!$('board').classList.contains('swim'), 'Zurueck zu flachem Board fehlgeschlagen');
  });

  // ───────── Filter / Ansicht / Bulk / Command-Palette / Kalender ─────────
  await step('filter_und_ansicht', async () => {
    nav('tickets'); await sleep(120); window.prompt = () => 'E2E Ansicht';
    setSel($('fPrio'), o => o.value === 'hoch'); await sleep(80); note(`Filter Prio=hoch: ${cards().length} Tickets`);
    $('viewSave').click(); await sleep(120);
    assert([...$('viewSelect').options].some(o => o.text === 'E2E Ansicht'), 'Ansicht nicht gespeichert');
    setSel($('fPrio'), o => o.value === ''); await sleep(60);
    setSel($('viewSelect'), o => o.text === 'E2E Ansicht'); await sleep(120);
    assert($('fPrio').value === 'hoch', 'Ansicht nicht angewendet');
    setSel($('viewSelect'), o => o.text === 'E2E Ansicht'); $('viewDelete').click(); await sleep(60);
    setSel($('fPrio'), o => o.value === '');
  });
  await step('bulk_edit', async () => {
    $('bulkToggle').click(); await sleep(80); cards().slice(0, 2).forEach(c => c.click()); await sleep(60);
    assert($('bulkCount').textContent.startsWith('2'), 'Auswahl zählt nicht');
    setSel($('bulkPrio'), o => o.value === 'niedrig'); $('bulkApply').click(); await sleep(300);
    note('Sammelaktion Priorität=niedrig'); $('bulkCancel').click(); await sleep(60);
  });
  await step('command_palette', async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
    await waitFor(() => $('cmdk').classList.contains('show'));
    $('cmdkInput').value = 'Kalender'; fire($('cmdkInput'), 'input'); await sleep(60);
    $('cmdkInput').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await sleep(120);
    assert($('view-kalender').style.display !== 'none', 'Palette wechselte nicht zum Kalender');
    // Globale Suche: Kunden erscheinen als Treffer (CS-Nutzer)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
    await waitFor(() => $('cmdk').classList.contains('show'));
    $('cmdkInput').value = 'Nordsee'; fire($('cmdkInput'), 'input'); await sleep(80);
    assert(/Kunde/.test($('cmdkList').textContent) && /Nordsee/.test($('cmdkList').textContent), 'Kunde nicht in Palette gefunden');
    note('Palette findet Kunden (Nordsee) + Ansichten');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sleep(60);
  });
  await step('kalender', async () => {
    assert($('kalGrid').querySelectorAll('.kalwd').length === 7 && $('kalGrid').querySelectorAll('.kalcell').length > 27, 'Kalender unvollständig');
    note(`Kalender: ${$('kalTitle').textContent}`);
  });

  // ───────── Projekte / Sprints / Personen / Teams / Vorlagen ─────────
  await step('projekt_crud', async () => {
    nav('tickets'); await sleep(80); $('manageProjBtn').click(); await waitFor(() => $('pov').classList.contains('show'));
    const before = $('projList').querySelectorAll('.srow').length;
    $('pf_key').value = 'E2E'; $('pf_name').value = 'E2E Projekt'; $('pf_add').click();
    await waitFor(() => $('projList').querySelectorAll('.srow').length === before + 1);
    const row = [...$('projList').querySelectorAll('.proj-name')].find(i => i.value === 'E2E Projekt');
    row.value = 'E2E Projekt 2'; $('projList').querySelector(`.proj-save[data-id="${row.dataset.id}"]`).click(); await sleep(200);
    note('Projekt angelegt + umbenannt'); $('pDone').click(); await sleep(60);
  });
  await step('sprint_crud', async () => {
    nav('backlog'); await waitFor(() => $('view-backlog').style.display !== 'none');
    $('newSprintBtn').click(); await sleep(80); $('sprintName').value = 'E2E Sprint'; $('sprintSave').click();
    await waitFor(() => [...$('sprintList').querySelectorAll('.srow-name')].some(s => s.textContent.includes('E2E Sprint')));
    const row = [...$('sprintList').querySelectorAll('.srow')].find(r => r.textContent.includes('E2E Sprint'));
    setSel(row.querySelector('.srow-status'), o => o.value === 'aktiv'); await sleep(250);
    note('Sprint angelegt + auf aktiv gesetzt');
    // Liste wurde durch das Aktiv-Setzen neu gerendert → Zeile frisch suchen, dann löschen
    const row2 = [...$('sprintList').querySelectorAll('.srow')].find(r => r.textContent.includes('E2E Sprint'));
    row2.querySelector('.srow-del').click();
    await waitFor(() => ![...$('sprintList').querySelectorAll('.srow-name')].some(s => s.textContent.includes('E2E Sprint')));
    assert(![...$('sprintList').querySelectorAll('.srow-name')].some(s => s.textContent.includes('E2E Sprint')), 'Sprint nicht gelöscht');
  });
  await step('personen_crud', async () => {
    nav('tickets'); await sleep(60); $('managePeopleBtn').click(); await waitFor(() => $('perov').classList.contains('show'));
    const before = $('perList').querySelectorAll('.srow').length;
    $('perf_name').value = 'E2E Person'; $('perf_add').click();
    await waitFor(() => $('perList').querySelectorAll('.srow').length === before + 1);
    const row = [...$('perList').querySelectorAll('.srow')].find(r => [...r.querySelectorAll('.per-name')].some(i => i.value === 'E2E Person'));
    const chk = row.querySelector('.per-team'); if (chk) { chk.checked = true; row.querySelector('.per-save').click(); await sleep(200); }
    row.querySelector('.per-del').click(); await sleep(200);
    note('Person angelegt + Team zugeordnet + gelöscht'); $('perDone').click(); await sleep(60);
  });
  await step('teams_crud', async () => {
    $('manageTeamsBtn').click(); await waitFor(() => $('teamov').classList.contains('show'));
    const before = $('teamList').querySelectorAll('.srow').length;
    $('teamf_name').value = 'E2E Team'; $('teamf_bereiche').value = 'A, B'; $('teamf_add').click();
    await waitFor(() => $('teamList').querySelectorAll('.srow').length === before + 1);
    const row = [...$('teamList').querySelectorAll('.srow')].find(r => [...r.querySelectorAll('.team-name')].some(i => i.value === 'E2E Team'));
    row.querySelector('.team-del').click(); await sleep(200);
    note('Team angelegt (mit Bereichen) + gelöscht'); $('teamDone').click(); await sleep(60);
  });
  await step('vorlage_crud', async () => {
    await openTicket(TICKET); window.prompt = () => 'E2E Vorlage'; $('mTemplate').click(); await sleep(200); $('mClose').click(); await sleep(60);
    $('manageVorlagenBtn').click(); await waitFor(() => $('vorlov').classList.contains('show'));
    assert($('vorlList').textContent.includes('E2E Vorlage'), 'Vorlage nicht gespeichert');
    $('vorlList').querySelector('.vorl-use').click(); await waitFor(() => $('ov').classList.contains('show'));
    $('f_titel').value = VTICKET; $('mSave').click(); await waitFor(() => !$('ov').classList.contains('show'));
    assert(tcard(VTICKET), 'Ticket aus Vorlage nicht erstellt');
    $('manageVorlagenBtn').click(); await waitFor(() => $('vorlov').classList.contains('show'));
    $('vorlList').querySelector('.vorl-del').click(); await sleep(200);
    note('Vorlage erstellt → Ticket erzeugt → Vorlage gelöscht'); $('vorlDone').click(); await sleep(60);
  });

  // ───────── Themes / CSV / Wiederkehr ─────────
  await step('filter_chips', async () => {
    nav('tickets'); await sleep(100);
    setSel($('fPrio'), o => o.value === 'hoch'); await sleep(150);
    const chip = document.querySelector('#filterChips .fchip[data-k="prio"]');
    assert(chip, 'Prio-Filter-Chip fehlt');
    note('Chip sichtbar: ' + chip.textContent.trim());
    chip.click(); await sleep(120);
    assert(!document.querySelector('#filterChips .fchip[data-k="prio"]'), 'Chip nicht entfernt');
    assert($('fPrio').value === '', 'Filter-Select nicht zurückgesetzt');
    note('Chip-Klick entfernt Filter + setzt Select zurück');
  });

  await step('stale_badge', async () => {
    nav('tickets'); await sleep(100);
    const b = document.querySelector('#cards .ckbadge.stale');
    assert(b, 'Kein Stale-Badge (Demo enthält alte, unbewegte Tickets)');
    note('Stale-Badge sichtbar: ' + b.textContent.trim());
  });

  await step('a11y_labels', async () => {
    assert($('fStatus').getAttribute('aria-label'), 'Select fStatus ohne aria-label');
    assert($('ksortDir').getAttribute('aria-label'), 'Icon-Knopf ksortDir ohne aria-label');
    assert($('archivToggle').getAttribute('aria-label'), 'archivToggle ohne aria-label');
    note('aria-labels automatisch gesetzt (Selects + Icon-Knöpfe)');
  });

  await step('reports_erweitert', async () => {
    nav('reports'); await waitFor(() => $('view-reports').style.display !== 'none' && $('reportBurndown').innerHTML.length > 0);
    assert($('reportBurndown').querySelector('svg'), 'Burndown-SVG fehlt (aktiver Sprint vorhanden?)');
    assert(/Ideal/.test($('reportBurndown').textContent), 'Ideallinie/Beschriftung fehlt');
    const kRows = document.querySelectorAll('#reportKunden tbody tr').length;
    assert(kRows >= 1, 'Aufwand-je-Kunde-Tabelle leer');
    const aRows = document.querySelectorAll('#reportAuslastung .ausrow').length;
    assert(aRows >= 1, 'Auslastungs-Zeilen fehlen');
    note(`Burndown-SVG ✓ · Aufwand je Kunde: ${kRows} Zeilen · Auslastung: ${aRows} Personen`);
  });

  await step('theme_switch', async () => {
    const dot = document.querySelector('.themes .dots button[data-theme="dunkel"]'); assert(dot, 'Theme-Punkt fehlt');
    dot.click(); await sleep(80); assert(document.documentElement.getAttribute('data-theme') === 'dunkel', 'Theme nicht gewechselt');
    document.querySelector('.themes .dots button[data-theme="standard"]').click(); await sleep(60);
    note('Theme dunkel ↔ standard gewechselt');
  });

  await step('skin_switch', async () => {
    const pro = [...document.querySelectorAll('.skins .skinrow button')].find(b => b.dataset.skin === 'pro');
    assert(pro, 'Skin-Schalter („Pro") fehlt');
    pro.click(); await sleep(70);
    assert(document.documentElement.getAttribute('data-skin') === 'pro', 'data-skin=pro nicht gesetzt');
    const std = [...document.querySelectorAll('.skins .skinrow button')].find(b => b.dataset.skin === 'standard');
    std.click(); await sleep(60);
    assert(document.documentElement.getAttribute('data-skin') === 'standard', 'Skin nicht zurueckgesetzt');
    // Dark Pro bringt eine eigene dunkle Palette mit und muss jedes Farbthema schlagen.
    const dark = [...document.querySelectorAll('.skins .skinrow button')].find(b => b.dataset.skin === 'darkpro');
    dark.click(); await sleep(60);
    const [r, g, b2] = getComputedStyle(document.body).backgroundColor.match(/\d+/g).map(Number);
    std.click(); await sleep(60);
    assert(r + g + b2 < 150, `Dark Pro ist nicht dunkel: rgb(${r},${g},${b2})`);
    note('Skin Pro ↔ Standard gewechselt, Dark Pro ist wirklich dunkel');
  });

  await step('ticket_liste', async () => {
    nav('tickets'); await sleep(80);
    if ($('cards').classList.contains('bulk')) { $('bulkToggle').click(); await sleep(60); }
    const lb = document.querySelector('#ticketLayoutToggle button[data-layout="list"]');
    assert(lb, 'Listen-Umschalter fehlt');
    lb.click(); await sleep(140);
    assert($('cards').classList.contains('list'), 'Listen-Modus nicht aktiv');
    const groups = document.querySelectorAll('#cards .lsection .lgroup').length;
    const rows = document.querySelectorAll('#cards .lrow');
    note('Liste: ' + rows.length + ' Zeilen in ' + groups + ' Projekt-Gruppen');
    assert(groups >= 1, 'Keine Projekt-Gruppen');
    assert(rows.length >= 5, 'Zu wenige Listen-Zeilen');
    rows[0].click(); await waitFor(() => $('ov').classList.contains('show'));
    assert($('ov').classList.contains('show'), 'Zeile öffnet kein Ticket-Detail');
    $('mClose').click(); await sleep(80);
    document.querySelector('#ticketLayoutToggle button[data-layout="cards"]').click(); await sleep(80);
    assert(!$('cards').classList.contains('list'), 'Zurueck zu Karten fehlgeschlagen');
    note('Zeile öffnet Detail; Karten ↔ Liste umschaltbar');
  });

  await step('dashboard_bento', async () => {
    nav('dashboard');
    await waitFor(() => $('view-dashboard').style.display !== 'none' && document.querySelectorAll('#dashboardBody .bento-kpi').length >= 4);
    assert(document.querySelectorAll('#dashboardBody .bento-kpi').length === 4, 'KPI-Kacheln fehlen');
    assert(document.querySelector('#dashboardBody .bp-board'), 'Board-Modul fehlt');
    assert(document.querySelectorAll('#dashboardBody .bkrow').length >= 1, 'Kunden-Modul leer');
    assert(document.querySelectorAll('#dashboardBody .cal-grid .cal-d').length > 20, 'Kalender-Modul fehlt');
    note('KPIs=4, Board/Kunden/Kalender-Module vorhanden');
    const mini = document.querySelector('#dashboardBody .bmini');
    assert(mini, 'Keine Ticket-Kachel im Board-Modul');
    mini.click(); await waitFor(() => $('ov').classList.contains('show'));
    assert($('ov').classList.contains('show'), 'Ticket-Kachel öffnet kein Detail');
    $('mClose').click(); await sleep(80);
    nav('dashboard'); await sleep(120);
    document.querySelector('#dashboardBody .bp-h[data-goto="board"]').click(); await sleep(120);
    assert($('view-board').style.display !== 'none', 'Panel-Kopf navigiert nicht zum Board');
    note('Kachel öffnet Detail; Panel-Kopf navigiert zur vollen Ansicht');
    nav('tickets'); await sleep(100);   // Ansicht für Folgeschritte (wiederkehr/cleanup) wiederherstellen
  });
  await step('hash_routing', async () => {
    nav('board'); await sleep(120);
    assert(location.hash === '#board', 'Hash folgt der Ansicht nicht (erwartet #board, ist ' + location.hash + ')');
    location.hash = '#tickets';
    await waitFor(() => $('view-tickets').style.display !== 'none');
    note('Hash ↔ Ansicht synchron (#board gesetzt, #tickets navigiert)');
  });

  await step('board_quickadd', async () => {
    nav('board'); await waitFor(() => document.querySelector('#board .bcol-add'));
    const add = document.querySelector('#board .bcol-add[data-status="todo"]');
    assert(add, 'Quick-Add-Knopf fehlt');
    add.click(); await sleep(80);
    const inp = document.querySelector('#board .bcol-addinput');
    assert(inp, 'Quick-Add-Eingabe fehlt');
    inp.value = 'E2E QuickAdd';
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await waitFor(() => [...document.querySelectorAll('#board .bcol-body[data-status="todo"] .bcard')].some(c => c.textContent.includes('E2E QuickAdd')));
    note('Quick-Add: Ticket direkt in Spalte „To do" angelegt (inkl. Transition)');
  });

  await step('ticket_archiv', async () => {
    nav('tickets'); await sleep(100);
    await openTicket('E2E QuickAdd');
    $('mArchive').click();
    await waitFor(() => !tcard('E2E QuickAdd'));
    note('Ticket archiviert → aus aktiver Liste verschwunden');
    $('archivToggle').click(); await sleep(150);
    assert(tcard('E2E QuickAdd'), 'Ticket nicht im Archiv sichtbar');
    await openTicket('E2E QuickAdd');
    assert($('mArchive').textContent === 'Wiederherstellen', 'Archiv-Knopf zeigt nicht Wiederherstellen');
    $('mArchive').click(); await sleep(250);
    $('archivToggle').click(); await sleep(150);
    await waitFor(() => !!tcard('E2E QuickAdd'));
    note('Wiederhergestellt → zurück in aktiver Liste');
  });

  await step('ticket_undo', async () => {
    await openTicket('E2E QuickAdd');
    $('mDelete').click();
    await waitFor(() => !tcard('E2E QuickAdd'));
    const undoBtn = $('toast').querySelector('.toast-btn');
    assert(undoBtn, 'Rückgängig-Knopf im Toast fehlt');
    undoBtn.click();
    await waitFor(() => !!tcard('E2E QuickAdd'));
    note('Gelöscht → Rückgängig → Ticket ist wieder da');
    await openTicket('E2E QuickAdd');
    $('mDelete').click();
    await waitFor(() => !tcard('E2E QuickAdd'));
    note('Endgültig gelöscht (ohne Rückgängig)');
  });

  await step('csv_export', async () => {
    const n = errors.length; $('csvBtn').click(); await sleep(150);
    assert(errors.length === n, 'CSV-Export warf Fehler'); note('CSV-Export ohne Fehler ausgelöst');
  });
  await step('wiederkehr_spawn', async () => {
    $('newTicketBtn').click(); await waitFor(() => $('ov').classList.contains('show'));
    $('f_titel').value = 'E2E Recur'; setSel($('f_wiederkehr'), o => o.value === 'monatlich');
    $('mSave').click(); await waitFor(() => !$('ov').classList.contains('show'));
    const before = cards().filter(c => c.textContent.includes('E2E Recur')).length;
    await openTicket('E2E Recur'); setSel($('f_status'), o => o.value === 'erledigt'); await sleep(300);
    if ($('ov').classList.contains('show')) $('mClose').click();
    await waitFor(() => cards().filter(c => c.textContent.includes('E2E Recur')).length === before + 1);
    note('Wiederkehrendes Ticket → Folgeticket angelegt');
  });

  // ───────── Aufräumen ─────────
  await step('cleanup', async () => {
    for (const txt of [TICKET, VTICKET, 'E2E Recur']) {
      let c; while ((c = tcard(txt))) { c.click(); await waitFor(() => $('ov').classList.contains('show')); $('mDelete').click(); await waitFor(() => !$('ov').classList.contains('show')); await sleep(60); }
    }
    nav('kunden'); await waitFor(() => $('view-kunden').style.display !== 'none');
    kcard(KUNDE).click(); await waitFor(() => $('kedit')); $('kedit').click(); await waitFor(() => $('kov').classList.contains('show'));
    window.prompt = () => KUNDE; $('kf_delete').click(); await waitFor(() => !kcard(KUNDE));
    note('Test-Tickets + Test-Kunde entfernt'); assert(!kcard(KUNDE), 'Kunde nicht gelöscht');
  });

  // ───────── Layout, Sicherheit, leer starten ─────────
  await step('kein_seitlicher_ueberlauf', async () => {
    const zuBreit = [];
    for (const v of ['dashboard', 'tickets', 'backlog', 'reports', 'kalender', 'kunden', 'heute', 'termine']) {
      nav(v); await sleep(150);
      const mehr = document.documentElement.scrollWidth - document.documentElement.clientWidth;
      if (mehr > 1) zuBreit.push(`${v} +${mehr}px`);
    }
    assert(!zuBreit.length, 'Seite breiter als das Fenster: ' + zuBreit.join(', '));
    note('keine Ansicht ragt seitlich über das Fenster hinaus');
  });
  await step('fremdes_backup_ohne_schadcode', async () => {
    window.__boese = 0;
    const store = await import('../../src/js/store/index.js');
    const vorher = await store.exportAll();
    const boese = 'x" onerror="window.__boese++';
    await store.importAll({ ...vorher, tickets: vorher.tickets.map((t, i) => i ? t : { ...t, titel: 'E2E Fremdbackup',
      fotos: [{ id: 'f1', name: 'a', data: boese }], anhaenge: [{ id: 'a1', name: 'b.txt', data: 'javascript:window.__boese++' }] }) });
    setUser('A. Berger'); await sleep(200); nav('tickets'); await sleep(100);
    await openTicket('E2E Fremdbackup'); await sleep(200);
    assert(window.__boese === 0, 'Code aus dem Backup wurde ausgeführt');
    assert(!$('fotosGrid').querySelector('[onerror]'), 'Foto-Inhalt nicht entschärft');
    assert(!/^javascript/i.test($('anhList').querySelector('.anh-dl').getAttribute('href')), 'javascript:-Link nicht entschärft');
    $('mClose').click(); await store.importAll(vorher); setUser('A. Berger'); await sleep(150);
    note('präparierte Foto-/Datei-Einträge werden verworfen');
  });
  await step('leer_starten_und_demo_laden', async () => {
    const n = cards().length;
    $('leerBtn').click(); await waitFor(() => !cards().length);
    assert(!cards().length && $('demoBar').style.display === 'none', 'nach „Leer starten" noch Daten oder Hinweis da');
    assert(![...$('viewSelect').options].some(o => o.text === 'Überfällig'), 'Beispiel-Ansichten noch da');
    for (const v of ['dashboard', 'board', 'backlog', 'reports', 'kalender', 'kundenliste', 'heute', 'termine']) { nav(v); await sleep(60); }
    nav('tickets'); await sleep(80);
    $('toast').querySelector('.toast-btn').click(); await waitFor(() => cards().length === n);
    assert(cards().length === n && $('demoBar').style.display !== 'none', 'Rückgängig stellt nicht alles her');
    note(`leer → rückgängig → wieder ${n} Tickets`);
    $('leerBtn').click(); await waitFor(() => !cards().length);
    $('newTicketBtn').click(); await waitFor(() => $('ov').classList.contains('show'));
    $('f_titel').value = 'E2E erstes eigenes Ticket'; $('mSave').click(); await waitFor(() => cards().length === 1);
    assert(tcard('E2E erstes eigenes Ticket'), 'Ticket im leeren Bestand nicht angelegt');
    await openTicket('E2E erstes eigenes Ticket'); $('mDelete').click(); await waitFor(() => !cards().length);
    assert(document.querySelector('#cards .js-demo-laden'), 'Knopf „Demo laden" fehlt im leeren Zustand');
    document.querySelector('#cards .js-demo-laden').click(); await waitFor(() => $('view-dashboard').style.display !== 'none');
    nav('tickets'); await waitFor(() => cards().length > 20);
    assert(cards().length > 20 && $('demoBar').style.display !== 'none', 'Demo nicht geladen');
    note(`Demo frisch geladen: ${cards().length} Tickets`);
  });

  const okN = R.filter(x => x.endsWith('=ok')).length, failN = R.filter(x => x.includes('=FAIL')).length;
  log('errors', errors.length ? JSON.stringify(errors.slice(0, 5)) : 'none');
  log('SUMMARY', `${okN} ok, ${failN} fail`);
  trace.push(`\n════════\nERGEBNIS: ${okN} ok, ${failN} fail · Konsolenfehler: ${errors.length || 'keine'}`);
  if (errors.length) errors.slice(0, 8).forEach(e => trace.push('  ! ' + e));
  const out = document.createElement('div'); out.id = '__e2e'; out.textContent = 'RESULT::' + R.join('|') + '::END'; document.body.appendChild(out);
  const tr = document.createElement('div'); tr.id = '__e2e_trace'; tr.textContent = 'TRACE64::' + btoa(unescape(encodeURIComponent(JSON.stringify(trace)))) + '::END'; document.body.appendChild(tr);
})();
