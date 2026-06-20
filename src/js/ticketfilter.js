// Reine Such-/Filter-/Sortierlogik — bewusst OHNE DOM-Bezug, damit sie unabhängig
// (Node) testbar ist und app.js sie nur noch rendert.

import { PRIO, STATUS_ORDER, STATUS_DONE } from './schema.js';

// Anzeige-Schlüssel eines Tickets, z. B. „WEB-12" (Projekt-key + laufende nr).
export function ticketKey(t, projMap) {
  const p = projMap[t.projekt_id];
  return `${p ? p.key : '?'}-${t.nr ?? '?'}`;
}

// Filtert Tickets nach { q, status, zust, label, typ, prio, kunde, sprint, faellig, today }.
// Leere Filterwerte = „alle". sprint='__none__' = ohne Sprint. faellig ∈ overdue|has|none
// (overdue braucht f.today = YYYY-MM-DD). Suche (q) ist case-insensitiv über key-nr, Titel,
// Beschreibung, Zuständig, Labels.
export function filterTickets(tickets, projMap, f = {}) {
  const q = (f.q || '').trim().toLowerCase();
  const today = f.today || '';
  return tickets.filter(t => {
    if (f.status && t.status !== f.status) return false;
    if (f.zust && t.zustaendig !== f.zust) return false;
    if (f.label && !(t.labels || []).includes(f.label)) return false;
    if (f.typ && t.typ !== f.typ) return false;
    if (f.prio && t.prioritaet !== f.prio) return false;
    if (f.kunde && t.kunde_id !== f.kunde) return false;
    if (f.sprint) {
      if (f.sprint === '__none__') { if (t.sprint_id) return false; }
      else if (t.sprint_id !== f.sprint) return false;
    }
    if (f.faellig) {
      const has = !!t.faellig;
      if (f.faellig === 'has' && !has) return false;
      if (f.faellig === 'none' && has) return false;
      if (f.faellig === 'overdue' && !(has && today && t.faellig < today && t.status !== STATUS_DONE)) return false;
    }
    if (q) {
      const hay = [
        ticketKey(t, projMap), t.titel, t.beschreibung, t.zustaendig, ...(t.labels || []),
      ].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

// Stabile Sortierung nach key-nr (Projekt-key, dann nr numerisch: WEB-2 vor WEB-10).
export function sortByKey(tickets, projMap) {
  return [...tickets].sort((a, b) =>
    ticketKey(a, projMap).localeCompare(ticketKey(b, projMap), undefined, { numeric: true }));
}

// Flexible Sortierung (Backlog): key ∈ {prio, status, key, titel}, dir ∈ {asc, desc}.
// Tie-Break immer nach nr. Kopiert das Array (Original unverändert).
export function sortTickets(tickets, projMap, key = 'prio', dir = 'asc') {
  const sign = dir === 'desc' ? -1 : 1;
  const cmp = {
    prio:   (a, b) => (PRIO[a.prioritaet]?.rank ?? 99) - (PRIO[b.prioritaet]?.rank ?? 99),
    status: (a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status),
    titel:  (a, b) => (a.titel || '').localeCompare(b.titel || ''),
    key:    (a, b) => ticketKey(a, projMap).localeCompare(ticketKey(b, projMap), undefined, { numeric: true }),
  }[key] || (() => 0);
  return [...tickets].sort((a, b) => sign * cmp(a, b) || ((a.nr || 0) - (b.nr || 0)));
}
