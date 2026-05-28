// Store-Fassade: wählt die Implementierung anhand config.STORE und re-exportiert
// den Store-Vertrag. app.js importiert NUR aus dieser Datei — niemals direkt
// localStorage oder Supabase.
//
// Vertrag (alle async):
//   listKunden()      -> Promise<Kunde[]>
//   getKunde(id)      -> Promise<Kunde | null>
//   saveKunde(kunde)  -> Promise<Kunde>
//   deleteKunde(id)   -> Promise<void>
//   exportAll()       -> Promise<{kunden: Kunde[]}>
//   importAll(data)   -> Promise<void>
//
// Phase 4: einen Branch für 'supabase' ergänzen, der aus './supabaseStore.js'
// re-exportiert. app.js bleibt dabei unverändert.

import { STORE } from '../config.js';

if (STORE !== 'local') {
  throw new Error(`Unbekannter STORE "${STORE}" — in Phase 1 ist nur 'local' verdrahtet.`);
}

export {
  listKunden,
  getKunde,
  saveKunde,
  deleteKunde,
  exportAll,
  importAll,
} from './localStore.js';
