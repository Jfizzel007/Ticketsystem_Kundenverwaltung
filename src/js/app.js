// UI: Rendering und Events. Kennt NUR die Store-Fassade — nie direkt localStorage/Supabase.
import * as store from './store/index.js';
import { COLS, FIELDS, DEFAULTS, STATUS, SW, PROG, PRIO, KANAL, find } from './schema.js';
import { initThemes } from './theme.js';

// Farb-Theme früh setzen und Wähler rendern.
initThemes();

// Sidebar ein-/ausklappen (UI-Präferenz, eigener localStorage-Key — keine Kundendaten).
const SIDEBAR_KEY = 'werkbank_sidebar';
function applySidebar(collapsed) {
  document.getElementById('app').classList.toggle('collapsed', collapsed);
  localStorage.setItem(SIDEBAR_KEY, collapsed ? '1' : '0');
}
applySidebar(localStorage.getItem(SIDEBAR_KEY) === '1');
document.getElementById('collapseBtn').onclick = () =>
  applySidebar(!document.getElementById('app').classList.contains('collapsed'));

// Lokale Arbeitskopie der Kundenliste; via refresh() aus dem Store befüllt.
let kunden = [];
let currentKundeId = null;   // gesetzt, wenn die Kunden-Seite offen ist
let navView = 'heute';       // zuletzt gewählte Sidebar-Ansicht (heute|kunden|termine)
let selKanal = 'telefon';    // gewählter Kanal für neue Gesprächsnotiz
let editGespraechId = null;  // id des gerade bearbeiteten Gesprächs (oder null) — stabil gegen Index-Drift
let editTodoId = null;       // id des gerade bearbeiteten To-dos (oder null)
let privacy = false;         // Kundenmodus: Karten unkenntlich (Blur + Namens-Platzhalter)
let revealedId = null;       // im Kundenmodus aktuell aufgedeckte Karte (immer nur EINE)
let gMode = 'notiz';         // Eingabemodus Gesprächsverlauf: 'notiz' | 'qa' (Frage & Antwort)
let qaOpenId = null;         // id des aufgeklappten Frage/Antwort-Eintrags (oder null)
let heuteFragenOpen = new Set();   // im „Heute"-Cockpit aufgeklappte Kunden-Fragengruppen (Kunden-ids)

// --- Hilfen ---
const $ = id => document.getElementById(id);
function esc(s) {
  return (s == null ? '' : String(s)).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
function fmtD(d) {
  if (!d) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return esc(d);   // Nicht-ISO (z. B. aus Hand-Import) unverändert + sicher zeigen
  const [y, m, dd] = d.split('-');
  return `${dd}.${m}.${y.slice(2)}`;
}
const today = () => new Date().toISOString().slice(0, 10);
function toast(m) {
  const t = $('toast');
  t.textContent = m;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), 2200);
}

// --- Navigation ---
function showNavView(v) {
  navView = v;
  currentKundeId = null;
  $('view-kunde').style.display = 'none';
  $('view-heute').style.display = v === 'heute' ? '' : 'none';
  $('view-kunden').style.display = v === 'kunden' ? '' : 'none';
  $('view-termine').style.display = v === 'termine' ? '' : 'none';
  document.querySelectorAll('.nav button').forEach(x => x.classList.toggle('active', x.dataset.view === v));
  if (v === 'heute') renderHeute();
  if (v === 'termine') renderTermine();
}
document.querySelectorAll('.nav button').forEach(b => b.onclick = () => {
  showNavView(b.dataset.view);
  if (location.hash) location.hash = '';   // evtl. offene Kunden-Seite verlassen
});

// --- Suche & Filter: bei Eingabe Karten neu rendern ---
['search', 'fStatus', 'fVer', 'fLand'].forEach(id => $(id).addEventListener('input', renderCards));
// --- Sortierung: Feld-Dropdown + Richtungs-Umschalter ---
$('fSort').onchange = () => { sortKey = $('fSort').value; renderCards(); };
$('sortDirBtn').onclick = () => { sortDir *= -1; $('sortDirBtn').textContent = sortDir > 0 ? '↑' : '↓'; renderCards(); };

// --- Statistik-Leiste ---
function renderStats() {
  const t = today();
  const s = [
    ['Gesamt',         kunden.length,                                                                          'var(--accent)'],
    ['Neu',            kunden.filter(x => x.status === 'neu').length,                                         find(STATUS, 'neu').color],
    ['In Arbeit',      kunden.filter(x => ['onboarding', 'umsetzung', 'test'].includes(x.status)).length,     find(STATUS, 'umsetzung').color],
    ['Live/fertig',    kunden.filter(x => x.status === 'live').length,                                        find(STATUS, 'live').color],
    ['On Hold',        kunden.filter(x => x.status === 'onhold').length,                                      find(STATUS, 'onhold').color],
    ['Offene Termine', kunden.filter(x => x.naechster && x.naechster >= t).length,                            'var(--blue)'],
  ];
  $('stats').innerHTML = s.map(([l, n, c]) => `<div class="stat" style="--stat-accent:${c}"><div class="n">${n}</div><div class="l">${l}</div></div>`).join('');
}

// --- Pills ---
function pill(arr, id) {
  const o = find(arr, id);
  return `<span class="pill" style="background:${o.soft};color:${o.color}"><span class="pd" style="background:${o.color}"></span>${o.label}</span>`;
}
function prioPill(id) {
  const o = PRIO[id] || PRIO.mittel;
  return `<span class="pill" style="background:${o.soft};color:${o.color}">${o.label}</span>`;
}

const dash = '<span style="color:var(--muted)">–</span>';

// Kanal-Feld (frei: Telefon ODER E-Mail) als klickbaren tel:/mailto:-Link, sonst Klartext.
function kanalLink(v) {
  const s = (v == null ? '' : String(v)).trim();
  if (!s) return dash;
  if (s.includes('@')) return `<a class="chlink" href="mailto:${esc(s)}">${esc(s)}</a>`;
  const tel = s.replace(/[^\d+]/g, '');
  if (tel.length >= 4) return `<a class="chlink" href="tel:${esc(tel)}">${esc(s)}</a>`;
  return esc(s);   // weder Mail noch plausible Nummer → kein toter Link
}

// Pfad-/Lagerort-Feld: per Klick in die Zwischenablage kopierbar (Klartext bleibt lesbar).
function copyField(v) {
  const s = (v == null ? '' : String(v)).trim();
  if (!s) return dash;
  return `<span class="copyval" data-copy="${esc(s)}" title="Klicken zum Kopieren">${esc(s)} <span class="copyic">⧉</span></span>`;
}

