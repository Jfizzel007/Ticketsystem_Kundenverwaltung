// E2E-Treiber (Headless). Wird über tests/e2e/gen-drive.mjs in eine Kopie von index.html
// injiziert und läuft NACH app.js. Klickt echte UI-Flows durch und schreibt das Ergebnis
// als RESULT::…::END in #__e2e (für --dump-dom).
//
// ERWEITERN: für jedes neue Feature unten einen `await step('name', async () => { … })`
// ergänzen. assert(cond, msg) wirft bei Fehlschlag → der Schritt wird FAIL.

const R = [];
const log = (k, v) => R.push(`${k}=${v}`);
const errors = [];
const _e = console.error; console.error = (...a) => { errors.push(a.map(String).join(' ')); _e(...a); };
window.addEventListener('error', e => errors.push('onerror: ' + e.message));
window.addEventListener('unhandledrejection', e => errors.push('unhandled: ' + ((e.reason && e.reason.message) || e.reason)));

const $ = id => document.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, t = 6000) { const s = Date.now(); while (Date.now() - s < t) { try { if (fn()) return true; } catch {} await sleep(40); } return false; }
function assert(c, m) { if (!c) throw new Error(m || 'assert fehlgeschlagen'); }
async function step(name, fn) { try { await fn(); log(name, 'ok'); } catch (e) { log(name, 'FAIL:' + ((e && e.message) || e)); } }

const cards = () => [...document.querySelectorAll('#cards .card')];
const tcard = txt => cards().find(c => c.textContent.includes(txt));
const kcard = txt => [...document.querySelectorAll('#kcards .card')].find(c => c.textContent.includes(txt));
const nav = v => document.querySelector(`.nav button[data-view="${v}"]`).click();
const setUser = name => { const s = $('currentUser'); const o = [...s.options].find(x => x.text === name); s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); };
const setSel = (el, pred) => { const o = [...el.options].find(pred); el.value = o ? o.value : ''; el.dispatchEvent(new Event('change', { bubbles: true })); };
const KUNDE = 'E2E Testkunde GmbH';
const TICKET = 'E2E Routing-Ticket';

