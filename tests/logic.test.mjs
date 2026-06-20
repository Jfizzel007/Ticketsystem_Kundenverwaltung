// Logik-Tests für DOM-freie Module: ticketfilter.js + reports.js.
// ERWEITERN: neue Filter/Report-Metriken hier mit fixen Datensätzen absichern.

import { suite } from './_assert.mjs';

export async function run() {
  const t = suite();
  const { filterTickets, sortByKey, sortTickets, ticketKey } = await import('../src/js/ticketfilter.js');
  const { computeReport, leadTimeMs, cycleTimeMs, txOf, segments } = await import('../src/js/reports.js');

  // --- ticketfilter ---
  const T = [
    { id: 'a', typ: 'bug', prioritaet: 'hoch', status: 'todo', zustaendig: 'X', labels: ['auth'], kunde_id: 'k1', sprint_id: 's1', faellig: '2020-01-01', nr: 1, projekt_id: 'p' },
    { id: 'b', typ: 'aufgabe', prioritaet: 'mittel', status: 'erledigt', zustaendig: 'Y', labels: [], kunde_id: null, sprint_id: null, faellig: '2020-01-01', nr: 2, projekt_id: 'p' },
    { id: 'c', typ: 'bug', prioritaet: 'niedrig', status: 'todo', zustaendig: 'X', labels: ['shop'], kunde_id: 'k2', sprint_id: 's1', faellig: '', nr: 10, projekt_id: 'p' },
  ];
  const pm = { p: { key: 'WEB' } };
  const ids = f => filterTickets(T, pm, f).map(x => x.id).join(',');
  const today = '2026-06-20';
  t.eq('filter: typ', ids({ typ: 'bug' }), 'a,c');
  t.eq('filter: prio', ids({ prio: 'hoch' }), 'a');
  t.eq('filter: zust', ids({ zust: 'X' }), 'a,c');
  t.eq('filter: label', ids({ label: 'shop' }), 'c');
  t.eq('filter: kunde', ids({ kunde: 'k2' }), 'c');
  t.eq('filter: sprint konkret', ids({ sprint: 's1' }), 'a,c');
  t.eq('filter: sprint ohne', ids({ sprint: '__none__' }), 'b');
  t.eq('filter: status', ids({ status: 'todo' }), 'a,c');
  t.eq('filter: faellig overdue', ids({ faellig: 'overdue', today }), 'a');     // b ist erledigt → nicht overdue
  t.eq('filter: faellig has', ids({ faellig: 'has', today }), 'a,b');
  t.eq('filter: faellig none', ids({ faellig: 'none', today }), 'c');
  t.eq('filter: q (suche)', ids({ q: 'shop' }), 'c');
  t.eq('filter: kombiniert', ids({ typ: 'bug', status: 'todo', prio: 'niedrig' }), 'c');
  t.eq('filter: leer = alle', ids({}), 'a,b,c');
  t.eq('ticketKey', ticketKey(T[0], pm), 'WEB-1');
  t.eq('ticketKey: fehlende nr → ?', ticketKey({ projekt_id: 'p' }, pm), 'WEB-?');
  t.eq('sortByKey: numerisch (WEB-2 vor WEB-10)', sortByKey(T, pm).map(x => x.id), ['a', 'b', 'c']);
  t.eq('sortTickets: prio asc', sortTickets(T, pm, 'prio', 'asc').map(x => x.id), ['a', 'b', 'c']);

  // --- reports (fixe Zeitstempel) ---
  const D = iso => new Date(iso).toISOString();
  const done = {
    id: 't1', status: 'erledigt', created_at: D('2026-01-01T00:00:00Z'),
    started_at: D('2026-01-02T00:00:00Z'), completed_at: D('2026-01-05T00:00:00Z'),
  };
  const trs = [
    { ticket_id: 't1', von: 'backlog', nach: 'todo', at: D('2026-01-01T12:00:00Z') },
    { ticket_id: 't1', von: 'todo', nach: 'in_arbeit', at: D('2026-01-02T00:00:00Z') },
    { ticket_id: 't1', von: 'in_arbeit', nach: 'erledigt', at: D('2026-01-05T00:00:00Z') },
  ];
  const DAY = 864e5;
  t.eq('reports: cycleTime = 3 Tage', cycleTimeMs(done), 3 * DAY);
  t.eq('reports: leadTime ab Backlog-Verlassen', leadTimeMs(done, txOf(trs, 't1')), 3.5 * DAY);
  t.ok('reports: cycleTime null ohne completed', cycleTimeMs({ started_at: D('2026-01-02T00:00:00Z'), completed_at: null }) === null);
  const open = { id: 't2', status: 'in_arbeit', created_at: D('2026-01-01T00:00:00Z'), started_at: null, completed_at: null };
  const rep = computeReport([done, open], trs);
  t.eq('reports: doneN', rep.doneN, 1);
  t.eq('reports: wip (offene)', rep.wip, 1);
  t.eq('reports: leadN/cycleN', [rep.leadN, rep.cycleN], [1, 1]);
  t.ok('reports: statusAvg todo vorhanden', rep.statusAvgMs.todo > 0);
  t.eq('reports: leere Eingabe → keine Crashes', computeReport([], []).doneN, 0);
  t.ok('reports: segments offenes letztes Segment to=null', segments(open, []).slice(-1)[0].to === null);

  return { name: 'logic', ...t.result() };
}