// Formatiert einen Feldwert für die Stammdaten-Anzeige (Pills/Prio/Datum/Text), nutzt COLS-Metadaten.
function fieldVal(k, key) {
  const c = COLS.find(x => x.k === key);
  const v = k[key];
  if (key === 'kanal') return kanalLink(v);
  if (key === 'lagerort') return copyField(v);
  if (c && c.pill) return pill(c.pill, v);
  if (c && c.prio) return prioPill(v);
  if (c && c.date) return v ? fmtD(v) : dash;
  return esc(v) || dash;
}

// --- Filter dynamisch (Verantwortliche / Länder aus den Daten) ---
function refreshFilters() {
  const vers = [...new Set(kunden.map(k => k.verantwortlich).filter(Boolean))].sort();
  const lands = [...new Set(kunden.map(k => k.land).filter(Boolean))].sort();
  const fv = $('fVer'), fl = $('fLand');
  const keepV = fv.value, keepL = fl.value;
  fv.innerHTML = '<option value="">Alle Verantwortlichen</option>' + vers.map(v => `<option>${esc(v)}</option>`).join('');
  fl.innerHTML = '<option value="">Alle Länder</option>' + lands.map(v => `<option>${esc(v)}</option>`).join('');
  fv.value = keepV; fl.value = keepL;
}

// Status-Filter einmalig aus dem Schema befüllen.
$('fStatus').innerHTML = '<option value="">Alle Status</option>' + STATUS.map(s => `<option value="${s.id}">${s.label}</option>`).join('');

// --- Sortierung (über das Toolbar-Dropdown gesteuert) ---
let sortKey = 'nr', sortDir = 1;   // 1 = aufsteigend, -1 = absteigend
const statusRank = s => { const i = STATUS.findIndex(x => x.id === s); return i < 0 ? 99 : i; };
function sortRows(rows) {
  return rows.sort((a, b) => {
    let r;
    if (sortKey === 'nr') r = (parseInt(a.nr) || 0) - (parseInt(b.nr) || 0);
    else if (sortKey === 'prio') r = (PRIO[a.prio]?.rank ?? 9) - (PRIO[b.prio]?.rank ?? 9);
    else if (sortKey === 'status') r = statusRank(a.status) - statusRank(b.status);
    else if (sortKey === 'naechster') {
      const x = a.naechster || '', y = b.naechster || '';
      if (x && y) r = x.localeCompare(y);
      else if (!x && !y) r = 0;
      else return x ? -1 : 1;   // Einträge OHNE Termin immer ans Ende (richtungsunabhängig)
    } else r = String(a[sortKey] ?? '').localeCompare(String(b[sortKey] ?? ''), 'de');
    return r * sortDir;
  });
}

// Durchsuchbarer Text eines Kunden: Stammfelder (Strings) + Gesprächsnotizen + To-do-Texte.
// Bewusst NICHT Object.values (würde gespraeche/todos als "[object Object]" einschließen).
function searchHay(k) {
  const parts = FIELDS.map(f => k[f]).filter(v => typeof v === 'string');
  (k.gespraeche || []).forEach(g => {
    parts.push(g.text, g.datum);
    (g.qa || []).forEach(p => parts.push(p.frage, p.antwort));
  });
  (k.todos || []).forEach(t => parts.push(t.text));
  return parts.filter(Boolean).join(' ').toLowerCase();
}

// Serialisiert Store-Schreibzugriffe: jeder Vorgang liest den FRISCHEN Stand aus dem Store, bevor er
// schreibt. So überschreibt schnelles Abhaken/Anlegen keine parallele Änderung (kein Lost-Update).
// mutate(frischerKunde) -> neues Kunde-Objekt. Der Aufrufer sieht das echte Ergebnis (await), die
// interne Kette läuft auch nach einem Fehler weiter.
let writeChain = Promise.resolve();
function queueWrite(id, mutate) {
  const run = writeChain.then(async () => {
    const k = await store.getKunde(id);
    if (k) await store.saveKunde(mutate(k));
  });
  writeChain = run.catch(() => {});
  return run;
}

// --- Karten-Raster ---
function renderCards() {
  refreshFilters();
  const q = $('search').value.trim().toLowerCase();
  const fs = $('fStatus').value, fv = $('fVer').value, fl = $('fLand').value;
  let rows = kunden.filter(k => {
    if (fs && k.status !== fs) return false;
    if (fv && k.verantwortlich !== fv) return false;
    if (fl && k.land !== fl) return false;
    if (!q) return true;
    return searchHay(k).includes(q);
  });
  sortRows(rows);

  const el = $('cards');
  if (!rows.length) {
    const leer = !kunden.length;
    el.innerHTML = `<div class="empty"><div class="big">${leer ? 'Noch keine Kunden' : 'Keine Treffer'}</div><div>${leer ? 'Lege deinen ersten Kunden an.' : 'Filter anpassen.'}</div></div>`;
    return;
  }
  const t = today();
  el.innerHTML = rows.map((k, idx) => {
    const over = k.naechster && k.naechster < t && k.status !== 'live';
    const masked = privacy && k.id !== revealedId;     // im Kundenmodus alles außer der aufgedeckten Karte
    const revealed = privacy && k.id === revealedId;   // aufgedeckt → Klick öffnet, ✕ verbirgt wieder
    const name = masked ? `Kunde #${esc(k.nr || (idx + 1))}` : (esc(k.kunde) || '—');
    const sub = [k.ap, k.land, k.erp].filter(Boolean).map(esc).join(' · ') || '—';
    return `<div class="card ${masked ? 'blur' : ''} ${revealed ? 'revealed' : ''}" data-id="${k.id}">
      ${revealed ? '<button class="cardhide" type="button" title="Wieder verbergen">✕</button>' : ''}
      <div class="crow1">${pill(STATUS, k.status)}${prioPill(k.prio)}</div>
      <h3 class="cname">${name}</h3>
      <div class="csub">${sub}</div>
      <div class="cfacts">
        <div><div class="cl">Verantwortlich</div><div class="cv">${esc(k.verantwortlich) || '–'}</div></div>
        <div><div class="cl">Software</div><div class="cv">${pill(SW, k.sw)}</div></div>
        <div class="cfull"><div class="cl">Nächster Termin</div><div class="cv mono ${over ? 'over' : ''}">${over ? '⚠ ' : ''}${fmtD(k.naechster) || '–'}</div></div>
      </div>
    </div>`;
  }).join('');
  el.querySelectorAll('.card').forEach(c => c.onclick = () => {
    const id = c.dataset.id;
    if (!privacy) { location.hash = 'kunde-' + id; return; }
    if (revealedId === id) {
      location.hash = 'kunde-' + id;            // bereits aufgedeckt → öffnen (damit arbeiten)
    } else if (revealedId) {
      toast('Erst die aufgedeckte Karte mit ✕ verbergen');   // kein versehentliches Umschalten
    } else {
      revealedId = id;                          // nichts aufgedeckt → diese aufdecken
      renderCards();
      toast('Aufgedeckt — erneut klicken zum Öffnen');
    }
  });
  // ✕ auf der aufgedeckten Karte: wieder verbergen (ohne zu öffnen)
  el.querySelectorAll('.card .cardhide').forEach(b => b.onclick = e => {
    e.stopPropagation();
    revealedId = null;
    renderCards();
  });
}

