// Logik-Tests für DOM-freie Module: ticketfilter.js + reports.js.
// ERWEITERN: neue Filter/Report-Metriken hier mit fixen Datensätzen absichern.

import { suite } from './_assert.mjs';

export async function run() {
  const t = suite();
  const { filterTickets, sortByKey, sortTickets, ticketKey } = await import('../src/js/ticketfilter.js');
  const { computeReport, leadTimeMs, cycleTimeMs, txOf, segments, computeKundenAufwand, computeAuslastung, computeBurndown } = await import('../src/js/reports.js');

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

  // --- Aufwand je Kunde ---
  const KT = [
    { id: 'x1', kunde_id: 'k1', status: 'todo' },
    { id: 'x2', kunde_id: 'k1', status: 'erledigt' },
    { id: 'x3', kunde_id: 'k2', status: 'in_arbeit' },
    { id: 'x4', kunde_id: null, status: 'todo' },              // ohne Kunde → ignoriert
    { id: 'x5', kunde_id: 'weg', status: 'todo' },             // unbekannter Kunde → ignoriert
  ];
  const WL = [
    { ticket_id: 'x1', sekunden: 3600 }, { ticket_id: 'x2', sekunden: 1800 },
    { ticket_id: 'x3', sekunden: 900 }, { ticket_id: 'zz', sekunden: 999 },
  ];
  const KU = [{ id: 'k1', kunde: 'Alpha' }, { id: 'k2', kunde: 'Beta' }, { id: 'k3', kunde: 'Leer' }];
  const ka = computeKundenAufwand(KT, WL, KU);
  t.eq('kundenaufwand: nur Kunden mit Tickets', ka.map(r => r.kunde), ['Alpha', 'Beta']);
  t.eq('kundenaufwand: Zeit summiert + sortiert', [ka[0].sekunden, ka[1].sekunden], [5400, 900]);
  t.eq('kundenaufwand: offen/gesamt', [ka[0].offen, ka[0].gesamt], [1, 2]);
  t.eq('kundenaufwand: leer → []', computeKundenAufwand([], [], []).length, 0);

  // --- Auslastung ---
  const AU = computeAuslastung([
    { zustaendig: 'B', status: 'todo' }, { zustaendig: 'A', status: 'todo' },
    { zustaendig: 'A', status: 'in_arbeit' }, { zustaendig: 'A', status: 'erledigt' },
    { zustaendig: '', status: 'todo' }, { zustaendig: 'C', status: 'todo', archiviert: true },
  ]);
  t.eq('auslastung: sortiert, erledigt/archiviert raus', AU.map(r => `${r.name}:${r.offen}`), ['A:2', 'B:1', '(niemand):1']);

  // --- Burndown ---
  const spr = { id: 's9', name: 'S9', start: '2026-01-01', ende: '2026-01-05' };
  const BT = [
    { id: 'b1', sprint_id: 's9', status: 'erledigt' },
    { id: 'b2', sprint_id: 's9', status: 'in_arbeit' },
    { id: 'b3', sprint_id: 'anders', status: 'todo' },
  ];
  const BTR = [
    { ticket_id: 'b1', feld: 'status', von: 'backlog', nach: 'in_arbeit', at: '2026-01-02T10:00:00Z' },
    { ticket_id: 'b1', feld: 'status', von: 'in_arbeit', nach: 'erledigt', at: '2026-01-03T10:00:00Z' },
  ];
  const bd = computeBurndown(spr, BT, BTR, '2026-01-04');
  t.eq('burndown: 5 Tage, total 2', [bd.days.length, bd.total], [5, 2]);
  t.eq('burndown: Ideallinie total→0', [bd.days[0].ideal, bd.days[4].ideal], [2, 0]);
  t.eq('burndown: Rest fällt nach Erledigung (Tag1=2, Tag3=1)', [bd.days[0].rest, bd.days[2].rest], [2, 1]);
  t.eq('burndown: Zukunftstage rest=null', bd.days[4].rest, null);
  t.eq('burndown: ohne Start → null', computeBurndown({ id: 'x' }, BT, BTR, '2026-01-04'), null);
  t.eq('burndown: ohne Sprint-Tickets → null', computeBurndown(spr, [], [], '2026-01-04'), null);

  return { name: 'logic', ...t.result() };
}
