// UI-Einstellung: Farb-Theme. Bewusst NICHT über die Store-Fassade — das ist
// eine reine Oberflächen-Präferenz, keine Kundendaten. Eigener localStorage-Key.

const THEME_KEY = 'werkbank_theme';

// id muss zu den :root[data-theme="..."]-Blöcken in styles.css passen.
// sw = Swatch-Farbe des Wähler-Punkts.
const THEMES = [
  { id: 'standard',  label: 'Standard',  sw: '#25a154' },
  { id: 'hell',      label: 'Hell',      sw: '#1f8f4d' },
  { id: 'blau',      label: 'Blau',      sw: '#2563c7' },
  { id: 'sand',      label: 'Sand',      sw: '#b9742a' },
  { id: 'sunset',    label: 'Sunset',    sw: '#ff7a59' },
  { id: 'dunkel',    label: 'Dunkel',    sw: '#34c771' },
  { id: 'cyberpunk', label: 'Cyberpunk', sw: '#00e5ff' },
];

function current() {
  const saved = localStorage.getItem(THEME_KEY);
  return THEMES.some(t => t.id === saved) ? saved : 'standard';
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
}