// --- Kundenmodus / Privacy-Blur (reiner UI-State, nicht persistiert) ---
function togglePrivacy() {
  privacy = !privacy;
  revealedId = null;
  if ($('privBtn')) {
    $('privBtn').classList.toggle('on', privacy);
    $('privBtn').setAttribute('aria-pressed', privacy ? 'true' : 'false');
  }
  $('stats').classList.toggle('priv-blur', privacy);   // KPI-Zahlen oben mit unkenntlich machen
  renderCards();
  toast(privacy ? 'Kundenmodus an — Karten unkenntlich' : 'Kundenmodus aus');
}
$('privBtn').onclick = togglePrivacy;
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'p' || e.key === 'P')) {
    e.preventDefault();
    togglePrivacy();
  }
});

// Stammdaten-Gruppierung für die Kunden-Seite.
const STAMM_GROUPS = [
  ['Status & Einordnung', ['status', 'prio', 'sw', 'importer', 'bpmn']],
  ['Kontakt',             ['verantwortlich', 'ap', 'kanal', 'land', 'erp']],
  ['Termine',             ['letzter', 'naechster']],
];
const STAMM_LONG = ['lagerort', 'userstory', 'notizen'];

// Eine Zeile im Frage/Antwort-Editor (Nummer wird beim Rendern/Umnummerieren gesetzt).
function qaRowHtml(frage = '', antwort = '') {
  return `<div class="qarow">
    <span class="qanum"></span>
    <input class="qafrage" placeholder="Frage …" value="${esc(frage)}">
    <input class="qaantwort" placeholder="Antwort …" value="${esc(antwort)}">
    <button class="qadel evbtn" type="button" title="Zeile entfernen">✕</button>
  </div>`;
}
// Nummeriert die Zeilen im Frage/Antwort-Editor neu durch (1., 2., 3., …).
function qaRenumber() {
  const ed = $('qaeditor');
  if (ed) ed.querySelectorAll('.qarow .qanum').forEach((el, i) => { el.textContent = (i + 1) + '.'; });
}

// To-dos für die Anzeige sortieren: erledigte ans Ende; sonst nach Fälligkeit (früh zuerst,
// ohne Datum zuletzt). Stabil über den Original-Index. Identität läuft über id → Umsortieren gefahrlos.
function sortTodos(todos) {
  return todos.map((t, i) => ({ t, i })).sort((a, b) => {
    if (!!a.t.erledigt !== !!b.t.erledigt) return a.t.erledigt ? 1 : -1;
    const fa = a.t.faellig || '', fb = b.t.faellig || '';
    if (fa && fb && fa !== fb) return fa.localeCompare(fb);
    if (!!fa !== !!fb) return fa ? -1 : 1;
    return a.i - b.i;
  }).map(x => x.t);
}

// Inline-Bearbeitung eines Stammdaten-Felds: ersetzt die Anzeige durch einen typgerechten Editor
// (Select bei Pills/Prio, Datumsfeld, Textarea bei langen Feldern, sonst Textfeld). Speichert über den
// Store (Enter/Blur), Esc bricht ab. Kein Full-Re-Render während der Eingabe → Fokus bleibt erhalten.
function startFieldEdit(fld, key) {
  const k = kunden.find(x => x.id === currentKundeId);
  if (!k) return;
  const kv = fld.querySelector('.kv');
  if (!kv || kv.querySelector('.kfin')) return;   // schon im Edit
  const c = COLS.find(x => x.k === key);
  const cur = k[key] ?? '';
  let editor;
  if (c && c.pill) {
    editor = document.createElement('select');
    editor.innerHTML = c.pill.map(o => `<option value="${o.id}">${esc(o.label)}</option>`).join('');
    editor.value = cur || DEFAULTS[key] || c.pill[0].id;
  } else if (c && c.prio) {
    editor = document.createElement('select');
    editor.innerHTML = Object.entries(PRIO).map(([id, o]) => `<option value="${id}">${esc(o.label)}</option>`).join('');
    editor.value = cur || 'mittel';
  } else if (c && c.date) {
    editor = document.createElement('input');
    editor.type = 'date';
    editor.value = cur || '';
  } else if (STAMM_LONG.includes(key)) {
    editor = document.createElement('textarea');
    editor.value = cur;
  } else {
    editor = document.createElement('input');
    editor.type = 'text';
    editor.value = cur;
  }
  editor.className = 'kfin';
  kv.innerHTML = '';
  kv.appendChild(editor);
  editor.focus();
  if (editor.select) editor.select();

  let done = false;
  const cancel = () => { if (done) return; done = true; renderKundeSeite(); };
  const commit = async () => {
    if (done) return;
    const val = editor.value;
    // Datums-Plausibilität wie im Modal (naechster nie vor letzter)
    if ((key === 'naechster' && val && k.letzter && val < k.letzter) ||
        (key === 'letzter' && val && k.naechster && k.naechster < val)) {
      editor.classList.add('invalid');
      editor.focus();
      toast('„Nächster Termin" darf nicht vor „Letzter Kontakt" liegen');
      return;
    }
    done = true;
    try {
      await queueWrite(currentKundeId, kk => ({ ...kk, [key]: val }));
      await refresh();
      toast('Gespeichert');
    } catch { toast('Speichern fehlgeschlagen'); renderKundeSeite(); }
  };

  if (editor.tagName === 'SELECT') {
    editor.addEventListener('change', commit);
    editor.addEventListener('blur', cancel);
    editor.addEventListener('keydown', e => { if (e.key === 'Escape') cancel(); });
  } else if (editor.tagName === 'TEXTAREA') {
    editor.addEventListener('blur', commit);
    editor.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); cancel(); }
      else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commit(); }
    });
  } else {
    editor.addEventListener('blur', commit);
    editor.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); commit(); }
      else if (e.key === 'Escape') { e.preventDefault(); cancel(); }
    });
  }
}

