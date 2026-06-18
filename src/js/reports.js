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
