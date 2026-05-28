// UI: Rendering und Events. Kennt NUR die Store-Fassade — nie direkt localStorage/Supabase.
import * as store from './store/index.js';

async function init() {
  const kunden = await store.listKunden();
  const root = document.getElementById('app');
  root.textContent = `Kundenverwaltung läuft. ${kunden.length} Kunden geladen.`;
}

init();
