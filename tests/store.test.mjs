// Store-Tests: jede Funktion der Store-Fassade (localStore.js) + bekannte Edge-Cases.
// ERWEITERN: für jedes neue Store-Feld/jede neue Funktion hier einen Abschnitt ergänzen.

import { suite, installLocalStorage } from './_assert.mjs';

export async function run() {
  const t = suite();
  const mem = installLocalStorage();
  const S = await import('../src/js/store/localStore.js');   // Import seedet beim ersten Start Demo
  const reset = () => mem.clear();
  const proj = async () => (await S.saveProjekt({ key: 'WEB', name: 'Web' }));

  // --- Seed (Erst-Start) — robuste Schwellen + Schlüssel-Entitäten ---
  const sdProj = await S.listProjekte(), sdSpr = await S.listSprints(), sdTeams = await S.listTeams();
  const sdPers = await S.listPersonen(), sdKun = await S.listKunden(), sdTick = await S.listTickets(), sdVor = await S.listVorlagen();
  const techId = (sdTeams.find(x => x.name === 'Technik') || {}).id;
  t.ok('seed: ≥3 Projekte', sdProj.length >= 3);
  t.ok('seed: ≥3 Sprints', sdSpr.length >= 3);
  t.ok('seed: ≥3 Teams inkl. Technik', !!techId && sdTeams.length >= 3);
  t.ok('seed: Customer Success hat Kunden-Zugriff', (sdTeams.find(x => x.name === 'Customer Success') || {}).kundenzugriff === true);
  t.ok('seed: Technik OHNE Kunden-Zugriff', (sdTeams.find(x => x.name === 'Technik') || {}).kundenzugriff !== true);
  t.ok('seed: ≥6 Personen inkl. A. Berger + C. Sommer', sdPers.length >= 6 && ['A. Berger', 'C. Sommer'].every(n => sdPers.some(p => p.name === n)));
  t.ok('seed: ≥6 Kunden', sdKun.length >= 6);
  t.ok('seed: Ampel belegt (grün/gelb/rot vorhanden)', ['gruen', 'gelb', 'rot'].every(a => sdKun.some(k => k.ampel === a)));
  t.ok('seed: ≥15 Tickets', sdTick.length >= 15);
  t.ok('seed: ≥1 Vorlage', sdVor.length >= 1);
  t.ok('seed: Technik-Ticket mit offener Kategorie vorhanden', sdTick.some(x => x.kategorie === '' && x.team_id === techId));
  t.ok('seed: Ticket mit Datei-Anhang vorhanden', sdTick.some(x => (x.anhaenge || []).some(a => a && a.data && a.name)));

  // --- Projekte ---
  reset();
  { const p = await S.saveProjekt({ key: 'A', name: 'Alpha', beschreibung: 'x' });
    t.ok('projekt: id vergeben', !!p.id);
    const u = await S.saveProjekt({ id: p.id, name: 'Alpha2' });
    t.eq('projekt: merge erhält key', u.key, 'A');
    t.eq('projekt: name aktualisiert', u.name, 'Alpha2');
    t.eq('projekt: beschreibung erhalten', u.beschreibung, 'x'); }

  // --- Tickets: CRUD, Defaults, nextNr, neue Felder ---
  reset();
  { const p = await proj();
    const a = await S.saveTicket({ projekt_id: p.id, titel: 'A' });
    const b = await S.saveTicket({ projekt_id: p.id, titel: 'B' });
    t.eq('ticket: nextNr pro Projekt', [a.nr, b.nr], [1, 2]);
    t.eq('ticket: status default backlog', a.status, 'backlog');
    t.eq('ticket: list-felder leer-array', [a.labels, a.checkliste, a.fotos, a.blockiert_von, a.anhaenge], [[], [], [], [], []]);
    const wa = await S.saveTicket({ ...a, anhaenge: [{ id: 'x', name: 'liste.csv', type: 'text/csv', size: 12, data: 'data:text/csv;base64,YQ==' }] });
    t.eq('ticket: anhaenge persistiert', (await S.getTicket(wa.id)).anhaenge.length, 1);
    t.eq('ticket: archiviert default false', wa.archiviert, false);
    await S.saveTicket({ ...wa, archiviert: true });
    t.eq('ticket: archiviert persistiert', (await S.getTicket(wa.id)).archiviert, true);
    await S.saveTicket({ ...(await S.getTicket(wa.id)), archiviert: false });
    t.eq('ticket: archiviert wiederherstellbar', (await S.getTicket(wa.id)).archiviert, false);
    t.eq('ticket: neue felder default', [a.faellig, a.betrag, a.wiederkehr, a.schaetzung_sek, a.team_id, a.kategorie], ['', null, '', null, null, '']);
    // Update erhält nr/created_at, ändert NICHT status (nur moveTicket)
    const upd = await S.saveTicket({ ...a, status: 'erledigt', titel: 'A2' });
    t.eq('ticket: saveTicket ändert status nicht (C1)', upd.status, 'backlog');
    t.eq('ticket: titel aktualisiert', upd.titel, 'A2');
    t.eq('ticket: nr leerstring → erhalten (M2)', (await S.saveTicket({ ...a, nr: '' })).nr, 1);
    // getTicket null-safe
    const raw = JSON.parse(mem.get('ticketsystem_v1')); raw.tickets.unshift(null); mem.set('ticketsystem_v1', JSON.stringify(raw));
    await t.noThrow('ticket: getTicket überlebt null-Element (C2)', async () => { await S.getTicket(a.id); });
    // unbekannter Status normalisiert
    await S.importAll({ tickets: [{ id: 'z', projekt_id: p.id, titel: 'Z', status: 'FANTASIE' }] });
    t.eq('ticket: unbekannter status → backlog', (await S.getTicket('z')).status, 'backlog'); }

  // --- moveTicket: Transition, Zeitstempel, Reopen, NaN-Guard ---
  reset();
  { const p = await proj();
    const x = await S.saveTicket({ projekt_id: p.id, titel: 'X' });
    await S.moveTicket(x.id, { status: 'in_arbeit' });
    let ex = await S.exportAll();
    t.eq('move: 1 Transition', ex.transitions.filter(tr => tr.ticket_id === x.id).length, 1);
    t.ok('move: started_at gesetzt', (await S.getTicket(x.id)).started_at != null);
    await S.moveTicket(x.id, { status: 'erledigt' });
    t.ok('move: completed_at gesetzt', (await S.getTicket(x.id)).completed_at != null);
    await S.moveTicket(x.id, { status: 'todo' });
    t.ok('move: reopen setzt completed_at zurück', (await S.getTicket(x.id)).completed_at == null);
    await S.moveTicket(x.id, { status: 'todo' });   // no-op (gleicher Status)
    ex = await S.exportAll();
    t.eq('move: kein no-op-Transition', ex.transitions.filter(tr => tr.ticket_id === x.id).length, 3);
    const m = await S.moveTicket(x.id, { reihenfolge: NaN });
    t.ok('move: NaN-reihenfolge ignoriert (N1)', Number.isFinite(m.reihenfolge)); }

  // --- moveTicket: wiederkehrendes Ticket spawnt Folgeticket (F.3) ---
  reset();
  { const p = await proj();
    const r = await S.saveTicket({ projekt_id: p.id, titel: 'Wartung', wiederkehr: 'monatlich', faellig: '2026-01-15', checkliste: [{ id: 'c', text: 's', erledigt: true }] });
    const before = (await S.listTickets()).length;
    await S.moveTicket(r.id, { status: 'erledigt' });
    const all = await S.listTickets();
    t.eq('wiederkehr: Folgeticket angelegt', all.length, before + 1);
    const next = all.find(z => z.id !== r.id && z.titel === 'Wartung');
    t.eq('wiederkehr: Folge backlog + fällig +1M', [next.status, next.faellig], ['backlog', '2026-02-15']);
    t.eq('wiederkehr: Folge checkliste zurückgesetzt', next.checkliste[0].erledigt, false);
    t.eq('wiederkehr: Folge ohne completed/started', [next.completed_at, next.started_at], [null, null]); }

  // --- Kommentare / Worklog ---
  reset();
  { const p = await proj(); const x = await S.saveTicket({ projekt_id: p.id, titel: 'X' });
    await S.addKommentar(x.id, { text: 'Hallo' });
    t.eq('kommentar: gelistet', (await S.listKommentare(x.id)).length, 1);
    await t.throws('kommentar: leer abgewiesen', async () => S.addKommentar(x.id, { text: '  ' }));
    const w = await S.addWorklog(x.id, { sekunden: 3600 });
    t.eq('worklog: gebucht', w.sekunden, 3600);
    await t.throws('worklog: Infinity abgewiesen (M1)', async () => S.addWorklog(x.id, { sekunden: Infinity }));
    await t.throws('worklog: NaN abgewiesen', async () => S.addWorklog(x.id, { sekunden: NaN })); }

  // --- Sprints ---
  reset();
  { const p = await proj();
    const s1 = await S.saveSprint({ projekt_id: p.id, name: 'S1', status: 'aktiv' });
    const s2 = await S.saveSprint({ projekt_id: p.id, name: 'S2', status: 'aktiv' });
    const list = await S.listSprints(p.id);
    t.eq('sprint: max 1 aktiv/Projekt', list.filter(s => s.status === 'aktiv').length, 1);
    const x = await S.saveTicket({ projekt_id: p.id, titel: 'X' });
    await S.moveTicket(x.id, { sprint_id: s2.id });
    await S.deleteSprint(s2.id);
    t.ok('sprint: delete gibt Ticket frei', (await S.getTicket(x.id)).sprint_id == null); }

  // --- Kunden ---
  reset();
  { const k = await S.saveKunde({ kunde: 'Firma', gespraeche: [{ datum: '2026-01-01', text: 'g' }], todos: [{ text: 't', erledigt: false }] });
    t.ok('kunde: nr automatisch', !!k.nr);
    t.eq('kunde: ampel default leer', k.ampel, '');
    const ka = await S.saveKunde({ kunde: 'Ampelkunde', ampel: 'rot' });
    t.eq('kunde: ampel persistiert', (await S.getKunde(ka.id)).ampel, 'rot');
    t.ok('kunde: gespraech-id vergeben', !!k.gespraeche[0].id);
    const u = await S.saveKunde({ ...k, nr: '' });
    t.eq('kunde: nr leerstring → erhalten', u.nr, k.nr);
    const p = await proj(); const x = await S.saveTicket({ projekt_id: p.id, titel: 'X', kunde_id: k.id });
    await S.deleteKunde(k.id);
    t.ok('kunde: delete löst Ticket-Verknüpfung', (await S.getTicket(x.id)).kunde_id == null);
    await t.noThrow('kunde: getKunde null-safe (C2)', async () => { const raw = JSON.parse(mem.get('ticketsystem_v1')); raw.kunden = [null]; mem.set('ticketsystem_v1', JSON.stringify(raw)); await S.getKunde('x'); }); }

  // --- Teams + Personen-Mitgliedschaft ---
  reset();
  { const tech = await S.saveTeam({ name: 'Technik', bereiche: ['Datenbank', 'Netzwerk', ''] });
    t.eq('team: leere bereiche gefiltert', tech.bereiche, ['Datenbank', 'Netzwerk']);
    t.eq('team: kundenzugriff default false', tech.kundenzugriff, false);
    const csT = await S.saveTeam({ name: 'CS-Team', kundenzugriff: true });
    t.eq('team: kundenzugriff persistiert', (await S.listTeams()).find(x => x.id === csT.id).kundenzugriff, true);
    const per = await S.savePerson({ name: 'P', teams: [tech.id] });
    t.eq('person: mitgliedschaft', per.teams, [tech.id]);
    const p = await proj(); const x = await S.saveTicket({ projekt_id: p.id, titel: 'X', team_id: tech.id, kategorie: 'Datenbank' });
    await S.deleteTeam(tech.id);
    t.ok('team: delete räumt ticket team_id/kategorie', (await S.getTicket(x.id)).team_id == null && (await S.getTicket(x.id)).kategorie === '');
    t.ok('team: delete entfernt mitgliedschaft', !(await S.listPersonen()).find(z => z.id === per.id).teams.includes(tech.id)); }

  // --- Vorlagen ---
  reset();
  { const v = await S.saveVorlage({ name: 'Onboarding', vorlage: { typ: 'aufgabe', checkliste: [{ text: 's' }] } });
    t.ok('vorlage: angelegt', !!v.id && (await S.listVorlagen()).length === 1);
    await S.deleteVorlage(v.id);
    t.eq('vorlage: gelöscht', (await S.listVorlagen()).length, 0); }

  // --- Export / Import: Roundtrip, Merge, Korrupt-Filter, nr-Nachvergabe ---
  reset();
  { const p = await proj();
    await S.saveTicket({ projekt_id: p.id, titel: 'Bestand' });
    await S.importAll({ kunden: [{ id: 'k', kunde: 'K', nr: '1' }] });   // nur-Kunden-Merge
    t.ok('import: Merge lässt Tickets stehen', (await S.listTickets()).length === 1 && (await S.listKunden()).length === 1);
    await t.noThrow('import: überlebt null/string-Element (C3)', async () =>
      S.importAll({ tickets: [{ id: 'g', projekt_id: p.id, titel: 'G' }, null, 'müll'] }));
    t.ok('import: nr nachvergeben (M4)', (await S.listTickets()).every(z => z.nr != null && z.nr !== ''));
    const ex = await S.exportAll();
    t.ok('export: alle Sammlungen vorhanden', ['projekte', 'tickets', 'transitions', 'worklogs', 'kommentare', 'sprints', 'kunden', 'personen', 'teams', 'vorlagen'].every(c => Array.isArray(ex[c]))); }

  return { name: 'store', ...t.result() };
}
