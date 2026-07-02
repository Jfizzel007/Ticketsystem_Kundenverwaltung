// Flow-Metriken — bewusst OHNE DOM-Bezug, damit sie unabhängig (Node) testbar sind
// und app.js sie nur noch darstellt. Alle Dauern in Millisekunden (Caller formatiert).
// Basis: das Append-only status_transition-Log (M1.2) + Ticket-Zeitstempel.

// Statuswerte, die als „in Arbeit / offen" zählen (nicht Backlog, nicht erledigt).
export const WORK_STATUS = ['todo', 'in_arbeit', 'blockiert', 'review'];

const ms = iso => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
};

// Transitions eines Tickets, chronologisch (älteste zuerst).
export function txOf(transitions, ticket_id) {
  return transitions
    .filter(x => x.ticket_id === ticket_id)
    .sort((a, b) => (a.at || '').localeCompare(b.at || ''));
}

// Status-Segmente eines Tickets: [{status, from, to|null}], inkl. Initialsegment ab
// created_at; das letzte (laufende) Segment hat to=null (offen).
export function segments(ticket, trs) {
  const created = ms(ticket.created_at);
  const segs = [];
  let status = trs.length ? trs[0].von : ticket.status;
  let from = created;
  for (const t of trs) {
    const at = ms(t.at);
    if (from != null && at != null) segs.push({ status, from, to: at });
    status = t.nach;
    from = at;
  }
  if (from != null) segs.push({ status, from, to: null });
  return segs;
}

// Cycle Time = started_at → completed_at.
export function cycleTimeMs(ticket) {
  const s = ms(ticket.started_at), c = ms(ticket.completed_at);
  return (s != null && c != null && c >= s) ? c - s : null;
}

// Lead Time = Verlassen des Backlogs (erste Transition mit von='backlog') → completed_at.
// Fallback-Start: created_at, falls das Ticket nie im Backlog war.
export function leadTimeMs(ticket, trs) {
  const c = ms(ticket.completed_at);
  if (c == null) return null;
  const leave = trs.find(t => t.von === 'backlog');
  const start = leave ? ms(leave.at) : ms(ticket.created_at);
  return (start != null && c >= start) ? c - start : null;
}

// Aggregierter Report über alle Tickets.
//  wip               : aktuell offene Tickets (Status ∈ WORK_STATUS)
//  doneN             : Anzahl erledigter Tickets
//  leadAvgMs/leadN   : Ø Lead Time über erledigte Tickets
//  cycleAvgMs/cycleN : Ø Cycle Time über Tickets mit started+completed
//  statusAvgMs/statusN: Ø Verweildauer je Status über ABGESCHLOSSENE Segmente
export function computeReport(tickets, transitions, opts = {}) {
  const work = opts.workStatus || WORK_STATUS;
  let leadSum = 0, leadN = 0, cycleSum = 0, cycleN = 0, doneN = 0;
  const statusTotal = {}, statusN = {};
  for (const t of tickets) {
    const trs = txOf(transitions, t.id);
    const lt = leadTimeMs(t, trs); if (lt != null) { leadSum += lt; leadN++; }
    const ct = cycleTimeMs(t);     if (ct != null) { cycleSum += ct; cycleN++; }
    if (t.status === 'erledigt') doneN++;
    for (const seg of segments(t, trs)) {
      if (seg.to == null) continue;   // offenes Segment zählt nicht zur Ø-Verweildauer
      statusTotal[seg.status] = (statusTotal[seg.status] || 0) + (seg.to - seg.from);
      statusN[seg.status] = (statusN[seg.status] || 0) + 1;
    }
  }
  const statusAvgMs = {};
  for (const k of Object.keys(statusTotal)) statusAvgMs[k] = statusTotal[k] / statusN[k];
  return {
    wip: tickets.filter(t => work.includes(t.status)).length,
    doneN,
    leadAvgMs: leadN ? leadSum / leadN : null, leadN,
    cycleAvgMs: cycleN ? cycleSum / cycleN : null, cycleN,
    statusAvgMs, statusN,
  };
}

// --- Aufwand je Kunde (POC-Modell: Zeit ist die relevante Größe, kein Betrag) --
// Liefert je Kunde: offene/gesamte Tickets + gebuchte Sekunden, absteigend nach Zeit.
export function computeKundenAufwand(tickets, worklogs, kunden) {
  const wlByTicket = new Map();
  for (const w of worklogs || []) {
    if (!w || !w.ticket_id) continue;
    wlByTicket.set(w.ticket_id, (wlByTicket.get(w.ticket_id) || 0) + (Number(w.sekunden) || 0));
  }
  const byId = new Map((kunden || []).filter(k => k && k.id)
    .map(k => [k.id, { kunde: k.kunde || '(ohne Name)', offen: 0, gesamt: 0, sekunden: 0 }]));
  for (const t of tickets || []) {
    if (!t || !t.kunde_id || !byId.has(t.kunde_id)) continue;
    const r = byId.get(t.kunde_id);
    r.gesamt++;
    if (t.status !== 'erledigt') r.offen++;
    r.sekunden += wlByTicket.get(t.id) || 0;
  }
  return [...byId.values()].filter(r => r.gesamt > 0)
    .sort((a, b) => b.sekunden - a.sekunden || b.gesamt - a.gesamt || a.kunde.localeCompare(b.kunde, 'de'));
}

// --- Auslastung: offene Tickets je zuständiger Person ------------------------
export function computeAuslastung(tickets) {
  const by = new Map();
  for (const t of tickets || []) {
    if (!t || t.status === 'erledigt' || t.archiviert) continue;
    const who = (t.zustaendig || '').trim() || '(niemand)';
    by.set(who, (by.get(who) || 0) + 1);
  }
  return [...by.entries()].map(([name, offen]) => ({ name, offen }))
    .sort((a, b) => b.offen - a.offen
      || ((a.name === '(niemand)') - (b.name === '(niemand)'))   // „(niemand)" bei Gleichstand hinten
      || a.name.localeCompare(b.name, 'de'));
}

// --- Burndown des aktiven Sprints ---------------------------------------------
// Rekonstruiert je Sprint-Tag die offenen Tickets aus dem status_transition-Log.
// Rückgabe: { total, days: [{tag, rest|null (Zukunft), ideal}] } oder null.
const addDaysIso = (iso, n) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);   // UTC → keine TZ-Sprünge
};
export function computeBurndown(sprint, tickets, transitions, todayIso) {
  if (!sprint || !sprint.start) return null;
  const start = String(sprint.start).slice(0, 10);
  const ende = String(sprint.ende || todayIso).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || ende < start) return null;
  const inSprint = (tickets || []).filter(t => t && t.sprint_id === sprint.id);
  if (!inSprint.length) return null;
  const today = String(todayIso).slice(0, 10);
  const restAm = endOfDay => {
    let rest = 0;
    for (const t of inSprint) {
      const l = txOf(transitions || [], t.id);
      let st = l.length ? (l[0].von || 'backlog') : t.status;
      for (const tr of l) { if ((tr.at || '') <= endOfDay) st = tr.nach; else break; }
      if (st !== 'erledigt') rest++;
    }
    return rest;
  };
  const days = [];
  for (let i = 0; i < 120; i++) {                       // Sicherheitskappe
    const tag = addDaysIso(start, i);
    if (tag > ende) break;
    days.push({ tag, rest: tag <= today ? restAm(tag + 'T23:59:59') : null });
  }
  const total = inSprint.length, n = days.length;
  days.forEach((x, i) => { x.ideal = n > 1 ? total * (1 - i / (n - 1)) : 0; });
  return { total, days };
}
