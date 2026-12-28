// Demo-Tests: Der Beispielbestand soll zeigen, was sich alles eintragen lässt. Hier wird
// geprüft, dass wirklich JEDES Feld und JEDE Auswahlmöglichkeit vorkommt, dass alle
// Verweise stimmen und dass nur reservierte Mail-Adressen und Telefonnummern drinstehen.
// Neues Feld oder neuer Auswahlwert → dieser Test wird rot, bis die Demo ihn zeigt.

import { suite, installLocalStorage } from './_assert.mjs';
import { STATUS, PRIO, TYP } from '../src/js/schema.js';
import * as KS from '../src/js/kundeschema.js';

const leer = v => v == null || v === '' || (Array.isArray(v) && !v.length);
const text = dataUrl => Buffer.from(dataUrl.split(',')[1], 'base64');

export async function run() {
  const t = suite();
  const mem = installLocalStorage();
  const S = await import('../src/js/store/localStore.js');   // evtl. schon durch andere Tests geladen
  const { DEMO_VOLL, DEMO_ANSICHTEN } = await import('../src/js/store/demoData.js');
  mem.clear();
  await S.loadDemo();
  const d = await S.exportAll();
  const heute = (n => { const x = new Date(); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; });

  // --- Die beiden komplett ausgefüllten Beispiele ---
  const key = x => `${(d.projekte.find(p => p.id === x.projekt_id) || {}).key}-${x.nr}`;
  const voll = d.tickets.find(x => key(x) === DEMO_VOLL.ticket);
  t.ok('Beispiel-Ticket vorhanden', !!voll);
  const felder = Object.keys(voll).filter(k => !['completed_at', 'archiviert'].includes(k));   // erst nach dem Erledigen/Archivieren gesetzt
  t.eq('Beispiel-Ticket: kein Feld leer', felder.filter(k => leer(voll[k])), []);
  t.ok('Beispiel-Ticket: Kommentare + gebuchte Zeit', d.kommentare.some(x => x.ticket_id === voll.id) && d.worklogs.some(x => x.ticket_id === voll.id));
  t.ok('Beispiel-Ticket: Checkliste teils erledigt', voll.checkliste.some(c => c.erledigt) && voll.checkliste.some(c => !c.erledigt));
  t.ok('Beispiel-Ticket: Betrag mit Cent', voll.betrag % 1 !== 0);

  const kunde = d.kunden.find(k => k.nr === DEMO_VOLL.kunde);
  t.ok('Beispiel-Kunde vorhanden', !!kunde);
  t.eq('Beispiel-Kunde: kein Feld leer', [...KS.FIELDS, 'ampel', 'gespraeche', 'todos'].filter(k => leer(kunde[k])), []);
  t.eq('Beispiel-Kunde: jeder Kanal einmal', KS.KANAL.map(k => k.id).filter(k => !kunde.gespraeche.some(g => g.kanal === k)), []);
  t.ok('Beispiel-Kunde: Frage mit und ohne Antwort', kunde.gespraeche.some(g => (g.qa || []).some(q => q.antwort) && g.qa.some(q => !q.antwort)));
  t.ok('Beispiel-Kunde: To-dos offen und erledigt', kunde.todos.some(x => x.erledigt) && kunde.todos.some(x => !x.erledigt));

  // --- Jede Auswahlmöglichkeit kommt vor, und nur erlaubte Werte ---
  const deckt = (name, erlaubt, benutzt) => {
    t.eq(`${name}: jeder Wert gezeigt`, erlaubt.filter(v => !benutzt.includes(v)), []);
    t.eq(`${name}: keine unbekannten Werte`, [...new Set(benutzt)].filter(v => !erlaubt.includes(v)), []);
  };
  const ids = arr => arr.map(x => x.id);
  deckt('Ticket-Status', ids(STATUS), d.tickets.map(x => x.status));
  deckt('Ticket-Typ', ids(TYP), d.tickets.map(x => x.typ));
  deckt('Ticket-Priorität', Object.keys(PRIO), d.tickets.map(x => x.prioritaet));
  deckt('Wiederkehr', ['', 'woechentlich', 'monatlich', 'quartalsweise', 'jaehrlich'], d.tickets.map(x => x.wiederkehr));
  deckt('Archiviert', [true, false], d.tickets.map(x => x.archiviert));
  deckt('Sprint-Status', ['geplant', 'aktiv', 'abgeschlossen'], d.sprints.map(x => x.status));
  deckt('Kunden-Status', ids(KS.STATUS), d.kunden.map(x => x.status));
  deckt('Kunden-Ampel', ['', ...ids(KS.AMPEL)], d.kunden.map(x => x.ampel));
  deckt('Software-Instanz', ids(KS.SW), d.kunden.map(x => x.sw));
  deckt('Importer', ids(KS.PROG), d.kunden.map(x => x.importer));
  deckt('Kunden-Priorität', Object.keys(KS.PRIO), d.kunden.map(x => x.prio));
  deckt('Gesprächs-Kanal', ids(KS.KANAL), d.kunden.flatMap(k => k.gespraeche.map(g => g.kanal)));
  t.eq('BPMN: keine unbekannten Werte', d.kunden.map(x => x.bpmn).filter(v => !ids(KS.PROG).includes(v)), []);

  // --- Board, Kalender und Fristen sind belebt ---
  const aktiv = d.sprints.find(s => s.status === 'aktiv');
  t.eq('laufender Sprint: jede Board-Spalte belegt', ids(STATUS).filter(s => !d.tickets.some(x => x.sprint_id === aktiv.id && x.status === s)), []);
  const offen = d.tickets.filter(x => x.status !== 'erledigt' && x.faellig);
  t.ok('Fristen: überfällig, heute und später', offen.some(x => x.faellig < heute(0)) && offen.some(x => x.faellig === heute(0)) && offen.some(x => x.faellig > heute(0)));
  t.ok('laufender Sprint enthält heute', aktiv.start <= heute(0) && aktiv.ende >= heute(0));

  // --- Verweise stimmen ---
  const hat = (arr, id) => arr.some(x => x.id === id);
  t.eq('Verweise am Ticket', d.tickets.filter(x => {
    const tm = d.teams.find(y => y.id === x.team_id), sp = d.sprints.find(y => y.id === x.sprint_id);
    return !hat(d.projekte, x.projekt_id) || (x.team_id && !tm) || (x.kunde_id && !hat(d.kunden, x.kunde_id))
      || (x.sprint_id && (!sp || sp.projekt_id !== x.projekt_id)) || (x.kategorie && !(tm && tm.bereiche.includes(x.kategorie)))
      || (x.zustaendig && !d.personen.some(p => p.name === x.zustaendig)) || x.blockiert_von.some(b => !hat(d.tickets, b) || b === x.id);
  }).map(key), []);
  t.ok('Zeiten/Kommentare/Verlauf hängen an Tickets', [...d.worklogs, ...d.kommentare, ...d.transitions].every(x => hat(d.tickets, x.ticket_id)));
  t.ok('Teams der Personen existieren', d.personen.every(p => p.teams.length && p.teams.every(id => hat(d.teams, id))));
  t.eq('Verantwortliche sind Personen', d.kunden.filter(k => !d.personen.some(p => p.name === k.verantwortlich)).map(k => k.kunde), []);
  t.eq('Ansichten filtern nur nach Status-unabhängigen Feldern', DEMO_ANSICHTEN.filter(v => !v.name || Object.keys(v.filter).some(k => ['kunde', 'sprint'].includes(k))), []);

  // --- Statusverlauf: lückenlos, zeitlich geordnet, nie in der Zukunft ---
  const jetzt = new Date().toISOString();
  t.eq('Statusverlauf je Ticket', d.tickets.filter(x => {
    let von = 'backlog', at = x.created_at;
    for (const tr of d.transitions.filter(y => y.ticket_id === x.id)) {
      if (tr.von !== von || tr.at <= at || tr.at > jetzt) return true;
      von = tr.nach; at = tr.at;
    }
    return von !== x.status || (x.status === 'erledigt') !== !!x.completed_at;
  }).map(key), []);

  // --- Erfunden, aber sicher: keine echte Adresse, keine echte Nummer ---
  const alles = JSON.stringify(d);
  t.eq('Mail-Adressen enden auf .example', (alles.match(/[\w.+-]+@[\w.-]+\.\w+/g) || []).filter(m => !m.endsWith('.example')), []);
  const reserviert = /^\+49 (30 23125|40 66969|89 99998|221 4710|69 90009) \d{3}$/;
  t.eq('Telefonnummern aus reservierten Bereichen', d.kunden.map(k => k.kanal).filter(k => k && !k.includes('@') && !reserviert.test(k)), []);

  // --- Dateien ---
  const dateien = d.tickets.flatMap(x => x.anhaenge);
  t.ok('Anhänge: Größe stimmt', dateien.length >= 3 && dateien.every(a => text(a.data).length === a.size));
  t.ok('Anhänge: PDF ist ein PDF', dateien.filter(a => a.type === 'application/pdf').every(a => { const p = text(a.data).toString('latin1'); return p.startsWith('%PDF-') && p.trimEnd().endsWith('%%EOF') && p.slice(+p.match(/startxref\n(\d+)/)[1]).startsWith('xref'); }));
  t.ok('Fotos sind Bilder', d.tickets.flatMap(x => x.fotos).every(f => f.data.startsWith('data:image/')));
  t.ok('Bestand bleibt klein (< 300 KB)', alles.length < 300_000);

  // --- Laden, leeren, Merker ---
  t.ok('loadDemo setzt den Merker', S.isDemo());
  t.ok('Merker steht nicht im Backup', !alles.includes('ticketsystem_demo'));
  await S.saveTicket({ titel: 'eigenes Ticket' });
  await S.loadDemo();
  t.ok('loadDemo ersetzt den Bestand', !(await S.listTickets()).some(x => x.titel === 'eigenes Ticket'));
  await S.clearAll();
  t.eq('clearAll leert jede Sammlung', Object.entries(await S.exportAll()).filter(([, v]) => v.length).map(([k]) => k), []);
  t.ok('clearAll löscht den Merker, lässt den Key aber stehen (sonst käme die Demo zurück)', !S.isDemo() && mem.get('ticketsystem_v1') != null);
  await S.importAll(d);
  t.eq('Demo übersteht Sichern und Einlesen unverändert', await S.exportAll(), d);

  return { name: 'demo', ...t.result() };
}
