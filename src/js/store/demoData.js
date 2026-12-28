// Beispieldaten: ein voll ausgefüllter, frei erfundener Bestand zum Ausprobieren.
//
// Ziel: Wer die App zum ersten Mal öffnet, sieht JEDES Feld und JEDE Auswahlmöglichkeit
// mindestens einmal benutzt (tests/demo.test.mjs prüft genau das). Zwei Datensätze sind
// komplett ausgefüllt und in der App direkt verlinkt, siehe DEMO_VOLL.
//
// Alle Datumswerte sind relativ zu heute, damit „heute", „überfällig" und der laufende
// Sprint immer stimmen. Mail-Adressen nutzen die reservierte Endung .example, die
// Telefonnummern stammen aus den für Film und Fernsehen freigehaltenen Bereichen.

import { STATUS_START, STATUS_DONE } from '../schema.js';

// Die beiden Datensätze, in denen wirklich alles ausgefüllt ist.
export const DEMO_VOLL = { ticket: 'WEB-1', kunde: '1' };

// Beispiele für gespeicherte Filter-Ansichten (liegen in session.js, nicht im Datenbestand).
export const DEMO_ANSICHTEN = [
  { name: 'Überfällig', filter: { faellig: 'overdue' } },
  { name: 'Dringende Bugs', filter: { typ: 'bug', prio: 'hoch' } },
];

// --- Kleine Helfer für Dateien und Bilder ------------------------------------

