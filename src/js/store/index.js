// Store-Fassade: wählt die Implementierung anhand config.STORE und re-exportiert
// den Store-Vertrag. app.js importiert NUR aus dieser Datei — niemals direkt
// localStorage oder ein Backend.
//
// Vertrag (alle async, außer isDemo/setDemo):
//   listProjekte()                 -> Promise<Projekt[]>
//   saveProjekt(p)                 -> Promise<Projekt>
//   listTickets(projekt_id?)       -> Promise<Ticket[]>
//   getTicket(id)                  -> Promise<Ticket | null>
//   saveTicket(t)                  -> Promise<Ticket>
//   deleteTicket(id)               -> Promise<void>
//   moveTicket(id, {status?,…})    -> Promise<Ticket>           (schreibt status_transition)
//   listKommentare(ticket_id)      -> Promise<Kommentar[]>      (chronologisch)
//   addKommentar(ticket_id, k)     -> Promise<Kommentar>
//   listSprints(projekt_id?)       -> Promise<Sprint[]>
//   saveSprint(s)                  -> Promise<Sprint>           (max. 1 aktiver/Projekt)
//   deleteSprint(id)               -> Promise<void>             (gibt Tickets frei)
//   listWorklogs(ticket_id)        -> Promise<Worklog[]>        (chronologisch)
//   addWorklog(ticket_id, w)       -> Promise<Worklog>
//   listKunden()/getKunde(id)      -> Kunde[] / Kunde|null      (integriertes Kunden-Modul)
//   saveKunde(k)/deleteKunde(id)   -> Kunde / void              (delete löst Ticket-Verknüpfung)
//   listPersonen()                 -> Person[]                  (Team/Personen; Vorstufe Accounts)
//   savePerson(p)/deletePerson(id) -> Person / void             (Zuweisung via zustaendig-Combobox)
//   listTeams()                    -> Team[]                     (Gruppen mit Bereichen; Routing)
//   saveTeam(t)/deleteTeam(id)     -> Team / void               (delete räumt team_id/kategorie + Mitgliedschaft)
//   exportAll()                    -> Promise<{…}>
//   importAll(data)                -> Promise<void>
//   loadDemo()/clearAll()          -> Promise<void>             (ersetzt bzw. leert den GESAMTEN Bestand)
//   isDemo()/setDemo(bool)         -> boolean / void            (Merker „hier liegen Beispieldaten")
//
// Ein Server-Backend käme als eigene Datei dazu, die denselben Vertrag erfüllt.
// app.js und kunden.js blieben dabei unverändert.

import { STORE } from '../config.js';

if (STORE !== 'local') {
  throw new Error(`Unbekannter STORE "${STORE}" — derzeit ist nur 'local' verdrahtet.`);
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
  loadDemo,
  clearAll,
  isDemo,
  setDemo,
} from './localStore.js';

export { DEMO_VOLL, DEMO_ANSICHTEN } from './demoData.js';
