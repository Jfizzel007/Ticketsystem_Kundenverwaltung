// UI-Einstellung: Farb-Theme. Bewusst NICHT über die Store-Fassade — das ist
// eine reine Oberflächen-Präferenz, keine Kundendaten. Eigener localStorage-Key.

const THEME_KEY = 'werkbank_theme';
const SKIN_KEY = 'werkbank_skin';

// Skin = STRUKTUR-Design (Radius/Schatten/Dichte/Typo), orthogonal zur Farbe (Theme).
// id muss zu den [data-skin="..."]-Blöcken in styles.css passen. 'standard' = Basis-CSS.
const SKINS = [
  { id: 'standard', label: 'Standard' },
  { id: 'soft',     label: 'Soft' },
  { id: 'pro',      label: 'Pro' },
  { id: 'darkpro',  label: 'Dark Pro' },
  { id: 'topnav',   label: 'Top-Nav' },
];

// id muss zu den :root[data-theme="..."]-Blöcken in styles.css passen.
// sw = Swatch-Farbe des Wähler-Punkts.
const THEMES = [
  { id: 'standard',  label: 'Standard',       sw: '#25a154' },
  { id: 'hell',      label: 'Hell',           sw: '#5e6ad2' },
  { id: 'blau',      label: 'Blau',           sw: '#2563c7' },
  { id: 'sand',      label: 'Sand',           sw: '#b9742a' },
  { id: 'sunset',    label: 'Sunset',         sw: '#ff6b35' },
  { id: 'dunkel',    label: 'Dunkel',         sw: '#5e6ad2' },
  { id: 'cyberpunk', label: 'Cyberpunk',      sw: '#0abdc6' },
  { id: 'mocha',     label: 'Catppuccin Mocha', sw: '#cba6f7' },
  { id: 'tokyo',     label: 'Tokyo Night',    sw: '#7aa2f7' },
  { id: 'dracula',   label: 'Dracula',        sw: '#bd93f9' },
];

function current() {
  const saved = localStorage.getItem(THEME_KEY);
  // Default beim ersten Start = "hell" (Spec/CLAUDE.md §3: Standard = hell).
  return THEMES.some(t => t.id === saved) ? saved : 'hell';
}

function apply(id) {
  document.documentElement.setAttribute('data-theme', id);
  localStorage.setItem(THEME_KEY, id);
  document.querySelectorAll('.themes .dots button').forEach(b => {
    b.classList.toggle('active', b.dataset.theme === id);
  });
}

export function initThemes() {
  // Gespeichertes Theme sofort setzen (vor dem Rendern der Punkte).
  const active = current();
  document.documentElement.setAttribute('data-theme', active);

  const host = document.getElementById('themes');
  if (!host) return;
  host.innerHTML =
    '<div class="tlabel">Design</div>' +
    '<div class="dots">' +
    THEMES.map(t => `<button data-theme="${t.id}" title="${t.label}" style="--sw:${t.sw}"></button>`).join('') +
    '</div>';
  host.querySelectorAll('.dots button').forEach(b => {
    b.onclick = () => apply(b.dataset.theme);
  });
  apply(active);

  initSkins();
}

// --- Skins (Struktur-Design) ------------------------------------------------
function skinCurrent() {
  const saved = localStorage.getItem(SKIN_KEY);
  return SKINS.some(s => s.id === saved) ? saved : 'standard';
}
function skinApply(id) {
  document.documentElement.setAttribute('data-skin', id);
  localStorage.setItem(SKIN_KEY, id);
  document.querySelectorAll('.skins .skinrow button').forEach(b => {
    b.classList.toggle('active', b.dataset.skin === id);
  });
}
function initSkins() {
  const active = skinCurrent();
  document.documentElement.setAttribute('data-skin', active);
  const host = document.getElementById('skins');
  if (!host) return;
  host.innerHTML =
    '<div class="slabel">Layout</div>' +
    '<div class="skinrow">' +
    SKINS.map(s => `<button data-skin="${s.id}">${s.label}</button>`).join('') +
    '</div>';
  host.querySelectorAll('.skinrow button').forEach(b => {
    b.onclick = () => skinApply(b.dataset.skin);
  });
  skinApply(active);
}