// --- Kunden-Seite (Einzelansicht), per Hash geroutet ---
function showKundeSeite(id) {
  const k = kunden.find(x => x.id === id);
  if (!k) { showNavView(navView); return; }
  currentKundeId = id;
  selKanal = 'telefon';
  editGespraechId = null;
  editTodoId = null;
  gMode = 'notiz';
  qaOpenId = null;
  $('view-heute').style.display = 'none';
  $('view-kunden').style.display = 'none';
  $('view-termine').style.display = 'none';
  $('view-kunde').style.display = '';
  document.querySelectorAll('.nav button').forEach(x => x.classList.remove('active'));
  renderKundeSeite();
  window.scrollTo(0, 0);
}
function renderKundeSeite() {
  const k = kunden.find(x => x.id === currentKundeId);
  if (!k) { showNavView(navView); return; }
  const meta = ['№ ' + esc(k.nr)];
  if (k.ap) meta.push(esc(k.ap));
  if (k.land) meta.push(esc(k.land));
  if (k.erp) meta.push(esc(k.erp));
  if (k.verantwortlich) meta.push('Verantwortlich: ' + esc(k.verantwortlich));
  const chips = KANAL.map(ch => `<button class="chip ${selKanal === ch.id ? 'on' : ''}" data-ch="${ch.id}">${ch.icon} ${ch.label}</button>`).join('');

  // Gespräche chronologisch (neueste oben); Identität über die stabile Eintrags-id, nicht den Index.
  const gesprSorted = (k.gespraeche || []).slice()
    .sort((a, b) => String(b.datum).localeCompare(String(a.datum)));

  // Eingabe-Maske: im Edit-Modus vorbefüllt, andernfalls leer/heute. Modus 'notiz' oder 'qa'.
  const gEditEntry = editGespraechId ? (k.gespraeche || []).find(g => g.id === editGespraechId) : null;
  const gDatumVal = gEditEntry ? gEditEntry.datum : today();
  const gTextVal  = (gEditEntry && gMode === 'notiz') ? esc(gEditEntry.text || '') : '';
  const gBtnLabel = gEditEntry ? 'Änderung speichern' : 'Eintrag speichern';
  const seedRows = gMode === 'qa'
    ? ((gEditEntry && gEditEntry.qa && gEditEntry.qa.length) ? gEditEntry.qa : [{}, {}, {}])
    : [];
  const modeToggle = `<div class="gmode">
    <button class="gmodebtn ${gMode === 'notiz' ? 'on' : ''}" type="button" data-mode="notiz">Notiz</button>
    <button class="gmodebtn ${gMode === 'qa' ? 'on' : ''}" type="button" data-mode="qa">Frage &amp; Antwort</button>
  </div>`;
  const entryBody = gMode === 'qa'
    ? `<div class="qaeditor" id="qaeditor">${seedRows.map(r => qaRowHtml(r.frage, r.antwort)).join('')}</div>
       <button class="linktext qaadd" id="qaadd" type="button">+ Frage hinzufügen</button>`
    : `<div class="chips">${chips}</div>
       <textarea id="gtext" placeholder="Notiz zum Gespräch … (Stichpunkte, Ergebnisse, Vereinbarungen)">${gTextVal}</textarea>`;

  const verlaufHtml = gesprSorted.length
    ? gesprSorted.map(g => {
        const actBtns = `<span class="evact"><button class="evbtn" data-gedit="${g.id}" title="Bearbeiten">✎</button><button class="evbtn" data-gdel="${g.id}" title="Löschen">🗑</button></span>`;
        if (g.qa && g.qa.length) {
          const qa = g.qa;
          const open = qaOpenId === g.id;
          const head = `<div class="gd">${fmtD(g.datum)} <span class="gch">❓ Frage &amp; Antwort · ${qa.length}</span>${actBtns}</div>`;
          const body = open
            ? `<div class="qagrid"><div class="qahd">Frage</div><div class="qahd">Antwort</div>${qa.map((p, i) => `<div class="qacell qf">${i + 1}. ${esc(p.frage)}</div><div class="qacell qa2">${esc(p.antwort) || dash}</div>`).join('')}</div>`
            : `<div class="qaprev">${qa.slice(0, 3).map((p, i) => `<span class="qachip">${i + 1}. ${esc(p.frage) || '—'}</span>`).join('')}${qa.length > 3 ? `<span class="qachip more">+${qa.length - 3}</span>` : ''}<span class="qaexpand">▸</span></div>`;
          return `<div class="gev qa ${open ? 'open' : ''}" data-gi="${g.id}"><div class="qatoggle" data-qaopen="${g.id}" title="${open ? 'Zuklappen' : 'Aufklappen — Fragen & Antworten'}">${head}${body}</div></div>`;
        }
        return `<div class="gev" data-gi="${g.id}">
          <div class="gd">${fmtD(g.datum)} <span class="gch">${find(KANAL, g.kanal).icon} ${esc(find(KANAL, g.kanal).label)}</span>${actBtns}</div>
          <div class="gt">${esc(g.text)}</div>
        </div>`;
      }).join('')
    : '<div class="kplaceholder">Noch keine Gespräche erfasst.</div>';

  const t0 = today();
  const todosHtml = (k.todos || []).length
    ? sortTodos(k.todos).map(t => {
        if (editTodoId === t.id) {
          return `<div class="todo editing"><input type="checkbox" disabled ${t.erledigt ? 'checked' : ''}>
            <input class="tdedit" id="tdedit" value="${esc(t.text)}"><input type="date" class="tdeditdate" id="tdeditdate" value="${t.faellig || ''}" title="Fällig am (optional)"><button class="evbtn" data-tdsave="${t.id}" title="Speichern">✓</button><button class="evbtn" data-tdcancel="1" title="Abbrechen">✕</button></div>`;
        }
        const over = t.faellig && t.faellig < t0 && !t.erledigt;
        const dueBadge = t.faellig ? `<span class="tddue ${over ? 'over' : ''}" title="Fällig am">${over ? '⚠ ' : ''}${fmtD(t.faellig)}</span>` : '';
        return `<label class="todo ${t.erledigt ? 'done' : ''}"><input type="checkbox" ${t.erledigt ? 'checked' : ''} data-ti="${t.id}"><span>${esc(t.text)}</span>${dueBadge}
          <span class="evact"><button class="evbtn" data-tdedit="${t.id}" title="Bearbeiten">✎</button><button class="evbtn" data-tddel="${t.id}" title="Löschen">🗑</button></span></label>`;
      }).join('')
    : '<div class="kplaceholder">Noch keine Aufgaben.</div>';

  $('view-kunde').innerHTML = `
    <button class="kback" id="kback"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><polyline points="15 18 9 12 15 6"/></svg>Zurück zur Übersicht</button>
    <div class="khead"><h2>${esc(k.kunde) || '—'}</h2>${pill(STATUS, k.status)}</div>
    <div class="kmeta">${meta.join(' · ')}</div>
    <div class="kcols">
      <div>
        <div class="kbox"><h4>Gesprächsverlauf <span class="cnt">${(k.gespraeche || []).length} Einträge</span></h4>
          <div class="gentry">
            ${modeToggle}
            <input type="date" id="gdatum" value="${gDatumVal}">
            ${entryBody}
            <div class="gactions"><button class="btn" id="gsave">${gBtnLabel}</button>${gEditEntry ? '<button class="linktext" id="gcancel">Abbrechen</button>' : `<span class="ghint">${gMode === 'qa' ? 'Fragen + Antworten als ein Eintrag' : 'wird oben einsortiert'}</span>`}</div>
          </div>
          <div class="gtl">${verlaufHtml}</div>
        </div>
      </div>
      <div>
        <div class="kbox"><h4>Stammdaten <button class="kedit" id="kedit">Bearbeiten</button></h4>${(() => {
          const grp = STAMM_GROUPS.map(([titel, keys]) => `
            <div class="ksub">${titel}</div>
            <div class="kdgrid">${keys.map(key => {
              const c = COLS.find(x => x.k === key);
              return `<div class="kfld" data-edit="${key}"><div class="kl">${c.l}</div><div class="kv">${fieldVal(k, key)}</div><button class="kfedit" type="button" title="Direkt bearbeiten">✎</button></div>`;
            }).join('')}</div>`).join('');
          const lang = STAMM_LONG.map(key => {
            const c = COLS.find(x => x.k === key);
            return `<div class="kfld full" data-edit="${key}"><div class="kl">${c.l}</div><div class="kv">${fieldVal(k, key)}</div><button class="kfedit" type="button" title="Direkt bearbeiten">✎</button></div>`;
          }).join('');
          return grp + '<div class="kdgrid" style="margin-top:12px">' + lang + '</div>';
        })()}</div>
        <div class="kbox"><h4>Aufgaben (To-dos) <span class="cnt">${(k.todos||[]).length}</span></h4>
          <div class="tdlist">${todosHtml}</div>
          <div class="tdadd"><input id="tdnew" placeholder="Neue Aufgabe …"><input type="date" id="tdnewdate" title="Fällig am (optional)"><button class="btn" id="tdadd">+ Hinzufügen</button></div>
        </div>
      </div>
    </div>`;

  $('kback').onclick = () => { location.hash = ''; };
  $('kedit').onclick = () => openModal(currentKundeId);

  // Inline-Bearbeitung der Stammdaten: Klick aufs Feld (oder ✎) öffnet einen typgerechten Editor.
  $('view-kunde').querySelectorAll('.kfld[data-edit]').forEach(fld => fld.onclick = e => {
    if (e.target.closest('a, .copyval')) return;   // Kanal-Link / Pfad-Kopieren behalten ihre Funktion
    startFieldEdit(fld, fld.dataset.edit);
  });

  // Klickbare Kanäle: Pfad/Lagerort per Klick in die Zwischenablage kopieren (tel:/mailto: laufen nativ).
  $('view-kunde').querySelectorAll('.copyval').forEach(el => el.onclick = async () => {
    const val = el.dataset.copy;
    try {
      await navigator.clipboard.writeText(val);
      toast('In Zwischenablage kopiert');
    } catch {
      toast('Kopieren nicht möglich');
    }
  });

  // Kanal-Chips: nur State + aktive Klasse umschalten (KEIN Re-Render, sonst geht der Textfeld-Inhalt verloren)
  $('view-kunde').querySelectorAll('.chip').forEach(c => c.onclick = () => {
    selKanal = c.dataset.ch;
    $('view-kunde').querySelectorAll('.chip').forEach(x => x.classList.toggle('on', x.dataset.ch === selKanal));
  });

  // Modus umschalten (Notiz ↔ Frage & Antwort); verwirft laufende Bearbeitung
  $('view-kunde').querySelectorAll('.gmodebtn').forEach(b => b.onclick = () => {
    if (gMode === b.dataset.mode) return;
    gMode = b.dataset.mode;
    editGespraechId = null;
    renderKundeSeite();
  });

  // Frage/Antwort-Editor: Zeile hinzufügen (+ Frage) und entfernen (✕), Nummern live aktualisieren
  if ($('qaeditor')) {
    qaRenumber();
    $('qaadd').onclick = () => {
      const tmp = document.createElement('div');
      tmp.innerHTML = qaRowHtml();
      const row = tmp.firstElementChild;
      $('qaeditor').appendChild(row);
      qaRenumber();
      row.querySelector('.qafrage').focus();
    };
    $('qaeditor').onclick = e => {
      const del = e.target.closest('.qadel');
      if (!del) return;
      del.closest('.qarow').remove();
      qaRenumber();
    };
  }

  // Frage/Antwort-Eintrag in der Liste auf-/zuklappen (Klick auf ✎/🗑 ausgenommen)
  $('view-kunde').querySelectorAll('[data-qaopen]').forEach(el => el.onclick = e => {
    if (e.target.closest('.evbtn')) return;
    const gid = el.dataset.qaopen;
    qaOpenId = (qaOpenId === gid) ? null : gid;
    renderKundeSeite();
  });

  // Eintrag speichern (Notiz ODER Frage & Antwort, neu ODER bearbeiten je nach editGespraechId)
  $('gsave').onclick = async () => {
    const datum = $('gdatum').value || today();
    const id = currentKundeId;
    if (!kunden.find(x => x.id === id)) return;
    const savedId = editGespraechId;

    // Eintrag je nach Modus bauen + validieren
    let entry;
    if (gMode === 'qa') {
      const rows = [...$('qaeditor').querySelectorAll('.qarow')].map(r => ({
        frage: r.querySelector('.qafrage').value.trim(),
        antwort: r.querySelector('.qaantwort').value.trim(),
      })).filter(r => r.frage || r.antwort);
      if (!rows.length) { toast('Bitte mindestens eine Frage oder Antwort eingeben'); return; }
      entry = { datum, kanal: selKanal, qa: rows };
    } else {
      const text = $('gtext').value.trim();
      if (!text) { $('gtext').classList.add('invalid'); $('gtext').focus(); toast('Bitte eine Notiz eingeben'); return; }
      entry = { datum, kanal: selKanal, text };
    }

    $('gsave').disabled = true;
    try {
      await queueWrite(id, k => {
        // Bearbeiten: per stabiler id treffen (Index-unabhängig); vorhandene id beibehalten.
        if (savedId && (k.gespraeche || []).some(g => g.id === savedId)) {
          return { ...k, gespraeche: k.gespraeche.map(g => g.id === savedId ? { ...entry, id: g.id } : g) };
        }
        return { ...k, gespraeche: [...(k.gespraeche || []), entry] };
      });
      editGespraechId = null;
      gMode = 'notiz';
      qaOpenId = null;
      await refresh();
      toast(savedId ? 'Eintrag aktualisiert' : 'Eintrag gespeichert');
    } catch { $('gsave').disabled = false; toast('Speichern fehlgeschlagen'); }
  };

  // Abbrechen (Edit-Modus Gespräch)
  if ($('gcancel')) {
    $('gcancel').onclick = () => { editGespraechId = null; gMode = 'notiz'; renderKundeSeite(); };
  }

  // Gespräch bearbeiten (✎) — Modus nach Eintragstyp (Notiz vs. Frage & Antwort)
  $('view-kunde').querySelectorAll('[data-gedit]').forEach(btn => btn.onclick = e => {
    e.stopPropagation();
    const gid = btn.dataset.gedit;
    const k = kunden.find(x => x.id === currentKundeId);
    const g = k && (k.gespraeche || []).find(x => x.id === gid);
    editGespraechId = gid;
    if (g && g.qa && g.qa.length) {
      gMode = 'qa';
    } else {
      gMode = 'notiz';
      selKanal = (g && g.kanal) ? g.kanal : 'telefon';
    }
    renderKundeSeite();
    if ($('gtext')) $('gtext').focus();
  });

  // Gespräch löschen (🗑) — per stabiler id; kein Index-Drift mehr möglich
  $('view-kunde').querySelectorAll('[data-gdel]').forEach(btn => btn.onclick = async e => {
    e.stopPropagation();
    const gid = btn.dataset.gdel;
    if (!confirm('Diesen Gesprächseintrag löschen?')) return;
    const id = currentKundeId;
    await queueWrite(id, k => ({ ...k, gespraeche: (k.gespraeche || []).filter(g => g.id !== gid) }));
    if (editGespraechId === gid) { editGespraechId = null; gMode = 'notiz'; }
    if (qaOpenId === gid) qaOpenId = null;
    await refresh();
    toast('Eintrag gelöscht');
  });

  // To-do abhaken (über den Store, serialisiert) — per stabiler id
  $('view-kunde').querySelectorAll('input[data-ti]').forEach(cb => cb.onchange = async () => {
    const tid = cb.dataset.ti, checked = cb.checked, id = currentKundeId;
    cb.disabled = true;
    try {
      await queueWrite(id, k => ({ ...k, todos: (k.todos || []).map(t => t.id === tid ? { ...t, erledigt: checked } : t) }));
      await refresh();
    } catch { cb.disabled = false; toast('Speichern fehlgeschlagen'); }
  });

  // To-do bearbeiten (✎)
  $('view-kunde').querySelectorAll('[data-tdedit]').forEach(btn => btn.onclick = e => {
    e.stopPropagation();
    e.preventDefault();
    editTodoId = btn.dataset.tdedit;
    renderKundeSeite();
    if ($('tdedit')) $('tdedit').focus();
  });

  // To-do Edit: Speichern (✓) — per stabiler id
  $('view-kunde').querySelectorAll('[data-tdsave]').forEach(btn => btn.onclick = async e => {
    e.stopPropagation();
    const tid = btn.dataset.tdsave;
    const inp = $('tdedit');
    if (!inp) return;
    const v = inp.value.trim();
    if (!v) { inp.focus(); return; }
    const faellig = $('tdeditdate') ? $('tdeditdate').value : '';
    const id = currentKundeId;
    await queueWrite(id, k => ({ ...k, todos: (k.todos || []).map(t => t.id === tid ? { ...t, text: v, faellig } : t) }));
    editTodoId = null;
    await refresh();
    toast('Aufgabe aktualisiert');
  });

  // To-do Edit: Abbrechen (✕)
  $('view-kunde').querySelectorAll('[data-tdcancel]').forEach(btn => btn.onclick = e => {
    e.stopPropagation();
    editTodoId = null;
    renderKundeSeite();
  });

  // To-do Edit: Enter/Esc im Textfeld
  if ($('tdedit')) {
    $('tdedit').onkeydown = e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const saveBtn = $('view-kunde').querySelector('[data-tdsave]');
        if (saveBtn) saveBtn.click();
      } else if (e.key === 'Escape') {
        editTodoId = null;
        renderKundeSeite();
      }
    };
  }

  // To-do löschen (🗑) — per stabiler id; kein Index-Drift mehr möglich
  $('view-kunde').querySelectorAll('[data-tddel]').forEach(btn => btn.onclick = async e => {
    e.stopPropagation();
    e.preventDefault();
    const tid = btn.dataset.tddel;
    if (!confirm('Diese Aufgabe löschen?')) return;
    const id = currentKundeId;
    await queueWrite(id, k => ({ ...k, todos: (k.todos || []).filter(t => t.id !== tid) }));
    if (editTodoId === tid) editTodoId = null;
    await refresh();
    toast('Aufgabe gelöscht');
  });

  // Neues To-do hinzufügen
  $('tdnew').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('tdadd').click(); } };
  $('tdadd').onclick = async () => {
    const text = $('tdnew').value.trim();
    if (!text) { $('tdnew').classList.add('invalid'); $('tdnew').focus(); toast('Bitte eine Aufgabe eingeben'); return; }
    const faellig = $('tdnewdate').value || '';
    const id = currentKundeId;
    if (!kunden.find(x => x.id === id)) return;
    $('tdadd').disabled = true;
    try {
      await queueWrite(id, k => ({ ...k, todos: [...(k.todos || []), { text, erledigt: false, faellig }] }));
      await refresh();
      toast('Aufgabe hinzugefügt');
    } catch { $('tdadd').disabled = false; toast('Aufgabe konnte nicht gespeichert werden'); }
  };
}
function applyRoute() {
  const m = location.hash.match(/^#kunde-(.+)$/);
  if (m && kunden.find(x => x.id === m[1])) showKundeSeite(m[1]);
  else showNavView(navView);
}
window.addEventListener('hashchange', applyRoute);

// --- Heute-Cockpit (Startansicht): überfällige + heute fällige Termine UND Aufgaben (termingenau) ---
function renderHeute() {
  const t = today();
  const MON = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

  const mitTermin = kunden.filter(k => k.naechster);
  const ueberfaellig = mitTermin.filter(k => k.naechster < t && k.status !== 'live')
    .sort((a, b) => a.naechster.localeCompare(b.naechster));
  const heuteTermine = mitTermin.filter(k => k.naechster === t)
    .sort((a, b) => String(a.kunde).localeCompare(String(b.kunde), 'de'));

  // Offene To-dos nach Fälligkeit einsortieren: überfällig · heute · ohne Termin.
  const ueberTodos = [], heuteTodos = [], offeneTodos = [];
  kunden.forEach(k => (k.todos || []).forEach(td => {
    if (td.erledigt) return;
    const it = { k, text: td.text, faellig: td.faellig || '' };
    if (it.faellig && it.faellig < t) ueberTodos.push(it);
    else if (it.faellig === t) heuteTodos.push(it);
    else offeneTodos.push(it);
  }));
  ueberTodos.sort((a, b) => a.faellig.localeCompare(b.faellig));

  // Offene Fragen JE KUNDE gruppieren (aufklappbar) — sonst werden es bei vielen Kunden zu viele Zeilen.
  const fragenProKunde = kunden.map(k => {
    const alle = (k.gespraeche || []).flatMap(g => (g.qa || []).filter(p => p.frage && p.frage.trim()));
    const offen = alle.filter(p => !(p.antwort && p.antwort.trim()));
    return { k, offen, total: alle.length };
  }).filter(x => x.offen.length).sort((a, b) => b.offen.length - a.offen.length);
  const offeneFragenGesamt = fragenProKunde.reduce((n, x) => n + x.offen.length, 0);

  const terminRow = (k, over) => {
    const [, m, d] = k.naechster.split('-');
    return `<div class="trow ${over ? 'over' : ''}" data-id="${k.id}">
      <div class="dt ${over ? 'over' : ''}"><div class="d">${d}</div><div class="m">${MON[+m - 1]}</div></div>
      <div class="bd"><div class="ti">${esc(k.kunde || '—')}${over ? ' · überfällig' : ''}</div>
      <div class="in">${esc(find(STATUS, k.status).label)}${k.verantwortlich ? ' · ' + esc(k.verantwortlich) : ''}</div></div>
    </div>`;
  };
  const todoRow = (it, over) => `<div class="ckrow" data-id="${it.k.id}">
      <div class="ckbul">○</div>
      <div class="bd"><div class="ti">${esc(it.text)}</div><div class="in">${esc(it.k.kunde || '—')}${it.faellig ? ' · ' + (over ? '⚠ ' : '') + fmtD(it.faellig) : ''}</div></div>
    </div>`;
  const fragenGroup = x => {
    const open = heuteFragenOpen.has(x.k.id);
    const head = `<div class="ckqhead" data-ckq="${x.k.id}"><span class="ckqarrow">${open ? '▾' : '▸'}</span><span class="ckqname">${esc(x.k.kunde || '—')}</span><span class="ckqcount">${x.offen.length}/${x.total} Fragen offen</span></div>`;
    const body = open ? `<div class="ckqlist">${x.offen.map(p => `<div class="ckqitem" data-id="${x.k.id}">❓ ${esc(p.frage)}</div>`).join('')}</div>` : '';
    return `<div class="ckqgroup ${open ? 'open' : ''}">${head}${body}</div>`;
  };
  const block = (titel, n, inner, warn) =>
    `<div class="ckblock"><div class="ckhead ${warn ? 'warn' : ''}">${titel} <span class="cnt">${n}</span></div><div class="term-list">${inner}</div></div>`;

  const parts = [];
  if (ueberfaellig.length) parts.push(block('Überfällige Termine', ueberfaellig.length, ueberfaellig.map(k => terminRow(k, true)).join(''), true));
  if (heuteTermine.length) parts.push(block('Heute fällige Termine', heuteTermine.length, heuteTermine.map(k => terminRow(k, false)).join('')));
  if (fragenProKunde.length) parts.push(block('Offene Fragen', offeneFragenGesamt, fragenProKunde.map(fragenGroup).join('')));
  if (ueberTodos.length) parts.push(block('Überfällige Aufgaben', ueberTodos.length, ueberTodos.map(it => todoRow(it, true)).join(''), true));
  if (heuteTodos.length) parts.push(block('Heute fällige Aufgaben', heuteTodos.length, heuteTodos.map(it => todoRow(it, false)).join('')));
  if (offeneTodos.length) parts.push(block('Offene Aufgaben (ohne Termin)', offeneTodos.length, offeneTodos.map(it => todoRow(it, false)).join('')));

  const el = $('heuteBody');
  if (!parts.length) {
    el.innerHTML = `<div class="empty"><div class="big">Alles im grünen Bereich 🎉</div><div>Keine überfälligen oder heutigen Termine, keine offenen Aufgaben oder Fragen.</div></div>`;
    return;
  }
  el.innerHTML = parts.join('');
  el.querySelectorAll('[data-id]').forEach(r => r.onclick = () => { location.hash = 'kunde-' + r.dataset.id; });
  // Fragen-Dropdown je Kunde auf-/zuklappen
  el.querySelectorAll('[data-ckq]').forEach(h => h.onclick = () => {
    const id = h.dataset.ckq;
    if (heuteFragenOpen.has(id)) heuteFragenOpen.delete(id); else heuteFragenOpen.add(id);
    renderHeute();
  });
}

// --- Termine ---
function renderTermine() {
  const t = today();
  const list = kunden.filter(k => k.naechster).sort((a, b) => a.naechster.localeCompare(b.naechster));
  const el = $('termList');
  if (!list.length) {
    el.innerHTML = `<div class="empty"><div class="big">Keine Termine</div><div>Trag bei einem Kunden „Nächster Termin" ein.</div></div>`;
    return;
  }
  const MON = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
  el.innerHTML = list.map(k => {
    const [, m, d] = k.naechster.split('-');
    const over = k.naechster < t && k.status !== 'live';
    return `<div class="trow ${over ? 'over' : ''}" data-id="${k.id}">
      <div class="dt ${over ? 'over' : ''}"><div class="d">${d}</div><div class="m">${MON[+m - 1]}</div></div>
      <div class="bd"><div class="ti">${esc(k.kunde || '—')}${over ? ' · überfällig' : ''}</div>
      <div class="in">${esc(find(STATUS, k.status).label)}${k.verantwortlich ? ' · ' + esc(k.verantwortlich) : ''}${k.userstory ? ' · ' + esc(k.userstory) : ''}</div></div>
    </div>`;
  }).join('');
  el.querySelectorAll('.trow').forEach(r => r.onclick = () => openModal(r.dataset.id));
}

// --- Detailmaske (Modal) ---
const F = id => $('f_' + id);

// Status-Selects aus dem Schema befüllen (Prio steht statisch im HTML).
function fillSelect(el, arr, sel) {
  el.innerHTML = arr.map(o => `<option value="${o.id}">${o.label}</option>`).join('');
  if (sel) el.value = sel;
}
fillSelect(F('status'), STATUS, DEFAULTS.status);
fillSelect(F('sw'), SW, DEFAULTS.sw);
fillSelect(F('importer'), PROG, DEFAULTS.importer);
fillSelect(F('bpmn'), PROG, DEFAULTS.bpmn);

// NR-Vorschlag fürs Anlegen (der Store zählt beim Speichern verbindlich hoch).
function nextNr() {
  return kunden.reduce((m, k) => Math.max(m, parseInt(k.nr) || 0), 0) + 1;
}

function openModal(id) {
  const k = id ? kunden.find(x => x.id === id) : null;
  $('mTitle').textContent = k ? 'Kunde bearbeiten' : 'Neuer Kunde';
  F('id').value = k ? k.id : '';
  FIELDS.forEach(f => {
    const def = DEFAULTS[f] ?? '';
    F(f).value = k ? (k[f] ?? def) : (f === 'nr' ? nextNr() : def);
    F(f).classList.remove('invalid');
  });
  F('delete').style.visibility = k ? 'visible' : 'hidden';
  $('ov').classList.add('show');
  setTimeout(() => F('kunde').focus(), 50);
}

$('addBtn').onclick = () => openModal(null);

// ERP-Feld: eigene gestylte Auswahlliste (Combobox) statt nativem <datalist> — das OS-Popup ist
// nicht stylebar (erschien im Dark-Mode schwarz). Freitext bleibt möglich.
const ERP_OPTIONS = ['SAP S/4HANA', 'SAP Business One', 'SAP ERP / ECC', 'Microsoft Dynamics 365 Business Central', 'Microsoft Dynamics NAV (Navision)', 'Microsoft Dynamics 365 Finance & Operations', 'Odoo', 'Sage 100', 'Sage 50', 'Lexware', 'DATEV', 'abas ERP', 'proALPHA', 'Infor LN', 'Oracle NetSuite', 'Oracle ERP Cloud', 'weclapp', 'Xentral', 'JTL-Wawi', 'Comarch ERP', 'myfactory', 'Haufe X360'];
(function initErpCombo() {
  const input = F('erp'), list = $('erpList');
  if (!input || !list) return;
  const renderList = () => {
    const q = input.value.trim().toLowerCase();
    const matches = ERP_OPTIONS.filter(o => o.toLowerCase().includes(q));
    if (!matches.length) { list.hidden = true; list.innerHTML = ''; return; }
    list.innerHTML = matches.map(o => `<li>${esc(o)}</li>`).join('');
    list.hidden = false;
  };
  input.addEventListener('focus', renderList);
  input.addEventListener('input', renderList);
  input.addEventListener('blur', () => setTimeout(() => { list.hidden = true; }, 120));
  input.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !list.hidden) { list.hidden = true; e.stopPropagation(); }
  });
  list.addEventListener('mousedown', e => {
    const li = e.target.closest('li');
    if (!li) return;
    e.preventDefault();              // Fokus im Input halten (kein Blur, bevor der Wert gesetzt ist)
    input.value = li.textContent;
    list.hidden = true;
  });
})();

