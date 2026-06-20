// Store-Fassade: wählt die Implementierung anhand config.STORE und re-exportiert
// den Store-Vertrag. app.js importiert NUR aus dieser Datei — niemals direkt
// localStorage oder ein Backend.
//
// Vertrag (alle async, spec.md). In Klammern: ab welchem Meilenstein verdrahtet.
//   listProjekte()                 -> Promise<Projekt[]>        (M1.1)
//   saveProjekt(p)                 -> Promise<Projekt>          (M1.1)
//   listTickets(projekt_id?)       -> Promise<Ticket[]>         (M1.1)
//   getTicket(id)                  -> Promise<Ticket | null>    (M1.1)
//   saveTicket(t)                  -> Promise<Ticket>           (M1.1)
//   deleteTicket(id)               -> Promise<void>             (M1.1)
//   moveTicket(id, {status?,…})    -> Promise<Ticket>           (M1.2, schreibt status_transition)
//   listKommentare(ticket_id)      -> Promise<Kommentar[]>      (M2.2, chronologisch)
//   addKommentar(ticket_id, k)     -> Promise<Kommentar>        (M2.2)
//   listSprints(projekt_id?)       -> Promise<Sprint[]>         (M4.2)
//   saveSprint(s)                  -> Promise<Sprint>           (M4.2, max. 1 aktiver/Projekt)
//   deleteSprint(id)               -> Promise<void>             (M4.2, gibt Tickets frei)
//   listWorklogs(ticket_id)        -> Promise<Worklog[]>        (M5.1, chronologisch)
//   addWorklog(ticket_id, w)       -> Promise<Worklog>          (M5.1)
//   listKunden()/getKunde(id)      -> Kunde[] / Kunde|null      (M6.1, integriertes Kunden-Modul)
//   saveKunde(k)/deleteKunde(id)   -> Kunde / void              (M6.1; delete löst Ticket-Verknüpfung)
//   listPersonen()                 -> Person[]                  (Team/Personen; Vorstufe Accounts)
//   savePerson(p)/deletePerson(id) -> Person / void             (Zuweisung via zustaendig-Combobox)
//   listTeams()                    -> Team[]                     (Gruppen mit Bereichen; Routing C)
//   saveTeam(t)/deleteTeam(id)     -> Team / void               (delete räumt team_id/kategorie + Mitgliedschaft)
//   exportAll()                    -> Promise<{…}>              (M1.1)
//   importAll(data)                -> Promise<void>             (M1.1)
//
// Phase 2: einen Branch für 'pocketbase' ergänzen, der aus './pocketbaseStore.js'
// re-exportiert (PocketBase: SQLite+Auth+Realtime+REST, on-prem). app.js bleibt unverändert.

import { STORE } from '../config.js';

if (STORE !== 'local') {
  throw new Error(`Unbekannter STORE "${STORE}" — in Phase 1 ist nur 'local' verdrahtet.`);
}

export {
  listProjekte,
  saveProjekt,
  listTickets,
  getTicket,
  saveTicket,
  deleteTicket,
  moveTicket,
  listKommentare,
  addKommentar,
  listWorklogs,
  addWorklog,
  listSprints,
  saveSprint,
  deleteSprint,
  listKunden,
  getKunde,
  saveKunde,
  deleteKunde,
  listPersonen,
  savePerson,
  deletePerson,
  listTeams,
  saveTeam,
  deleteTeam,
  listVorlagen,
  saveVorlage,
  deleteVorlage,
  exportAll,
  importAll,
} from './localStore.js';