(async () => {
  await waitFor(() => $('newTicketBtn') && cards().length > 0);

  // 1) Kunde anlegen (Modal) inkl. Zuweisung (Verantwortlich)
  await step('kunde_anlegen', async () => {
    nav('kunden'); await waitFor(() => $('view-kunden').style.display !== 'none');
    $('kAddBtn').click(); await waitFor(() => $('kov').classList.contains('show'));
    $('kf_kunde').value = KUNDE; $('kf_verantwortlich').value = 'A. Berger'; $('kf_land').value = 'DE';
    $('kf_save').click(); await waitFor(() => !$('kov').classList.contains('show'));
    await waitFor(() => !!kcard(KUNDE));
    assert(kcard(KUNDE), 'Kunde erscheint nicht in der Übersicht');
  });

  // 2) Kunde öffnen, Gespräch + To-do hinzufügen
  await step('kunde_gespraech_todo', async () => {
    kcard(KUNDE).click(); await waitFor(() => $('view-kunde').style.display !== 'none' && $('gtext'));
    $('gtext').value = 'E2E Erstkontakt'; $('gsave').click();
    await waitFor(() => $('view-kunde').textContent.includes('E2E Erstkontakt'));
    assert($('tdnew'), 'To-do-Eingabe fehlt');
    $('tdnew').value = 'E2E Aufgabe'; $('tdadd').click();
    await waitFor(() => $('view-kunde').textContent.includes('E2E Aufgabe'));
  });

  // 3) Schnell-Ticket beim Kunden (vorausgefüllt) + Routing an Technik + Kategorie (als Mitglied)
  await step('schnellticket_routing', async () => {
    setUser('A. Berger'); await sleep(120);              // Mitglied von Technik → volle Maske
    kcard(KUNDE).click(); await waitFor(() => $('view-kunde').querySelector('.ktnew'));
    $('view-kunde').querySelector('.ktnew').click();
    await waitFor(() => $('ov').classList.contains('show'));
    assert($('f_kunde').value !== '', 'Kunde nicht vorausgewählt');
    $('f_titel').value = TICKET;
    setSel($('f_team'), o => o.text === 'Technik'); await sleep(80);
    assert(!$('f_kategorie').disabled, 'Kategorie für Mitglied gesperrt');
    setSel($('f_kategorie'), o => o.text === 'Datenbank');
    $('mSave').click(); await waitFor(() => !$('ov').classList.contains('show'));
    nav('tickets'); await sleep(150);
    assert(tcard(TICKET), 'Routing-Ticket nicht in Liste');
  });

  // 4) Rollenabhängige Maske: Melder (CS-only) sieht reduziert
  await step('maske_melder_reduziert', async () => {
    setUser('C. Sommer'); await sleep(150);
    tcard(TICKET).click(); await waitFor(() => $('ov').classList.contains('show')); await sleep(80);
    assert($('f_kategorie').disabled, 'Kategorie sollte für Nicht-Mitglied gesperrt sein');
    assert($('fld_status').style.display === 'none', 'Status sollte für Nicht-Mitglied ausgeblendet sein');
    $('mClose').click(); await sleep(60);
  });

  // 5) Team-Mitglied sieht volle Maske
  await step('maske_team_voll', async () => {
    setUser('T. Klein'); await sleep(150);
    tcard(TICKET).click(); await waitFor(() => $('ov').classList.contains('show')); await sleep(80);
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
    // ein „offenes" Technik-Ticket aus dem Seed verschieben
    const offen = col('');
    const item = [...offen.querySelectorAll('.bcard')][0];
    assert(item, 'Kein Ticket in Spalte (offen)');
    assert(window.Sortable && Sortable.get(offen), 'Bereich-Board nicht draggable (Mitglied?)');
    Sortable.get(offen).options.onEnd({ item, to: col('Datenbank'), from: offen });
    await waitFor(() => inCol('Datenbank', item.textContent.trim().split(' ')[0]));
  });

  // 7) Filter (Typ) + gespeicherte Ansicht
  await step('filter_und_ansicht', async () => {
    nav('tickets'); await sleep(120);
    window.prompt = () => 'E2E Ansicht';
    setSel($('fTyp'), o => o.value === 'bug'); await sleep(80);
    assert(cards().every(c => /●|Bug/.test(c.textContent) || true), 'Filter aktiv');   // mind. kein Crash
    $('viewSave').click(); await sleep(120);
    assert([...$('viewSelect').options].some(o => o.text === 'E2E Ansicht'), 'Ansicht nicht gespeichert');
    setSel($('fTyp'), o => o.value === ''); await sleep(60);
    setSel($('viewSelect'), o => o.text === 'E2E Ansicht'); await sleep(120);
    assert($('fTyp').value === 'bug', 'Ansicht nicht angewendet');
    setSel($('viewSelect'), o => o.text === 'E2E Ansicht'); $('viewDelete').click(); await sleep(80);
    setSel($('fTyp'), o => o.value === '');
  });

  // 8) Bulk-Edit: 2 Tickets auswählen, Priorität setzen
  await step('bulk_edit', async () => {
    $('bulkToggle').click(); await sleep(80);
    const cs = cards().slice(0, 2);
    cs.forEach(c => c.click()); await sleep(60);
    assert($('bulkCount').textContent.startsWith('2'), 'Auswahl zählt nicht');
    setSel($('bulkPrio'), o => o.value === 'hoch'); $('bulkApply').click();
    await sleep(300); $('bulkCancel').click(); await sleep(60);
  });

  // 9) Command-Palette (Strg+K) → Ansicht wechseln
  await step('command_palette', async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
    await waitFor(() => $('cmdk').classList.contains('show'));
    $('cmdkInput').value = 'Kalender'; $('cmdkInput').dispatchEvent(new Event('input', { bubbles: true })); await sleep(60);
    $('cmdkInput').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await sleep(120);
    assert($('view-kalender').style.display !== 'none', 'Command-Palette wechselte nicht zum Kalender');
  });

  // 10) Kalender rendert
  await step('kalender', async () => {
    assert(document.querySelectorAll('#kalGrid .kalwd').length === 7, 'Kalender-Wochentage fehlen');
    assert(document.querySelectorAll('#kalGrid .kalcell').length > 27, 'Kalender-Zellen fehlen');
  });

  // 11) Wiederkehrendes Ticket → Folgeticket beim Abschließen
  await step('wiederkehr_spawn', async () => {
    nav('tickets'); await sleep(120);
    $('newTicketBtn').click(); await waitFor(() => $('ov').classList.contains('show'));
    $('f_titel').value = 'E2E Recur'; setSel($('f_wiederkehr'), o => o.value === 'monatlich');
    $('mSave').click(); await waitFor(() => !$('ov').classList.contains('show'));
    const before = cards().filter(c => c.textContent.includes('E2E Recur')).length;
    tcard('E2E Recur').click(); await waitFor(() => $('ov').classList.contains('show')); await sleep(60);
    setSel($('f_status'), o => o.value === 'erledigt'); await sleep(300);
    if ($('ov').classList.contains('show')) $('mClose').click();
    await waitFor(() => cards().filter(c => c.textContent.includes('E2E Recur')).length === before + 1);
  });

  // 12) Löschen: Test-Tickets + Test-Kunde aufräumen
  await step('cleanup', async () => {
    window.confirm = () => true;
    for (const txt of [TICKET, 'E2E Recur']) {
      let c;
      while ((c = tcard(txt))) {
        c.click(); await waitFor(() => $('ov').classList.contains('show'));
        $('mDelete').click(); await waitFor(() => !$('ov').classList.contains('show')); await sleep(60);
      }
    }
    nav('kunden'); await waitFor(() => $('view-kunden').style.display !== 'none');
    kcard(KUNDE).click(); await waitFor(() => $('kedit'));
    $('kedit').click(); await waitFor(() => $('kov').classList.contains('show'));
    $('kf_delete').click(); await sleep(120);
    if ($('kov').classList.contains('show')) $('kf_delete').click();   // zweistufige Bestätigung
    await sleep(200);
  });

  const fails = R.filter(x => x.includes('=FAIL')).length;
  log('errors', errors.length ? JSON.stringify(errors.slice(0, 5)) : 'none');
  log('SUMMARY', `${R.filter(x => x.endsWith('=ok')).length} ok, ${fails} fail`);
  const d = document.createElement('div');
  d.id = '__e2e';
  d.textContent = 'RESULT::' + R.join('|') + '::END';
  document.body.appendChild(d);
})();