function markInvalid(field) {
  const el = F(field);
  el.classList.add('invalid');
  el.addEventListener('input', () => el.classList.remove('invalid'), { once: true });
}

$('f_save').onclick = async () => {
  const id = F('id').value;
  const base = id ? { ...(kunden.find(x => x.id === id) || { id }) } : {};
  const o = base;
  FIELDS.forEach(f => { o[f] = F(f).value.trim ? F(f).value.trim() : F(f).value; });

  // Validierung: Pflichtfeld + Datums-Plausibilität.
  if (!o.kunde) {
    markInvalid('kunde');
    F('kunde').focus();
    toast('Bitte einen Kundennamen angeben');
    return;
  }
  if (o.letzter && o.naechster && o.naechster < o.letzter) {
    markInvalid('letzter');
    markInvalid('naechster');
    toast('„Nächster Termin" darf nicht vor „Letzter Kontakt" liegen');
    return;
  }

  await store.saveKunde(o);
  $('ov').classList.remove('show');
  await refresh();
  toast(id ? 'Gespeichert' : 'Kunde angelegt');
};

// Kunden löschen — bewusst zweistufig (Doppelsicherung gegen Versehen):
// Stufe 1 = Warnung bestätigen, Stufe 2 = Kundennamen exakt eintippen.
$('f_delete').onclick = async () => {
  const id = F('id').value;
  const k = kunden.find(x => x.id === id);
  const name = (k && k.kunde) ? k.kunde : '';
  if (!confirm(`„${name || 'Dieser Kunde'}" endgültig löschen?\n\nAlle Stammdaten, Gespräche und To-dos dieses Kunden gehen UNWIDERRUFLICH verloren.`)) return;
  const typed = prompt(`Sicherheitsabfrage: zum endgültigen Löschen den Kundennamen exakt eingeben:\n\n${name}`);
  if (typed === null) return;                                          // in der 2. Stufe abgebrochen
  if (typed.trim() !== (name || '').trim()) { toast('Name stimmt nicht — Löschen abgebrochen'); return; }
  await store.deleteKunde(id);
  $('ov').classList.remove('show');
  await refresh();
  if (location.hash) location.hash = '';
  toast('Gelöscht');
};

