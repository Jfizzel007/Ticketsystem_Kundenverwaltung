// Integriertes Kunden-Modul (aus der Kundenverwaltung portiert). Eigenes Modul →
// Helfer (esc/fmtD/toast/pill) sind modul-gescopt, kollidieren NICHT mit app.js.
// DOM-IDs sind k-präfixiert (kstats/ksearch/kfStatus/kcards …), weil die Ticket-App
// dieselben Namen (cards/search/fStatus/ov …) belegt. Kennt nur die Store-Fassade.
// M6.2a: Übersicht (Karten/KPIs/Filter/Sort/Kundenmodus). Detail/Modal folgen in 6.2b.

import * as store from './store/index.js';
import { STATUS, SW, PRIO, FIELDS, find } from './kundeschema.js';

const $ = id => document.getElementById(id);

function esc(s) {
  return (s == null ? '' : String(s)).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
function fmtD(d) {
  if (!d) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return esc(d);
  const [y, m, dd] = d.split('-');
  return `${dd}.${m}.${y.slice(2)}`;
}
// Heute in LOKALER Zeit (kein UTC-Tagesversatz bei Termin-Markierung).
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
function toast(m) {
  const t = $('toast');
  t.textContent = m;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), 2200);
}

let kunden = [];
let privacy = false;          // Kundenmodus: Karten unkenntlich (Blur + Platzhalter)
let revealedId = null;        // im Kundenmodus aktuell aufgedeckte Karte (immer nur EINE)
let sortKey = 'nr', sortDir = 1;

function pill(arr, id) {
  const o = find(arr, id);
  return `<span class="pill" style="background:${o.soft};color:${o.color}"><span class="pd" style="background:${o.color}"></span>${esc(o.label)}</span>`;
}
function prioPill(id) {
  const o = PRIO[id] || PRIO.mittel;
  return `<span class="pill" style="background:${o.soft};color:${o.color}">${esc(o.label)}</span>`;
}

function renderStats() {
  const t = today();
  const s = [
    ['Gesamt',         kunden.length,                                                                      'var(--accent)'],
    ['Neu',            kunden.filter(x => x.status === 'neu').length,                                       find(STATUS, 'neu').color],
    ['In Arbeit',      kunden.filter(x => ['onboarding', 'umsetzung', 'test'].includes(x.status)).length,  find(STATUS, 'umsetzung').color],
    ['Live/fertig',    kunden.filter(x => x.status === 'live').length,                                      find(STATUS, 'live').color],
    ['On Hold',        kunden.filter(x => x.status === 'onhold').length,                                    find(STATUS, 'onhold').color],
    ['Offene Termine', kunden.filter(x => x.naechster && x.naechster >= t).length,                         'var(--blue)'],
  ];
  $('kstats').innerHTML = s.map(([l, n, c]) =>
    `<div class="stat" style="--stat-accent:${c}"><div class="n">${n}</div><div class="l">${esc(l)}</div></div>`).join('');
}

function refreshFilters() {
  const vers = [...new Set(kunden.map(k => k.verantwortlich).filter(Boolean))].sort();
  const lands = [...new Set(kunden.map(k => k.land).filter(Boolean))].sort();
  const fv = $('kfVer'), fl = $('kfLand');
  const keepV = fv.value, keepL = fl.value;
  fv.innerHTML = '<option value="">Alle Verantwortlichen</option>' + vers.map(v => `<option>${esc(v)}</option>`).join('');
  fl.innerHTML = '<option value="">Alle Länder</option>' + lands.map(v => `<option>${esc(v)}</option>`).join('');
  fv.value = keepV; fl.value = keepL;
}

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
      else return x ? -1 : 1;
    } else r = String(a[sortKey] ?? '').localeCompare(String(b[sortKey] ?? ''), 'de');
    return r * sortDir;
  });
}