function base64(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

// Winziges, gültiges PDF mit ein paar Textzeilen (nur ASCII).
function pdf(zeilen) {
  const text = zeilen.map((z, i) => `BT /F1 ${i ? 12 : 18} Tf 60 ${780 - i * 26} Td (${z}) Tj ET`).join('\n');
  const objekte = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const start = objekte.map((o, i) => { const pos = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return pos; });
  const xref = out.length;
  out += `xref\n0 ${objekte.length + 1}\n0000000000 65535 f \n`;
  out += start.map(p => `${String(p).padStart(10, '0')} 00000 n \n`).join('');
  return out + `trailer\n<< /Size ${objekte.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}

// Zwei gezeichnete Bilder als Foto-Beispiele (kein echtes Foto, keine Rechte Dritter).
const BILD_LADEZEIT = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" font-family="Segoe UI,Arial,sans-serif">
<rect width="640" height="400" fill="#f6f7fb"/><text x="36" y="52" font-size="24" font-weight="700" fill="#1d2333">Ladezeit der Startseite</text>
<text x="36" y="80" font-size="15" fill="#667">Sekunden, je kürzer desto besser</text>
<text x="36" y="150" font-size="17" fill="#1d2333">Januar</text><rect x="130" y="128" width="430" height="32" rx="6" fill="#e2574c"/><text x="572" y="151" font-size="17" fill="#1d2333">4,3</text>
<text x="36" y="210" font-size="17" fill="#1d2333">Februar</text><rect x="130" y="188" width="290" height="32" rx="6" fill="#e9a23b"/><text x="432" y="211" font-size="17" fill="#1d2333">2,9</text>
<text x="36" y="270" font-size="17" fill="#1d2333">März</text><rect x="130" y="248" width="150" height="32" rx="6" fill="#3f9f68"/><text x="292" y="271" font-size="17" fill="#1d2333">1,5</text>
<text x="36" y="350" font-size="15" fill="#667">Beispielbild aus den Demo-Daten</text></svg>`;
const BILD_WARENKORB = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" font-family="Segoe UI,Arial,sans-serif">
<rect width="640" height="400" fill="#e9ecf4"/><rect x="40" y="34" width="560" height="332" rx="14" fill="#fff" stroke="#cdd3e2"/>
<circle cx="64" cy="58" r="6" fill="#e2574c"/><circle cx="84" cy="58" r="6" fill="#e9a23b"/><circle cx="104" cy="58" r="6" fill="#3f9f68"/>
<text x="70" y="116" font-size="22" font-weight="700" fill="#1d2333">Dein Warenkorb</text>
<rect x="70" y="140" width="56" height="56" rx="8" fill="#cfe0ff"/><text x="142" y="174" font-size="17" fill="#1d2333">Laufschuhe, Größe 42</text><text x="500" y="174" font-size="17" fill="#1d2333">79,90 €</text>
<rect x="70" y="212" width="500" height="60" rx="8" fill="#fdeceb" stroke="#e2574c" stroke-dasharray="6 5"/><text x="92" y="248" font-size="17" fill="#b3362c">Hier fehlt der zweite Artikel (Regenjacke)</text>
<text x="70" y="320" font-size="19" font-weight="700" fill="#1d2333">Summe</text><text x="500" y="320" font-size="19" font-weight="700" fill="#1d2333">79,90 €</text></svg>`;

// --- Bestand -----------------------------------------------------------------
// Bekommt seine Bausteine vom Store gereicht, damit diese Datei nichts über das
// Speichern wissen muss: leer() = leerer Bestand, uid(), normalizeTicket().
export function baueDemoBestand({ leer, uid, normalizeTicket }) {
  const jetzt = Date.now();
  const vor = (tage, minuten = 0) => new Date(jetzt - tage * 864e5 - minuten * 6e4).toISOString();
  // Kalendertag in Ortszeit: tag(2) = vorgestern, tag(-3) = in drei Tagen.
  const tag = n => {
    const d = new Date(); d.setDate(d.getDate() - n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const std = h => Math.round(h * 3600);
  const data = leer();

  // --- Teams: Name, Bereiche, Häkchen „Customer Success" ---
  const team = (name, bereiche, kundenzugriff = false) => {
    const t = { id: uid(), name, bereiche, kundenzugriff, created_at: vor(120) };
    data.teams.push(t);
    return t.id;
  };
  const CS = team('Customer Success', ['Onboarding', 'Vertrag', 'Schulung', 'Sonstiges'], true);
  const TECH = team('Technik', ['Datenbank', 'Netzwerk', 'Server', 'Frontend', 'API']);
  const VERTRIEB = team('Vertrieb', ['Leads', 'Angebote', 'Demo']);

  // --- Personen: Name, E-Mail, Teams ---
  const person = (name, email, teams) => data.personen.push({ id: uid(), name, email, aktiv: true, teams, created_at: vor(120) });
  person('A. Berger', 'a.berger@firma.example', [CS, TECH]);     // sieht alles
  person('T. Klein', 't.klein@firma.example', [TECH]);           // sieht keine Kundennotizen
  person('S. Wagner', 's.wagner@firma.example', [TECH]);
  person('R. Yilmaz', 'r.yilmaz@firma.example', [TECH]);
  person('M. Schmidt', 'm.schmidt@firma.example', [CS]);
  person('L. Hofer', 'l.hofer@firma.example', [CS, VERTRIEB]);
  person('J. Brandt', 'j.brandt@firma.example', [VERTRIEB]);
  person('C. Sommer', 'c.sommer@firma.example', [CS]);           // reduzierte Maske bei Technik-Tickets

  // --- Projekte ---
  const projekt = (key, name, beschreibung, alter) => {
    const p = { id: uid(), key, name, beschreibung, created_at: vor(alter) };
    data.projekte.push(p);
    return p.id;
  };
  const WEB = projekt('WEB', 'Website Relaunch', 'Neuer Webauftritt mit Online-Shop.', 90);
  const APP = projekt('APP', 'Mobile App', 'App für iPhone und Android.', 70);
  const ERP = projekt('ERP', 'ERP-Anbindung', 'Schnittstellen zu den Systemen der Kunden.', 40);

  // --- Sprints: abgeschlossen, aktiv und geplant ---
  const sprint = (projekt_id, name, start, ende, status) => {
    const s = { id: uid(), projekt_id, name, start: tag(start), ende: tag(ende), status, created_at: vor(start + 2) };
    data.sprints.push(s);
    return s.id;
  };
  const WEB23 = sprint(WEB, 'Sprint 23', 28, 15, 'abgeschlossen');
  const WEB24 = sprint(WEB, 'Sprint 24', 8, -5, 'aktiv');
  const WEB25 = sprint(WEB, 'Sprint 25', -6, -19, 'geplant');
  const APP5 = sprint(APP, 'App Sprint 5', 6, -7, 'aktiv');
  const ERP1 = sprint(ERP, 'ERP Kickoff', -3, -16, 'geplant');

  // --- Kunden-IDs vorab, damit Tickets darauf zeigen können ---
  const K = Object.fromEntries(['muster', 'cafe', 'nordsee', 'alpenhof', 'techparts', 'praxis', 'buch', 'stadtwerke'].map(k => [k, uid()]));

  // --- Tickets ---
  // weg: [[Status, vor x Tagen], …] — daraus entstehen Statusverlauf und Zeitstempel,
  // auf denen Reports und Burndown aufbauen.
  const nr = {};
  function ticket(projekt_id, o) {
    nr[projekt_id] = (nr[projekt_id] || 0) + 1;
    const { alter = 9, weg = [], ...felder } = o;
    const created_at = vor(alter);
    const t = normalizeTicket({
      ...felder, id: uid(), projekt_id, nr: nr[projekt_id], reihenfolge: nr[projekt_id],
      status: 'backlog', created_at, updated_at: created_at,
    });
    for (const [status, tage] of weg) {
      const at = vor(tage, nr[projekt_id]);
      data.transitions.push({ id: uid(), ticket_id: t.id, feld: 'status', von: t.status, nach: status, at, by: o.zustaendig || 'A. Berger' });
      if (status === STATUS_START && t.started_at == null) t.started_at = at;
      t.completed_at = status === STATUS_DONE ? at : null;
      t.status = status;
      t.updated_at = at;
    }
    data.tickets.push(t);
    return t;
  }
  const liste = (...punkte) => punkte.map(p => ({ id: uid(), text: p.replace(/^x /, ''), erledigt: p.startsWith('x ') }));
  const datei = (name, type, inhalt, tage) => ({ id: uid(), name, type, size: new TextEncoder().encode(inhalt).length, data: `data:${type};base64,${base64(inhalt)}`, at: vor(tage) });
  const foto = (name, svg, tage) => ({ id: uid(), name, data: `data:image/svg+xml;base64,${base64(svg)}`, at: vor(tage) });
  const zeit = (t, stunden, tage, kommentar, by) => data.worklogs.push({ id: uid(), ticket_id: t.id, sekunden: std(stunden), started_at: tag(tage), kommentar, by: by || t.zustaendig, created_at: vor(tage, 30) });
  const notiz = (t, text, tage, by) => data.kommentare.push({ id: uid(), ticket_id: t.id, text, by, created_at: vor(tage, 15) });

  // WEB-1: das Beispiel mit ALLEN Feldern (siehe DEMO_VOLL).
  const voll = ticket(WEB, {
    typ: 'aufgabe', titel: 'Monatlicher Shop-Check: Updates, Backup, Ladezeit', prioritaet: 'hoch',
    beschreibung: 'Einmal im Monat wird der Shop **komplett durchgesehen**.\n\nDazu gehört:\n- Updates einspielen\n- Backup *wirklich* zurückspielen, nicht nur anlegen\n- Ladezeit messen mit `npm run ladezeit`\n\nHintergrund steht in der [Wartungsanleitung](https://example.com/wartung).',
    zustaendig: 'A. Berger', labels: ['wartung', 'shop', 'sicherheit'], sprint_id: WEB24, team_id: TECH, kategorie: 'Server',
    kunde_id: K.muster, faellig: tag(-2), betrag: 480.5, wiederkehr: 'monatlich', schaetzung_sek: std(6),
    checkliste: liste('x Updates eingespielt', 'x Backup angelegt', 'x Ladezeit gemessen', 'Backup testweise zurückgespielt', 'Bericht an den Kunden geschickt'),
    fotos: [foto('Ladezeit.svg', BILD_LADEZEIT, 2), foto('Warenkorb.svg', BILD_WARENKORB, 1)],
    anhaenge: [
      datei('Wartungsbericht.pdf', 'application/pdf', pdf(['Wartungsbericht', 'Kunde: Mustermann Logistik GmbH', 'Updates: erledigt', 'Backup: angelegt, Test steht noch aus', 'Ladezeit: 1,5 Sekunden', 'Beispieldatei aus den Demo-Daten']), 2),
      datei('Messwerte.csv', 'text/csv', 'Monat;Ladezeit (s);Ausfälle\nJanuar;4,3;2\nFebruar;2,9;1\nMärz;1,5;0\n', 2),
      datei('Notizen.txt', 'text/plain', 'Beim nächsten Mal zuerst das Backup prüfen, dann die Updates.\n', 1),
    ],
    alter: 12, weg: [['todo', 9], ['in_arbeit', 4]],
  });
  zeit(voll, 1.5, 4, 'Updates eingespielt'); zeit(voll, 1, 3, 'Backup angelegt'); zeit(voll, 0.75, 1, 'Ladezeit gemessen', 'S. Wagner');
  notiz(voll, 'Ladezeit ist von 4,3 auf **1,5 Sekunden** gesunken.', 2, 'S. Wagner');
  notiz(voll, 'Backup-Test mache ich, sobald der Speicherplatz erweitert ist (siehe *Abhängigkeiten*).', 1, 'A. Berger');

  const warenkorb = ticket(WEB, { typ: 'bug', titel: 'Warenkorb verliert Artikel', prioritaet: 'hoch', beschreibung: 'Legt man **zwei** Artikel in den Warenkorb und lädt die Seite neu, ist nur noch einer da.\n\n- Tritt nur ohne Anmeldung auf\n- In allen Browsern gleich', zustaendig: 'S. Wagner', labels: ['shop', 'kritisch'], sprint_id: WEB24, team_id: TECH, kategorie: 'Datenbank', kunde_id: K.muster, faellig: tag(1), betrag: 2400, schaetzung_sek: std(8),
    checkliste: liste('x Fehler nachgestellt', 'x Ursache gefunden', 'x Korrektur geschrieben', 'Vom Kunden bestätigt'), fotos: [foto('Fehler im Warenkorb.svg', BILD_WARENKORB, 6)],
    anhaenge: [datei('Fehlerliste.csv', 'text/csv', 'Bestellung;Artikel;Ursache\n10231;Schuhe;Zwischenspeicher\n10244;Jacke;Zeitüberschreitung\n', 6)], alter: 11, weg: [['todo', 9], ['in_arbeit', 6], ['review', 1]] });
  zeit(warenkorb, 3, 6, 'Nachgestellt und Ursache eingegrenzt'); zeit(warenkorb, 4, 2, 'Korrektur und Tests');
  notiz(warenkorb, 'Tritt nur beim Einkauf ohne Konto auf. Der **Zwischenspeicher** ist verdächtig.', 5, 'S. Wagner');
  notiz(warenkorb, 'Mit Frau Schulz gesprochen: hat Vorrang.', 2, 'A. Berger');

  const login = ticket(WEB, { typ: 'aufgabe', titel: 'Anmeldung mit zweitem Faktor', prioritaet: 'hoch', beschreibung: 'Anmeldung zusätzlich mit einem Code aus einer Authenticator-App absichern.', zustaendig: 'T. Klein', labels: ['sicherheit'], sprint_id: WEB24, team_id: TECH, kategorie: '', schaetzung_sek: std(5), faellig: tag(-4), alter: 11, weg: [['todo', 9], ['in_arbeit', 5]] });
  zeit(login, 3, 5, 'Ablauf aufgebaut'); zeit(login, 3.5, 2, 'Code-Prüfung eingebaut');
  notiz(login, 'Ersatz-Codes für ein verlorenes Handy folgen noch. Schätzung war zu knapp.', 2, 'T. Klein');
  const menue = ticket(WEB, { typ: 'bug', titel: 'Menü auf dem Handy klemmt', prioritaet: 'mittel', zustaendig: 'R. Yilmaz', labels: ['frontend', 'mobil'], sprint_id: WEB24, team_id: TECH, kategorie: 'Frontend', faellig: tag(2), alter: 10, weg: [['todo', 7], ['in_arbeit', 3]] });
  zeit(menue, 1.25, 3, 'Auf drei Geräten getestet');
  ticket(WEB, { typ: 'story', titel: 'Newsletter mit Bestätigungs-Mail', prioritaet: 'niedrig', beschreibung: 'Als Besucher möchte ich den Newsletter bestellen und jederzeit wieder abbestellen können.', zustaendig: 'M. Schmidt', labels: ['marketing'], sprint_id: WEB24, team_id: CS, kategorie: 'Sonstiges', alter: 9, weg: [['todo', 6]] });
  const bilder = ticket(WEB, { typ: 'aufgabe', titel: 'Produktbilder automatisch verkleinern', prioritaet: 'mittel', zustaendig: 'S. Wagner', labels: ['ladezeit'], sprint_id: WEB24, team_id: TECH, kategorie: 'API', alter: 9, weg: [['todo', 7], ['in_arbeit', 4], ['blockiert', 2]] });
  notiz(bilder, 'Wartet auf mehr Speicherplatz.', 2, 'S. Wagner');
  const merkzettel = ticket(WEB, { typ: 'story', titel: 'Merkzettel für angemeldete Kunden', prioritaet: 'mittel', zustaendig: 'R. Yilmaz', labels: ['shop'], sprint_id: WEB24, team_id: TECH, kategorie: 'Frontend', schaetzung_sek: std(6), alter: 10, weg: [['todo', 8], ['in_arbeit', 6], ['review', 2]] });
  zeit(merkzettel, 5, 4, 'Oberfläche und Speichern');
  const speicher = ticket(WEB, { typ: 'aufgabe', titel: 'Speicherplatz auf dem Server erweitern', prioritaet: 'hoch', zustaendig: 'T. Klein', labels: ['server'], sprint_id: WEB24, team_id: TECH, kategorie: 'Server', betrag: 120, faellig: tag(0), alter: 6, weg: [['todo', 3]] });
  const spam = ticket(WEB, { typ: 'aufgabe', titel: 'Kontaktformular mit Spam-Schutz', prioritaet: 'mittel', zustaendig: 'R. Yilmaz', labels: ['frontend'], sprint_id: WEB24, team_id: TECH, kategorie: 'Frontend', alter: 11, weg: [['todo', 9], ['in_arbeit', 7], ['review', 6], ['erledigt', 5]] });
  zeit(spam, 2.5, 6, 'Formular abgesichert');
  const versand = ticket(WEB, { typ: 'bug', titel: 'Falsche Versandkosten nach Österreich', prioritaet: 'hoch', zustaendig: 'S. Wagner', labels: ['shop'], sprint_id: WEB24, team_id: TECH, kategorie: 'Datenbank', kunde_id: K.alpenhof, alter: 10, weg: [['todo', 8], ['in_arbeit', 5], ['erledigt', 3]] });
  zeit(versand, 1.5, 4, 'Tabelle korrigiert');
  const recht = ticket(WEB, { typ: 'aufgabe', titel: 'Impressum und Datenschutz aktualisieren', prioritaet: 'niedrig', zustaendig: 'M. Schmidt', labels: ['recht'], sprint_id: WEB24, team_id: CS, kategorie: 'Vertrag', alter: 9, weg: [['todo', 7], ['in_arbeit', 2], ['erledigt', 1]] });
  zeit(recht, 1, 2, 'Texte abgestimmt');
  ticket(WEB, { typ: 'story', titel: 'Suchvorschläge beim Tippen', prioritaet: 'niedrig', labels: ['shop'], sprint_id: WEB24, team_id: TECH, kategorie: 'API', alter: 6 });

  // Abgeschlossener Sprint: liefert Durchlaufzeiten für die Reports.
  const checkout = ticket(WEB, { typ: 'bug', titel: 'Kasse bricht auf dem iPhone ab', prioritaet: 'hoch', zustaendig: 'T. Klein', labels: ['shop', 'mobil'], sprint_id: WEB23, team_id: TECH, kategorie: 'Frontend', kunde_id: K.muster, alter: 29, weg: [['todo', 27], ['in_arbeit', 25], ['review', 21], ['erledigt', 19]] });
  zeit(checkout, 4, 24, 'Fehler gesucht'); zeit(checkout, 2, 21, 'Korrektur und Tests');
  const cookie = ticket(WEB, { typ: 'aufgabe', titel: 'Cookie-Hinweis einbauen', prioritaet: 'mittel', zustaendig: 'A. Berger', labels: ['recht'], sprint_id: WEB23, team_id: CS, kategorie: 'Vertrag', alter: 28, weg: [['todo', 26], ['in_arbeit', 24], ['erledigt', 17]] });
  zeit(cookie, 3, 20, 'Hinweis eingebaut');
  // Geplanter Sprint und Backlog ohne Sprint.
  ticket(WEB, { typ: 'story', titel: 'Zahlung auf Rechnung', prioritaet: 'mittel', zustaendig: 'S. Wagner', labels: ['shop'], sprint_id: WEB25, team_id: TECH, kategorie: 'API', betrag: 3200, schaetzung_sek: std(16), alter: 5 });
  ticket(WEB, { typ: 'aufgabe', titel: 'Kundenbewertungen anzeigen', prioritaet: 'niedrig', sprint_id: WEB25, team_id: TECH, kategorie: 'Frontend', alter: 4 });
  ticket(WEB, { typ: 'story', titel: 'Dunkles Design für den Shop', prioritaet: 'niedrig', labels: ['frontend'], alter: 24 });
  ticket(WEB, { typ: 'aufgabe', titel: 'Besser gefunden werden in Suchmaschinen', prioritaet: 'niedrig', zustaendig: 'M. Schmidt', labels: ['marketing'], alter: 19 });
  // Vertrieb und Schulung, ohne Sprint.
  ticket(WEB, { typ: 'aufgabe', titel: 'Angebot für Alpenhof Hotels schreiben', prioritaet: 'hoch', zustaendig: 'J. Brandt', labels: ['angebot'], team_id: VERTRIEB, kategorie: 'Angebote', kunde_id: K.alpenhof, faellig: tag(1), betrag: 4500, alter: 5, weg: [['todo', 3]] });
  ticket(WEB, { typ: 'aufgabe', titel: 'Schulung für das Café-Team', prioritaet: 'mittel', zustaendig: 'L. Hofer', labels: ['schulung'], team_id: CS, kategorie: 'Schulung', kunde_id: K.cafe, faellig: tag(-3), alter: 5, weg: [['todo', 4]] });
  // Archiviert: nur über den Archiv-Knopf sichtbar.
  ticket(WEB, { typ: 'aufgabe', titel: 'Alte Testseite abschalten', prioritaet: 'niedrig', zustaendig: 'T. Klein', team_id: TECH, kategorie: 'Server', archiviert: true, alter: 60, weg: [['todo', 55], ['in_arbeit', 50], ['erledigt', 48]] });

  // APP: hier ist die Spalte „In Arbeit" absichtlich über ihrem Limit.
  const push = ticket(APP, { typ: 'bug', titel: 'Benachrichtigungen kommen nicht an', prioritaet: 'hoch', zustaendig: 'R. Yilmaz', labels: ['mobil'], sprint_id: APP5, team_id: TECH, kategorie: 'Netzwerk', kunde_id: K.nordsee, faellig: tag(0), betrag: 1800, schaetzung_sek: std(6), alter: 7, weg: [['todo', 5], ['in_arbeit', 2]] });
  zeit(push, 2.5, 2, 'Verbindung zum Dienst geprüft');
  notiz(push, 'Die Zugangsdaten vom Kunden stehen noch aus.', 1, 'R. Yilmaz');
  const absturz = ticket(APP, { typ: 'bug', titel: 'Absturz beim Anmelden (Android)', prioritaet: 'hoch', zustaendig: 'S. Wagner', labels: ['mobil', 'kritisch'], sprint_id: APP5, team_id: TECH, kategorie: '', alter: 7, weg: [['todo', 4], ['blockiert', 1]] });
  notiz(absturz, 'Hängt an den Benachrichtigungen, siehe Abhängigkeit.', 1, 'S. Wagner');
  ticket(APP, { typ: 'aufgabe', titel: 'Begrüßungs-Bildschirme', prioritaet: 'mittel', zustaendig: 'M. Schmidt', sprint_id: APP5, team_id: CS, kategorie: 'Onboarding', kunde_id: K.alpenhof, checkliste: liste('x Texte fertig', 'Bilder', 'Übersetzung'), alter: 7, weg: [['todo', 3]] });
  ticket(APP, { typ: 'story', titel: 'App ohne Internet nutzen', prioritaet: 'mittel', zustaendig: 'T. Klein', sprint_id: APP5, team_id: TECH, kategorie: 'API', schaetzung_sek: std(16), alter: 7, weg: [['todo', 5], ['in_arbeit', 3]] });
  ticket(APP, { typ: 'story', titel: 'Lieferscheine mit der Kamera scannen', prioritaet: 'mittel', zustaendig: 'A. Berger', sprint_id: APP5, team_id: TECH, kategorie: 'Frontend', kunde_id: K.muster, alter: 7, weg: [['todo', 5], ['in_arbeit', 2]] });
  ticket(APP, { typ: 'aufgabe', titel: 'Schriftgröße einstellbar machen', prioritaet: 'niedrig', zustaendig: 'R. Yilmaz', sprint_id: APP5, team_id: TECH, kategorie: 'Frontend', alter: 7, weg: [['todo', 4], ['in_arbeit', 1]] });
  ticket(APP, { typ: 'aufgabe', titel: 'Neues App-Symbol', prioritaet: 'niedrig', zustaendig: 'S. Wagner', sprint_id: APP5, team_id: TECH, kategorie: 'Frontend', alter: 7, weg: [['todo', 5], ['in_arbeit', 3], ['review', 1]] });
  ticket(APP, { typ: 'aufgabe', titel: 'Version 2.3 veröffentlichen', prioritaet: 'mittel', zustaendig: 'T. Klein', sprint_id: APP5, team_id: TECH, kategorie: 'Server', alter: 7, weg: [['todo', 5], ['in_arbeit', 4], ['erledigt', 2]] });
  ticket(APP, { typ: 'aufgabe', titel: 'Bilder für den App-Store', prioritaet: 'niedrig', zustaendig: 'J. Brandt', team_id: VERTRIEB, kategorie: 'Demo', alter: 12 });
  ticket(APP, { typ: 'bug', titel: 'VPN-Verbindung bricht ab', prioritaet: 'hoch', zustaendig: 'R. Yilmaz', team_id: TECH, kategorie: 'Netzwerk', kunde_id: K.techparts, alter: 20, weg: [['todo', 18], ['in_arbeit', 16], ['blockiert', 15]] });

  // ERP: geplanter Sprint und wiederkehrende Aufgaben.
  ticket(ERP, { typ: 'aufgabe', titel: 'SAP-Schnittstelle beschreiben', prioritaet: 'hoch', zustaendig: 'A. Berger', labels: ['schnittstelle'], sprint_id: ERP1, team_id: TECH, kategorie: 'API', kunde_id: K.muster, faellig: tag(-5), betrag: 9500, anhaenge: [datei('Anforderungen.csv', 'text/csv', 'Modul;Priorität\nFinanzen;Hoch\nMaterial;Mittel\nVertrieb;Niedrig\n', 4)], alter: 6, weg: [['todo', 3]] });
  ticket(ERP, { typ: 'aufgabe', titel: 'Datenmodell abstimmen', prioritaet: 'mittel', zustaendig: 'S. Wagner', sprint_id: ERP1, team_id: TECH, kategorie: 'Datenbank', kunde_id: K.stadtwerke, alter: 5 });
  ticket(ERP, { typ: 'story', titel: 'Rollen und Rechte', prioritaet: 'mittel', alter: 8 });
  ticket(ERP, { typ: 'aufgabe', titel: 'Wochenbericht an die Kunden', prioritaet: 'mittel', zustaendig: 'L. Hofer', team_id: CS, kategorie: 'Sonstiges', wiederkehr: 'woechentlich', faellig: tag(-1), alter: 6, weg: [['todo', 5]] });
  ticket(ERP, { typ: 'aufgabe', titel: 'Rechnung für den Wartungsvertrag', prioritaet: 'mittel', zustaendig: 'A. Berger', labels: ['rechnung'], team_id: CS, kategorie: 'Vertrag', kunde_id: K.nordsee, wiederkehr: 'quartalsweise', betrag: 890, faellig: tag(-12), alter: 10, weg: [['todo', 8]] });
  ticket(ERP, { typ: 'aufgabe', titel: 'Software-Lizenzen verlängern', prioritaet: 'niedrig', zustaendig: 'T. Klein', team_id: TECH, kategorie: 'Server', wiederkehr: 'jaehrlich', betrag: 1490, faellig: tag(-20), alter: 9 });
  const fehlerimport = ticket(ERP, { typ: 'bug', titel: 'Datenimport bricht bei Umlauten ab', prioritaet: 'hoch', zustaendig: 'S. Wagner', labels: ['schnittstelle', 'kritisch'], team_id: TECH, kategorie: 'Datenbank', kunde_id: K.stadtwerke, faellig: tag(-1), alter: 6, weg: [['todo', 5], ['in_arbeit', 1]] });
  zeit(fehlerimport, 2, 1, 'Fehlerhafte Datei untersucht');

  // Abhängigkeiten: „blockiert von" (die Gegenrichtung zeigt das andere Ticket).
  voll.blockiert_von = [speicher.id];
  bilder.blockiert_von = [speicher.id];
  absturz.blockiert_von = [push.id];

  // --- Kunden ---
  const gespraech = (tage, kanal, text, qa) => ({ id: uid(), datum: tag(tage), kanal, text, ...(qa ? { qa: qa.map(([frage, antwort]) => ({ frage, antwort })) } : {}) });
  const todo = (text, tage, erledigt = false) => ({ id: uid(), text, erledigt, faellig: tag(tage) });
  data.kunden = [
    // Nr. 1: der Beispiel-Kunde mit ALLEN Feldern (siehe DEMO_VOLL).
    { id: K.muster, nr: '1', kunde: 'Mustermann Logistik GmbH', verantwortlich: 'A. Berger', status: 'umsetzung', ampel: 'gelb',
      ap: 'Frau Schulz', kanal: '+49 30 23125 100', letzter: tag(1), naechster: tag(0), sw: 'einrichtung', importer: 'arbeit', bpmn: 'fertig',
      lagerort: '\\\\server\\kunden\\mustermann', prio: 'hoch', erp: 'SAP', land: 'DE',
      userstory: 'Wareneingang automatisch erfassen: Lieferschein scannen, Bestand buchen.', notizen: 'Wichtigster Kunde. Will vor der Hauptsaison fertig sein, Freigaben laufen über Frau Schulz.',
      gespraeche: [
        gespraech(16, 'vorort', 'Auftakt im Lager: Ablauf vom Wareneingang bis zur Buchung angesehen.'),
        gespraech(10, 'telefon', 'Budget bestätigt, Testdaten kommen per Mail.'),
        gespraech(4, 'teams', 'Zwischenstand gezeigt: Datenimport zu 70 % fertig.'),
        gespraech(1, 'email', 'Offene Punkte vor dem Start', [['Wann kommen die Testdaten?', 'Bis Freitag'], ['Wer macht die Abnahme?', ''], ['Wie viele Personen brauchen einen Zugang?', 'Zwölf']]),
      ],
      todos: [todo('Liste der Artikelnummern anfordern', 4, true), todo('Zugänge für zwölf Personen anlegen', 1), todo('Abnahme-Termin vorschlagen', 0), todo('Schulung vorbereiten', -6)] },
    { id: K.cafe, nr: '2', kunde: 'Café Sonnenschein', verantwortlich: 'M. Schmidt', status: 'onboarding', ampel: 'gruen',
      ap: 'Tina Klein', kanal: 'hallo@cafe-sonnenschein.example', letzter: tag(5), naechster: tag(0), sw: 'nicht', importer: 'na', bpmn: 'offen',
      lagerort: '', prio: 'mittel', erp: 'Lexware', land: 'AT', userstory: '', notizen: 'Wünscht sich ein Werkzeug für Reservierungen.',
      gespraeche: [gespraech(5, 'email', 'Wünsche für die Reservierungen gesammelt.')], todos: [todo('Termin für den Einstieg abstimmen', 0)] },
    { id: K.nordsee, nr: '3', kunde: 'Nordsee Reederei AG', verantwortlich: 'A. Berger', status: 'live', ampel: 'gruen',
      ap: 'Herr Petersen', kanal: '+49 40 66969 200', letzter: tag(20), naechster: tag(-6), sw: 'laeuft', importer: 'fertig', bpmn: 'fertig',
      lagerort: '\\\\server\\kunden\\nordsee', prio: 'mittel', erp: 'Microsoft Dynamics', land: 'DE', userstory: 'Frachtpapiere digital ablegen', notizen: 'Läuft stabil. Wartungsvertrag aktiv.',
      gespraeche: [gespraech(20, 'vorort', 'Rückblick auf das Quartal, sehr zufrieden.')], todos: [todo('Wartungsbericht senden', -6)] },
    { id: K.alpenhof, nr: '4', kunde: 'Alpenhof Hotels GmbH', verantwortlich: 'L. Hofer', status: 'test', ampel: 'gelb',
      ap: 'Frau Gruber', kanal: 'gruber@alpenhof.example', letzter: tag(4), naechster: tag(-2), sw: 'einrichtung', importer: 'arbeit', bpmn: 'arbeit',
      lagerort: '', prio: 'hoch', erp: 'Protel', land: 'AT', userstory: 'Gäste-App mit Zimmerservice', notizen: 'Angebot für die Erweiterung steht noch aus.',
      gespraeche: [gespraech(4, 'teams', 'Bildschirme der App abgestimmt, Angebot angefragt.')], todos: [todo('Angebot fertigstellen', 1)] },
    { id: K.techparts, nr: '5', kunde: 'TechParts Musterhandel GmbH', verantwortlich: 'R. Yilmaz', status: 'onhold', ampel: 'rot',
      ap: 'Herr Vogel', kanal: '+49 89 99998 300', letzter: tag(40), naechster: '', sw: 'einrichtung', importer: 'offen', bpmn: 'offen',
      lagerort: '', prio: 'niedrig', erp: 'Sage', land: 'DE', userstory: '', notizen: 'Pausiert, bis das Budget freigegeben ist.',
      gespraeche: [gespraech(40, 'telefon', 'Projekt ruht vorerst, das Budget fehlt.')], todos: [todo('Nachfragen, ob das Budget da ist', -20)] },
    { id: K.praxis, nr: '6', kunde: 'Praxis Dr. Meyer', verantwortlich: 'M. Schmidt', status: 'test', ampel: 'gruen',
      ap: 'Dr. Meyer', kanal: 'empfang@praxis-meyer.example', letzter: tag(1), naechster: tag(-9), sw: 'laeuft', importer: 'na', bpmn: 'fertig',
      lagerort: '', prio: 'mittel', erp: 'keins', land: 'DE', userstory: 'Termine online buchen', notizen: 'Testet die Terminbuchung.',
      gespraeche: [gespraech(1, 'email', 'Testzugang verschickt.')], todos: [todo('Rückmeldung zum Test einholen', -9)] },
    { id: K.buch, nr: '7', kunde: 'Buchhandlung Seitenweise', verantwortlich: 'L. Hofer', status: 'neu', ampel: '',
      ap: 'Herr Keller', kanal: '', letzter: '', naechster: tag(-4), sw: 'nicht', importer: 'offen', bpmn: 'offen',
      lagerort: '', prio: 'niedrig', erp: '', land: 'CH', userstory: '', notizen: 'Frisch angelegt: So sieht ein Kunde mit wenigen Angaben aus.', gespraeche: [], todos: [] },
    { id: K.stadtwerke, nr: '8', kunde: 'Stadtwerke Musterstadt', verantwortlich: 'A. Berger', status: 'umsetzung', ampel: 'rot',
      ap: 'Frau Lindner', kanal: '+49 221 4710 400', letzter: tag(6), naechster: tag(2), sw: 'fehler', importer: 'arbeit', bpmn: 'arbeit',
      lagerort: '\\\\server\\kunden\\stadtwerke', prio: 'hoch', erp: 'SAP', land: 'DE', userstory: 'Zählerstände übernehmen', notizen: 'Datenimport fällt aus, Rückruf ist überfällig.',
      gespraeche: [gespraech(6, 'telefon', 'Störung gemeldet', [['Seit wann tritt der Fehler auf?', 'Seit dem letzten Update'], ['Gibt es eine Beispieldatei?', '']])], todos: [todo('Rückruf bei Frau Lindner', 2)] },
  ];

  // --- Vorlagen ---
  data.vorlagen = [
    { id: uid(), name: 'Fehlermeldung', created_at: vor(60), vorlage: { typ: 'bug', prioritaet: 'hoch', team_id: TECH, kategorie: '', labels: ['fehler'], beschreibung: 'So lässt sich der Fehler nachstellen:\n- \n- \n\n**Erwartet:** \n**Tatsächlich:** ', checkliste: [{ text: 'Fehler nachgestellt' }, { text: 'Ursache gefunden' }, { text: 'Korrektur getestet' }] } },
    { id: uid(), name: 'Neuer Kunde: Einstieg', created_at: vor(60), vorlage: { typ: 'aufgabe', prioritaet: 'mittel', team_id: CS, kategorie: 'Onboarding', labels: ['einstieg'], beschreibung: 'Alle Schritte vom ersten Termin bis zum Start.', checkliste: [{ text: 'Erster Termin' }, { text: 'Zugänge angelegt' }, { text: 'Schulung geplant' }, { text: 'Start freigegeben' }] } },
  ];

  return data;
}