document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => $('ov').classList.remove('show'));
$('ov').addEventListener('click', e => { if (e.target === $('ov')) $('ov').classList.remove('show'); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') $('ov').classList.remove('show'); });

// --- Export / Import (über die Store-Fassade) ---
function download(filename, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

// JSON-Backup: kompletter Datenbestand aus dem Store.
$('exportBtn').onclick = async () => {
  const data = await store.exportAll();
  download('kundenverwaltung-backup-' + today() + '.json', new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  toast('Backup heruntergeladen');
};

// JSON-Restore: Datei einlesen, über den Store importieren.
$('importBtn').onclick = () => $('importFile').click();
$('importFile').onchange = e => {
  const file = e.target.files[0];
  if (!file) return;
  const r = new FileReader();
  r.onload = async () => {
    try {
      const imp = JSON.parse(r.result);
      if (!imp || !Array.isArray(imp.kunden)) throw new Error('kein gültiges Backup');
      if (!confirm('Backup einlesen? Aktuelle Daten werden überschrieben.')) return;
      await store.importAll(imp);
      await refresh();
      toast('Backup eingelesen');
    } catch {
      toast('Datei konnte nicht gelesen werden');
    }
  };
  r.readAsText(file);
  e.target.value = '';
};

// CSV-Export (Excel-kompatibel: Semikolon + UTF-8-BOM). Pill-Werte als Labels.
$('csvBtn').onclick = async () => {
  const { kunden: rows } = await store.exportAll();
  const head = COLS.map(c => c.l);
  const lines = [head.join(';')];
  rows.slice().sort((a, b) => (parseInt(a.nr) || 0) - (parseInt(b.nr) || 0)).forEach(k => {
    const row = COLS.map(c => {
      let v = k[c.k] ?? '';
      if (c.pill) v = find(c.pill, k[c.k]).label;
      if (c.prio) v = (PRIO[k.prio] || PRIO.mittel).label;
      v = String(v);
      if (/[";\n]/.test(v)) v = '"' + v.replace(/"/g, '""') + '"';
      return v;
    });
    lines.push(row.join(';'));
  });
  download('kunden-' + today() + '.csv', new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  toast('CSV exportiert');
};

// --- Daten laden & alles neu rendern ---
async function refresh() {
  kunden = await store.listKunden();
  renderStats();
  renderCards();
  if (currentKundeId) renderKundeSeite();
  if ($('view-heute').style.display !== 'none') renderHeute();
  if ($('view-termine').style.display !== 'none') renderTermine();
}

refresh().then(applyRoute);