function searchHay(k) {
  const parts = FIELDS.map(f => k[f]).filter(v => typeof v === 'string');
  (k.gespraeche || []).forEach(g => {
    parts.push(g.text, g.datum);
    (g.qa || []).forEach(p => parts.push(p.frage, p.antwort));
  });
  (k.todos || []).forEach(t => parts.push(t.text));
  return parts.filter(Boolean).join(' ').toLowerCase();
}

function renderCards() {
  refreshFilters();
  const q = $('ksearch').value.trim().toLowerCase();
  const fs = $('kfStatus').value, fv = $('kfVer').value, fl = $('kfLand').value;
  const rows = kunden.filter(k => {
    if (fs && k.status !== fs) return false;
    if (fv && k.verantwortlich !== fv) return false;
    if (fl && k.land !== fl) return false;
    if (!q) return true;
    return searchHay(k).includes(q);
  });
  sortRows(rows);

  const el = $('kcards');
  if (!rows.length) {
    const leer = !kunden.length;
    el.innerHTML = `<div class="empty"><div class="big">${leer ? 'Noch keine Kunden' : 'Keine Treffer'}</div><div>${leer ? 'Lege deinen ersten Kunden an.' : 'Filter anpassen.'}</div></div>`;
    return;
  }
  const t = today();
  el.innerHTML = rows.map((k, idx) => {
    const over = k.naechster && k.naechster < t && k.status !== 'live';
    const masked = privacy && k.id !== revealedId;
    const revealed = privacy && k.id === revealedId;
    const name = masked ? `Kunde #${esc(k.nr || (idx + 1))}` : (esc(k.kunde) || '—');
    const sub = [k.ap, k.land, k.erp].filter(Boolean).map(esc).join(' · ') || '—';
    return `<div class="card ${masked ? 'blur' : ''} ${revealed ? 'revealed' : ''}" data-id="${esc(k.id)}">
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
    if (!privacy) { openKunde(id); return; }
    if (revealedId === id) {
      openKunde(id);
    } else if (revealedId) {
      toast('Erst die aufgedeckte Karte mit ✕ verbergen');
    } else {
      revealedId = id;
      renderCards();
      toast('Aufgedeckt — erneut klicken zum Öffnen');
    }
  });
  el.querySelectorAll('.card .cardhide').forEach(b => b.onclick = e => {
    e.stopPropagation();
    revealedId = null;
    renderCards();
  });
}

// Kunden-Detail folgt in M6.2b — vorerst Hinweis.
function openKunde(/* id */) {
  toast('Kunden-Detail folgt (M6.2b).');
}

function togglePrivacy() {
  privacy = !privacy;
  revealedId = null;
  const b = $('kprivBtn');
  if (b) { b.classList.toggle('on', privacy); b.setAttribute('aria-pressed', privacy ? 'true' : 'false'); }
  $('kstats').classList.toggle('priv-blur', privacy);
  renderCards();
  toast(privacy ? 'Kundenmodus an — Karten unkenntlich' : 'Kundenmodus aus');
}

async function loadKunden() {
  kunden = await store.listKunden();
}

// Wird beim Anzeigen der Kunden-View aufgerufen (frisch laden + rendern).
export async function renderKunden() {
  try {
    await loadKunden();
    renderStats();
    renderCards();
  } catch (e) {
    toast('Kunden konnten nicht geladen werden.');
    console.error(e);
  }
}

// Einmaliges Wiring (aus app.js init aufgerufen).
export async function initKunden() {
  $('kfStatus').innerHTML = '<option value="">Alle Status</option>' +
    STATUS.map(s => `<option value="${esc(s.id)}">${esc(s.label)}</option>`).join('');
  ['ksearch', 'kfStatus', 'kfVer', 'kfLand'].forEach(id => $(id).addEventListener('input', renderCards));
  $('kfSort').onchange = () => { sortKey = $('kfSort').value; renderCards(); };
  $('ksortDir').onclick = () => { sortDir *= -1; $('ksortDir').textContent = sortDir > 0 ? '↑' : '↓'; renderCards(); };
  $('kprivBtn').onclick = togglePrivacy;
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'p' || e.key === 'P')) {
      e.preventDefault();
      togglePrivacy();
    }
  });
}
