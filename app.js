(() => {
  'use strict';

  // Muss mit der VERSION in sw.js übereinstimmen. Wird oben rechts angezeigt,
  // damit sofort erkennbar ist, welche Fassung wirklich läuft.
  const APP_VERSION = 'v143';

  const VERSCHLUESSELT_URL = 'data/verschluesselt.json';
  const DATA_URL = 'data/dashboard.json';
  const KALENDER_URL = 'data/kalender.json';
  const SCHULKALENDER_URL = 'data/schulkalender.json';
  const KALENDER1_URL = 'data/kalender1.json';
  const ARBEIT_URL = 'data/arbeit.json';
  const TIMETABLE_URL = 'data/timetables.json';
  const MNSPRO_URL = 'data/mnspro.json';
  const VERTRETUNGEN_URL = 'data/vertretungen.json';
  // Öffentlicher Startknopf der Google-Apps-Script-Web-App (endet auf /exec).
  // Der eigentliche GitHub-Token liegt ausschließlich in Apps Script.
  const SYNC_TRIGGER_URL = 'https://script.google.com/macros/s/AKfycbzhFPmjBYf6uni-HxIapqR2bs6xjbSKOZjVG6Rr8cdVBsGxJjkORKkElkjRruVt0vZF/exec';
  const SYNC_URL_KEY = 'familien-dashboard.sync-url';
  const SYNC_START_KEY = 'familien-dashboard.sync-start';
  const SYNC_SPERRE_MS = 3 * 60 * 1000;
  const FILTER_KEY = 'familien-dashboard.filter';
  const SOLO_KEY = 'familien-dashboard.solo';
  const VIEW_KEY = 'familien-dashboard.view';
  const PERSONEN_KEY = 'familien-dashboard.personen';
  const FILTER_COLLAPSED_KEY = 'familien-dashboard.filter-collapsed';
  const ZOOM_KEY = 'familien-dashboard.zoom';
  const NOTIFY_KEY = 'familien-dashboard.notify-anfahrt';
  const ZOOM_MIN = 0.7;
  const ZOOM_MAX = 1.5;

  const FARBEN = ['#6ea8ff', '#ff5c8a', '#a78bfa', '#ff9f43', '#35d0a5', '#4ec5d4', '#f5b942'];
  const ALLE_FARBE = '#cbd5e1';
  // Eine Stunde bekommt 120 px: genug für Fach, Quellen und die erste Raum-/Ortzeile.
  const PX_PRO_MINUTE = 2;
  const KARTEN_MINUTEN = 30;
  const MIN_KARTEN_HOEHE = 24;

  const SOURCES = {
    calendar: { label: 'Kalender', icon: '📅', color: '#6ea8ff' },
    timetable: { label: 'Stundenplan', icon: '📚', color: '#35d0a5' },
    pdf: { label: 'PDF', icon: '📄', color: '#f5b942' },
    substitution: { label: 'Vertretung', icon: '🔄', color: '#ff5f6d' },
    weg: { label: 'Weg', icon: '🚲', color: '#4ec5d4' }
  };
  const MNS_URL = 'https://my.mnspro.cloud';

  const WEEKDAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
  const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  const WOCHENTAGE = { Mo: 1, Di: 2, Mi: 3, Do: 4, Fr: 5 };
  // Startzeiten der Schulstunden. Manche Systeme beginnen die 3./4. Stunde fünf Minuten später.
  const STUNDEN_STARTZEITEN = {
    '08:00': 1, '08:50': 2, '09:55': 3, '10:05': 3, '10:45': 4, '10:55': 4,
    '11:55': 5, '12:45': 6, '13:35': 7, '14:25': 8, '15:15': 9, '16:10': 10
  };
  const SCHULSTUNDEN_QUELLEN = ['timetable', 'mnspro', 'substitution'];

  const ANSICHTEN = ['yesterday', 'today', 'tomorrow', 'week-prev', 'week', 'week-next'];
  const TAGE_OFFSET = { yesterday: -1, today: 0, tomorrow: 1 };

  const elements = {
    filterPanel: document.getElementById('filterPanel'),
    filterBar: document.getElementById('filterBar'),
    filterHint: document.getElementById('filterHint'),
    filterTip: document.getElementById('filterTip'),
    filterToggle: document.getElementById('filterToggle'),
    dateLine: document.getElementById('dateLine'),
    statusLine: document.getElementById('statusLine'),
    quellenSection: document.getElementById('quellenSection'),
    warningSection: document.getElementById('warningSection'),
    noticeSection: document.getElementById('noticeSection'),
    content: document.getElementById('content'),
    zeitPrev: document.getElementById('zeitPrev'),
    zeitHeute: document.getElementById('zeitHeute'),
    zeitNext: document.getElementById('zeitNext'),
    modusTag: document.getElementById('modusTag'),
    modusWoche: document.getElementById('modusWoche'),
    personenToggle: document.getElementById('personenToggle'),
    installBtn: document.getElementById('installBtn'),
    refreshBtn: document.getElementById('refreshBtn'),
    syncLine: document.getElementById('syncLine'),
    toast: document.getElementById('toast'),
    activityLog: document.getElementById('activityLog'),
    unlockPanel: document.getElementById('unlockPanel'),
    unlockForm: document.getElementById('unlockForm'),
    passwordInput: document.getElementById('passwordInput'),
    unlockCancel: document.getElementById('unlockCancel'),
    unlockError: document.getElementById('unlockError'),
    rememberPassword: document.getElementById('rememberPassword'),
    lockoutPanel: document.getElementById('lockoutPanel'),
    lockoutText: document.getElementById('lockoutText'),
    lockoutBack: document.getElementById('lockoutBack'),
    syncPanel: document.getElementById('syncPanel'),
    syncUrlInput: document.getElementById('syncUrlInput'),
    syncSave: document.getElementById('syncSave'),
    syncCancel: document.getElementById('syncCancel'),
    syncError: document.getElementById('syncError'),
    syncSettingsBtn: document.getElementById('syncSettingsBtn'),
    notifyBtn: document.getElementById('notifyBtn'),
    jumpStart: document.getElementById('jumpStart'),
    jumpNow: document.getElementById('jumpNow'),
    zoomReset: document.getElementById('zoomReset'),
    jumpEnd: document.getElementById('jumpEnd'),
    refreshMenuBtn: document.getElementById('refreshMenuBtn'),
    refreshMenu: document.getElementById('refreshMenu'),
    refreshRunBtn: document.getElementById('refreshRunBtn'),
    personenSprungNav: document.getElementById('personenSprungNav'),
    personPrev: document.getElementById('personPrev'),
    personNext: document.getElementById('personNext'),
    versionBadge: document.getElementById('versionBadge')
  };

  if (elements.versionBadge) elements.versionBadge.textContent = APP_VERSION;

  const state = {
    items: [],
    personen: [],
    quellen: {},
    zuhause: {},
    wege: {},
    dateien: null,
    passwort: '',
    credentialVersucht: false,
    fehlversuche: 0,
    sperreBis: 0,
    sperrTimer: null,
    active: loadFilter(),
    soloed: loadSolo(),
    ...loadViewState(),
    nachPersonen: loadPersonenModus(),
    filterCollapsed: loadFilterCollapsed(),
    warnings: [],
    quellenFehler: { mns: [], kalender: [] },
    quellenZeiten: { mns: '', kalender: [] },
    vertretungsDatum: '',
    pdfInfos: {},
    pdfVersuche: {},
    pdfKlasse: '',
    vertretungsSeite: '',
    letzteVersuche: {},
    mnsProTag: {},
    todayKey: '',
    installPrompt: null,
    toastTimer: null,
    animieren: false,
    animationsTimer: null,
    pan: null,
    panIgnorierenBis: 0,
    zeiger: new Map(),
    pinch: null,
    zoom: 1,
    letzteAktualisierung: '',
    aktualisierungVeraltet: false,
    syncAufloesen: null,
    transitCache: { orte: {}, fahrten: {} },
    transitLaeuft: false,
    aktivitaet: [],
    notifyEnabled: loadNotifyEnabled(),
    notifiedIds: new Set(),
    optionaleAn: loadOptionaleAn(),
    ganztagDaten: [],
    ganztagScrollFrame: 0,
    ganztagMessTimer: 0,
    personSprungTimer: 0,
    personSprungRaf: 0,
    personSprungProgrammatischBis: 0,
    notifyTimer: null
  };

  /* ---------- Hilfsfunktionen ---------- */

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
  }

  /* Adressen in Kalendertexten werden lokal erkannt und als Karten-Link gesetzt.
     Erkannt wird nur Straßenname mit Hausnummer; ein Zusatz wie
     "Klingeln bei Nachbarn" bleibt ausdrücklich kein Link. Stadt und Land werden nur für die Suche
     ergänzt (Berlin/Deutschland), nicht in den sichtbaren Text geschrieben. */
  const STRASSENART = '(?:Straße|Strasse|Str\\.|Str|Weg|Platz|Allee|Damm|Ring|Gasse|Hof|Park|Ufer|Chaussee|Boulevard|Promenade|Markt|Kanal|Brücke|Bruecke|Zeile|Passage|Terrasse|Kai|Steig|Pfad|Aue|Wiese|Feld|Gut|Halle|Center|Centrum)';
  const ADRESSE = new RegExp(
    '(^|[^A-Za-zÄÖÜäöüß0-9.])' +
    '([A-ZÄÖÜ][\\wÄÖÜäöüß\'’./-]*(?:[ \\t]+[\\wÄÖÜäöüß\'’./-]+){0,6})' +
    '[ \\t]+(\\d+[a-zA-Z]?(?:[ \\t]*[-–/][ \\t]*\\d+[a-zA-Z]?)?)' +
    '(?!\\d)',
    'giu'
  );
  const IST_STRASSE = new RegExp(STRASSENART + '$', 'iu');
  // Standardorte für Schulstunden. Die Person steht im verschlüsselten
  // Quellenblock, nicht hier im öffentlichen Code.
  const STANDARD_ADRESSEN = {
    schule: 'Werner-von-Siemens-Gymnasium, Beskidenstraße 1, 14129 Berlin',
    mnspro: 'Mühlenau-Grundschule, Molsheimer Str. 7, 14195 Berlin'
  };
  const ADRESSQUELLEN = ['timetable', 'substitution', 'pdf'];
  // Die Zeiten sind Tür-zu-Tür gedacht: inklusive Rad anschließen, Fußweg,
  // Ampeln und Kinder-Tempo. Der Weg endet fünf Minuten vor dem Termin.
  // Die Dauer steht pro Ziel in konfiguration/personen.json und wird nur
  // verschlüsselt ausgeliefert.
  const WEG_PUFFER_MINUTEN = 5;
  const WEG_STANDARD_MINUTEN = 20;
  // Fahrten zu anderen Terminen: Bus und Bahn mit zehn Minuten Luft,
  // damit auch eine Verbindung später noch erreicht werden kann.
  const TRANSIT_PUFFER_MINUTEN = 10;
  const TRANSIT_STANDARD_MINUTEN = 35;
  const WEG_HORIZONT_TAGE = 7;
  const WEG_PLAN_TAGE_VOR = 3;
  const WEG_PLAN_TAGE_NACH = 28;
  const TRANSIT_MAX_ABFRAGEN = 24;
  // BVG antwortet deutlich schneller als der VBB-Endpunkt und liefert
  // dieselben Haltestellen-IDs für den ganzen VBB-Raum.
  const TRANSIT_URL = 'https://v6.bvg.transport.rest';
  const TRANSIT_CACHE_KEY = 'familien-dashboard.transit-v2';
  const TRANSIT_FAHRT_TTL_MS = 30 * 60 * 1000;
  const TRANSIT_ORT_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  const LAND_MUSTER = /^[ \t]*,[ \t]*(Deutschland|Germany)\b/iu;
  const STADT_MUSTER = /^[ \t]*,[ \t]*(?:(\d{5})[ \t]+)?([A-ZÄÖÜ][\wÄÖÜäöüß'-]{1,30}(?:[ \t]+[A-ZÄÖÜ][\wÄÖÜäöüß'-]{1,30}){0,2})/u;

  function landAusRest(rest) {
    const treffer = LAND_MUSTER.exec(rest);
    return treffer ? { name: treffer[1], verbraucht: treffer[0].length } : null;
  }

  function stadtAusRest(rest) {
    const treffer = STADT_MUSTER.exec(rest);
    if (!treffer) return null;
    const name = treffer[2].trim();
    const danach = rest.slice(treffer[0].length);
    const land = landAusRest(danach);
    // Ohne PLZ, ohne "Berlin" und ohne folgendes Land ist es kein Stadtteil,
    // sondern ein Hinweis wie "Klingeln bei Müller" – dann nicht verlinken.
    if (!treffer[1] && !/^Berlin$/iu.test(name) && !land) return null;
    return {
      text: treffer[0].trim().replace(/^,\s*/, ''),
      name,
      land: land ? land.name : '',
      verbraucht: treffer[0].length + (land ? land.verbraucht : 0)
    };
  }

  function adressLinkHtml(sichtbar, suchbegriff) {
    return `<a class="adress-link" href="geo:0,0?q=${encodeURIComponent(suchbegriff)}" target="_blank" rel="noopener">${escapeHtml(sichtbar)}</a>`;
  }

  function textMitAdressLinks(wert) {
    const text = String(wert ?? '');
    ADRESSE.lastIndex = 0;
    let ausgabe = '';
    let position = 0;
    let treffer;
    while ((treffer = ADRESSE.exec(text))) {
      const [ganz, prefix, strasse, hausnummer] = treffer;
      if (!IST_STRASSE.test(strasse.trim())) continue;
      const start = treffer.index;
      const rest = text.slice(start + ganz.length);
      const stadt = stadtAusRest(rest);
      const land = stadt ? (stadt.land ? { name: stadt.land, verbraucht: 0 } : null) : landAusRest(rest);
      const verbraucht = stadt ? stadt.verbraucht : (land ? land.verbraucht : 0);
      const adresse = `${strasse} ${hausnummer}`;
      const landName = stadt?.land || land?.name || '';
      const sichtbar = adresse + (stadt ? `, ${stadt.text}` : '') + (landName ? `, ${landName}` : '');
      const suchbegriff = `${adresse}, ${stadt?.name || 'Berlin'}, ${landName || 'Deutschland'}`;
      ausgabe += escapeHtml(text.slice(position, start + prefix.length))
        + adressLinkHtml(sichtbar, suchbegriff);
      position = start + ganz.length + verbraucht;
      ADRESSE.lastIndex = position;
    }
    return ausgabe + escapeHtml(text.slice(position));
  }

  function hatAdresse(text) {
    ADRESSE.lastIndex = 0;
    let treffer;
    while ((treffer = ADRESSE.exec(String(text || '')))) {
      if (IST_STRASSE.test(treffer[2].trim())) return true;
    }
    return false;
  }

  function standardAdresseFuer(item) {
    const quellen = Array.isArray(item.sources) && item.sources.length ? item.sources : [item.source];
    if (!quellen.some((quelle) => ADRESSQUELLEN.includes(quelle))) return '';
    const personen = personenVon(item);
    const zuordnung = state.quellen || {};
    for (const schluessel of ['schule', 'vertretungen', 'mnspro']) {
      const person = zuordnung[schluessel]?.person;
      if (person && personen.includes(person)) {
        return STANDARD_ADRESSEN[schluessel === 'mnspro' ? 'mnspro' : 'schule'];
      }
    }
    return '';
  }

  function istTransition(item) {
    return /^\s*(nach\s+hause|abgeholt)\b/iu.test(String(item.title || ''));
  }

  function istReiseEintrag(item) {
    return /^\s*reise\s+mit\s+ziel\b/iu.test(String(item.title || ''));
  }

  const OPTIONAL_AN_KEY = 'familien-dashboard.optionale-termine-an-v1';

  function loadOptionaleAn() {
    try {
      const raw = JSON.parse(localStorage.getItem(OPTIONAL_AN_KEY));
      if (Array.isArray(raw)) return new Set(raw.filter((x) => typeof x === 'string'));
    } catch (_) { /* ignorieren */ }
    return new Set();
  }

  function saveOptionaleAn() {
    try { localStorage.setItem(OPTIONAL_AN_KEY, JSON.stringify(Array.from(state.optionaleAn))); }
    catch (_) { /* Speicher nicht verfügbar */ }
  }

  function optionalSchluessel(item) {
    return `${item.person}|${item.date}|${item.startTime}|${item.title}`;
  }

  function istOptional(item) {
    if (item?.optional === true) return true;
    return /nachschreib/i.test(String(item?.title || ''));
  }

  function optionalAktiv(item) {
    return !istOptional(item) || state.optionaleAn.has(optionalSchluessel(item));
  }

  // Nachmittagsangebote wie Chor, Stimmbildung oder Schwimmen finden nicht
  // automatisch in der Schule statt. Ihr Ort kommt aus dem Kalender oder aus
  // einer gleichnamigen Terminserie, nie aus der Schuladresse.
  // Reguläre Schulstunden (Stundenplan/MNSpro, kein Hobby) sind dagegen in der
  // Schule – auch Fächer wie Musik. Ausnahme: Schwimmen findet im Bad statt.
  function istExterneAktivitaet(item) {
    const titel = String(item.title || '');
    const quelle = Array.isArray(item.sources) && item.sources.length ? item.sources : [item.source];
    const schulstunde = quelle.some((q) => SCHULSTUNDEN_QUELLEN.includes(q));
    const hobby = String(item.id || '').includes('-hobby');
    if (schulstunde && !hobby) {
      return /schwimm/i.test(titel);
    }
    return /chor|stimm|gitarre|schwimm|probe[n]?\b|tutti|gesang|musik|theater|töpfer|toepfer|ballett|turnen|reiten|tennis|fußball|fussball|handball|schlagzeug|klavier/i
      .test(titel);
  }

  // Manche Termine sind per Fahrrad am schnellsten/gewünscht (z. B. Schwimmen).
  function istFahrradTermin(item) {
    return /schwimm/i.test(String(item?.title || ''));
  }

  function istMusikKontext(item) {
    return /chor|stimm|probe[n]?\b|tutti|gesang|musik|gitarre|schlagzeug|klavier/i
      .test(String(item.title || ''));
  }

  function titelSchluessel(text) {
    return String(text || '')
      .toLocaleLowerCase('de')
      .replace(/&/g, ' und ')
      .replace(/[^a-zäöüß0-9]+/gu, ' ')
      .replace(/\b(der|die|das|und|mit|plus|zu|zur|zum|am|um|im|in)\b/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function adresseAusText(wert) {
    // Google Kalender trennt Straße und Hausnummer oft mit einem geschützten
    // Leerzeichen. Für die Erkennung zählt es wie ein normales Leerzeichen.
    const text = String(wert ?? '').replace(/[\u00a0\u202f\u2009\t]/gu, ' ');
    ADRESSE.lastIndex = 0;
    let treffer;
    while ((treffer = ADRESSE.exec(text))) {
      const [ganz, , strasse, hausnummer] = treffer;
      if (!IST_STRASSE.test(strasse.trim())) continue;
      const start = treffer.index;
      const rest = text.slice(start + ganz.length);
      const stadt = stadtAusRest(rest);
      const land = stadt ? (stadt.land ? { name: stadt.land } : null) : landAusRest(rest);
      const adresse = `${strasse} ${hausnummer}`;
      const landName = stadt?.land || land?.name || '';
      return {
        sichtbar: adresse + (stadt ? `, ${stadt.text}` : '') + (landName ? `, ${landName}` : ''),
        suchbegriff: `${adresse}, ${stadt?.name || 'Berlin'}, ${landName || 'Deutschland'}`
      };
    }
    return null;
  }

  function normalisierteAdresse(wert) {
    return String(wert || '')
      .toLocaleLowerCase('de')
      .replace(/\bdeutschland\b/gu, '')
      .replace(/[.,]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function adresseAusItem(item) {
    return adresseAusText(item.details) || adresseAusText(item.hinweis);
  }

  /** Nur Straße und Hausnummer vergleichen – Schulbezirk und Zusätze zählen nicht. */
  function strasseNummer(adresse) {
    ADRESSE.lastIndex = 0;
    let treffer;
    while ((treffer = ADRESSE.exec(String(adresse || '')))) {
      if (IST_STRASSE.test(treffer[2].trim())) {
        return normalisierteAdresse(`${treffer[2]} ${treffer[3]}`);
      }
    }
    return normalisierteAdresse(adresse);
  }

  function gleicheStrasse(a, b) {
    const erste = strasseNummer(a);
    const zweite = strasseNummer(b);
    if (!erste || !zweite) return false;
    return erste === zweite || erste.startsWith(`${zweite} `) || zweite.startsWith(`${erste} `);
  }

  // Gleichnamige Termine erinnern ihren Ort: „A-Chor/Tutti“ findet so den
  // Ruppin-Ort aus „A-Chor + Tutti“, „Stimmb.“ den aus „Stimmbildung“.
  function ortsErinnerungBauen(items) {
    const erinnerung = new Map();
    items.forEach((item) => {
      if (istTransition(item) || istReiseEintrag(item) || !istExterneAktivitaet(item)) return;
      const ziel = adresseAusItem(item);
      if (!ziel) return;
      const schluessel = titelSchluessel(item.title);
      if (schluessel && !erinnerung.has(schluessel)) erinnerung.set(schluessel, ziel);
    });
    return erinnerung;
  }

  function erinnerteAdresse(item, erinnerung) {
    if (!istExterneAktivitaet(item)) return null;
    const schluessel = titelSchluessel(item.title);
    if (!schluessel) return null;
    if (erinnerung.has(schluessel)) return erinnerung.get(schluessel);
    let bester = null;
    erinnerung.forEach((ziel, kandidat) => {
      if (kandidat === schluessel) return;
      const passt = kandidat.startsWith(`${schluessel} `) || schluessel.startsWith(`${kandidat} `) ||
        (schluessel.length >= 6 && kandidat.length >= 6 &&
          (kandidat.includes(schluessel) || schluessel.includes(kandidat)));
      if (!passt) return;
      const abstand = Math.abs(kandidat.length - schluessel.length);
      if (!bester || abstand < bester.abstand) bester = { ziel, abstand };
    });
    return bester ? bester.ziel : null;
  }

  // Generalprobe & Co. stehen im Stundenplan ohne Adresse, liegen aber am
  // selben Nachmittag wie eine bekannte Chorprobe. Nur Musiktermine werden
  // so ergänzt – Arzt, Kita oder Arbeit erben keinen fremden Ort.
  function nachbarAdresse(item, items, erinnerung) {
    if (!istMusikKontext(item)) return null;
    const eigenePersonen = personenVon(item);
    const eigeneZeit = minutenAusZeit(item.startTime);
    let bester = null;
    items.forEach((anderer) => {
      if (anderer === item || anderer.date !== item.date || !istMusikKontext(anderer)) return;
      const personen = personenVon(anderer);
      if (!personen.some((person) => person === 'Alle' || eigenePersonen.includes(person))) return;
      const ziel = adresseAusItem(anderer) || erinnerteAdresse(anderer, erinnerung);
      if (!ziel) return;
      const abstand = Math.abs(minutenAusZeit(anderer.startTime) - eigeneZeit);
      if (abstand > 240) return;
      if (!bester || abstand < bester.abstand) bester = { ziel, abstand };
    });
    return bester ? bester.ziel : null;
  }

  function hobbyOhneKalenderGegenpart(items, kalenderItems) {
    const kalender = kalenderItems.filter((item) => item.source === 'calendar' && !item.istEntfallen);
    return items.filter((item) => {
      const id = String(item.id || '');
      // Nur manuelle Stundenplan-Hobby/AG-Einträge (z. B. *-hobby-*) koppeln.
      if (!id.includes('-hobby')) return true;
      // Ohne Kalenderdaten nichts verstecken (sonst verschwinden sie bei Importfehlern).
      if (!kalender.length) return true;
      // Nur wenn für diesen Tag überhaupt Kalenderdaten vorhanden sind.
      const kalenderAmTag = kalender.some((k) => k.date === item.date);
      if (!kalenderAmTag) return true;
      const von = minutenAusZeit(item.startTime);
      const bis = minutenAusZeit(item.endTime) || (von + 60);
      const personen = personenVon(item);
      const hatGegenpart = kalender.some((k) => {
        if (k.date !== item.date) return false;
        const kp = personenVon(k);
        if (!personen.some((p) => kp.includes(p))) return false;
        // Ganztags-Kalendereintrag am selben Tag gilt als Gegenstück.
        if (!k.startTime && !k.endTime) return true;
        const kVon = minutenAusZeit(k.startTime);
        const kBis = minutenAusZeit(k.endTime) || (kVon + 60);
        return von < kBis && bis > kVon;
      });
      return hatGegenpart;
    });
  }

  function standardAdresseErfgaenzen(items) {
    const erinnerung = ortsErinnerungBauen(items);
    return items.map((item) => {
      if (istTransition(item) || istReiseEintrag(item) || adresseAusItem(item)) return item;
      const extern = istExterneAktivitaet(item);
      const erinnert = extern
        ? (erinnerteAdresse(item, erinnerung) || nachbarAdresse(item, items, erinnerung))
        : null;
      if (erinnert) {
        return { ...item, details: [item.details, erinnert.sichtbar].filter(Boolean).join(' · ') };
      }
      // Bei Chor, Schwimmen & Co. keinen Schulort erfinden, wenn der echte
      // Ort (noch) fehlt. Der Hinweis macht die Lücke sichtbar, statt eine
      // Fahrt zu erfinden.
      if (extern) {
        return {
          ...item,
          hinweis: [item.hinweis, 'Adresse fehlt · Fahrt nicht berechnet'].filter(Boolean).join(' · ')
        };
      }
      const adresse = standardAdresseFuer(item);
      if (!adresse) return item;
      return { ...item, details: [item.details, adresse].filter(Boolean).join(' · ') };
    });
  }

  function zielAdresseFuer(item) {
    const ausText = adresseAusItem(item);
    if (ausText) return ausText;
    if (istTransition(item) || istReiseEintrag(item) || istExterneAktivitaet(item)) return null;
    const standard = standardAdresseFuer(item);
    return standard ? { sichtbar: standard, suchbegriff: standard } : null;
  }

  function zeitAusMinuten(minuten) {
    const begrenzt = Math.max(0, Math.min(1439, minuten));
    return `${String(Math.floor(begrenzt / 60)).padStart(2, '0')}:${String(begrenzt % 60).padStart(2, '0')}`;
  }

  /** Ort eines Termins: Zuhause, Schule oder ein auswärtiges Ziel. */
  function ortFuerItem(item) {
    const ziel = zielAdresseFuer(item);
    if (!ziel) return null;
    const adresse = ziel.sichtbar;
    const heim = state.zuhause?.adresse || '';
    if (heim && gleicheStrasse(adresse, heim)) {
      return { typ: 'zuhause', name: 'Zuhause', adresse: heim, dauer: 0 };
    }
    for (const [schluessel, schulAdresse] of Object.entries(STANDARD_ADRESSEN)) {
      if (gleicheStrasse(adresse, schulAdresse)) {
        return {
          typ: 'schule',
          schluessel,
          name: schluessel === 'mnspro' ? 'Grundschule' : 'Schule',
          adresse: schulAdresse,
          dauer: Math.max(1, Number(state.wege[schluessel]) || WEG_STANDARD_MINUTEN)
        };
      }
    }
    return { typ: 'extern', name: kurzOrt(adresse), adresse, dauer: TRANSIT_STANDARD_MINUTEN };
  }

  function kurzOrt(adresse) {
    return String(adresse || '').split(',')[0].trim() || 'Termin';
  }

  function kurzTitel(text) {
    const sauber = String(text || '').replace(/\s*\([^)]*\)\s*/gu, ' ').replace(/\s+/g, ' ').trim();
    return sauber.length > 26 ? `${sauber.slice(0, 25).trim()}…` : sauber;
  }

  function gleicherOrt(a, b) {
    if (!a || !b || a.typ !== b.typ) return false;
    if (a.typ === 'zuhause') return true;
    if (a.typ === 'schule') return a.schluessel === b.schluessel;
    return gleicheStrasse(a.adresse, b.adresse);
  }

  function itemEndeMinute(item) {
    const start = minutenAusZeit(item.startTime);
    const ende = minutenAusZeit(item.endTime);
    return ende > start ? ende : start + KARTEN_MINUTEN;
  }

  /** Aufenthalte einer Person an einem Tag, ohne reine Fahrthinweise. */
  function tagesStopps(artikel) {
    const stopps = [];
    artikel
      .filter((item) => !istGanztag(item) && !istPdfNotiz(item) && !isCancelled(item) &&
        !item.isInactive && !istReiseEintrag(item) && optionalAktiv(item))
      .sort((a, b) => minutenAusZeit(a.startTime) - minutenAusZeit(b.startTime))
      .forEach((item) => {
        const start = minutenAusZeit(item.startTime);
        if (start <= 0) return;
        if (istTransition(item)) {
          const letzte = stopps[stopps.length - 1];
          if (letzte && letzte.ort.typ !== 'zuhause' && start > letzte.ende) letzte.ende = start;
          if (/^nach\s+hause/iu.test(item.title)) {
            stopps.push({
              ort: { typ: 'zuhause', name: 'Zuhause', adresse: state.zuhause.adresse, dauer: 0 },
              start, ende: start, titel: 'Zuhause'
            });
          } else if (letzte) {
            // „Abgeholt“ beendet den Aufenthalt; die nächste Fahrt startet dort.
            letzte.abgeholt = true;
          }
          return;
        }
        const ort = ortFuerItem(item);
        if (!ort) return;
        const ende = Math.max(start + 1, itemEndeMinute(item));
        const letzte = stopps[stopps.length - 1];
        if (letzte && gleicherOrt(letzte.ort, ort)) {
          letzte.ende = Math.max(letzte.ende, ende);
          if (!letzte.item) letzte.item = item;
          return;
        }
        stopps.push({ ort, start, ende, titel: item.title || ort.name, item });
      });
    // Aufeinanderfolgende Zuhause-Hinweise zusammenfassen.
    return stopps.reduce((liste, stopp) => {
      const letzte = liste[liste.length - 1];
      if (letzte && letzte.ort.typ === 'zuhause' && stopp.ort.typ === 'zuhause') {
        letzte.ende = Math.max(letzte.ende, stopp.ende);
      } else {
        liste.push({ ...stopp });
      }
      return liste;
    }, []);
  }

  /** Nach der letzten Schulstunde erst nach Hause, wenn der nächste Termin es zulässt. */
  function heimfahrtEinplanen(stopps) {
    let schulIndex = -1;
    for (let index = stopps.length - 1; index >= 0; index -= 1) {
      if (stopps[index].ort.typ === 'schule') { schulIndex = index; break; }
    }
    if (schulIndex < 0) return stopps;
    const schule = stopps[schulIndex];
    const naechster = stopps[schulIndex + 1];
    if (!naechster || naechster.ort.typ !== 'extern') return stopps;
    const heimWeg = schule.ort.dauer || WEG_STANDARD_MINUTEN;
    const ankunftZuhause = schule.ende + heimWeg;
    const abZuhause = naechster.start - TRANSIT_PUFFER_MINUTEN - TRANSIT_STANDARD_MINUTEN;
    // Passt der Umweg über Zuhause nicht, geht es direkt zum auswärtigen Termin.
    if (ankunftZuhause > abZuhause) return stopps;
    const kopie = stopps.slice();
    kopie.splice(schulIndex + 1, 0, {
      ort: { typ: 'zuhause', name: 'Zuhause', adresse: state.zuhause.adresse, dauer: 0 },
      start: ankunftZuhause, ende: abZuhause, titel: 'Zuhause'
    });
    return kopie;
  }

  function radDauerFuer(vonOrt, nachOrt) {
    const schule = [vonOrt, nachOrt].find((ort) => ort && ort.typ === 'schule');
    return Math.max(1, (schule && schule.dauer) || WEG_STANDARD_MINUTEN);
  }

  function fahrtZwischen(von, nach, person, date) {
    const richtung = nach.ort.typ === 'zuhause' ? 'heim' : (von.ort.typ === 'zuhause' ? 'hin' : 'weiter');
    // Ein als Fahrradziel markierter Termin macht auch die Wege dorthin und
    // zurück zu festen Radfahrten. Bestimmte externe Termine (z. B. Schwimmen)
    // sind per Fahrrad schneller und werden ebenfalls als Radfahrt geplant.
    const radMarkiert = Boolean(von.item?.rad || nach.item?.rad || istFahrradTermin(von.item) || istFahrradTermin(nach.item));
    const schulRoute = (von.ort.typ === 'zuhause' && nach.ort.typ === 'schule') ||
      (von.ort.typ === 'schule' && nach.ort.typ === 'zuhause');
    const externWechsel = von.ort.typ === 'extern' && nach.ort.typ === 'extern';
    const heim = nach.ort.typ === 'zuhause';
    const abstand = nach.start - von.ende;
    const radDauer = radDauerFuer(von.ort, nach.ort);
    // Explizite Rad-Regeln bleiben bestehen. Für andere Wege wird ÖPNV
    // angefragt und danach mit Rad/Fuß verglichen (schnelleres gewinnt).
    const rad = radMarkiert || schulRoute;
    // Zwischen zwei auswärtigen Terminen mit nur wenigen Minuten ist kein
    // eigener Weg sinnvoll – dort wird nur der Ort gewechselt.
    if (!rad && !heim && abstand < 6) return null;
    const knapp = !rad && externWechsel && abstand < TRANSIT_STANDARD_MINUTEN + TRANSIT_PUFFER_MINUTEN;
    const puffer = rad ? WEG_PUFFER_MINUTEN : (heim ? 0 : TRANSIT_PUFFER_MINUTEN);
    let dauer;
    if (rad) {
      dauer = radDauer;
    } else if (heim || abstand >= TRANSIT_STANDARD_MINUTEN + puffer) {
      dauer = TRANSIT_STANDARD_MINUTEN;
    } else {
      // Zu wenig Zeit für die volle Schätzung: lieber eine kürzere Fahrt
      // anzeigen, als den nächsten Termin zu überlappen. Die echte
      // Verbindung ersetzt diesen Wert, sobald sie geladen ist.
      dauer = Math.max(5, Math.min(TRANSIT_STANDARD_MINUTEN, abstand - Math.min(puffer, 5)));
    }
    let start;
    let ende;
    if (heim) {
      start = Math.max(0, von.ende);
      ende = Math.min(1439, start + dauer);
    } else if (rad && von.ort.typ === 'schule') {
      // Nach dem Abholen direkt losfahren – nicht erst kurz vor dem Termin.
      start = Math.max(0, von.ende || 0);
      ende = Math.min(1439, start + dauer);
    } else {
      const ankunft = Math.max(0, nach.start - puffer);
      start = Math.max(von.ende || 0, ankunft - dauer);
      ende = Math.min(1439, start + dauer);
    }
    if (ende <= start) return null;
    const vonName = von.ort.typ === 'zuhause' ? 'Zuhause'
      : (von.ort.typ === 'schule' ? von.ort.name : (von.titel || von.ort.name));
    const nachName = nach.ort.typ === 'zuhause' ? 'Zuhause'
      : (nach.ort.typ === 'schule' ? nach.ort.name : (nach.titel || nach.ort.name));
    const titel = nach.ort.typ === 'zuhause'
      ? 'Weg nach Hause'
      : (von.ort.typ === 'zuhause' && nach.ort.typ === 'schule'
        ? `Weg zur ${nach.ort.name}`
        : `Weg zu ${kurzTitel(nachName)}`);
    const vonAdresse = von.ort.typ === 'zuhause' ? state.zuhause.adresse : von.ort.adresse;
    const nachAdresse = nach.ort.typ === 'zuhause' ? state.zuhause.adresse : nach.ort.adresse;
    let details;
    let hinweis = '';
    if (rad) {
      if (nach.ort.typ === 'zuhause') {
        details = `nach Zuhause · mit dem Fahrrad · ca. ${dauer} Min. · ab ${vonName} (${von.ort.adresse})`;
      } else if (von.ort.typ === 'zuhause') {
        details = `von Zuhause · mit dem Fahrrad · ca. ${dauer} Min. · zur ${nachName} (${nach.ort.adresse})`;
      } else {
        details = `${vonName} → ${nachName} · mit dem Fahrrad · ca. ${dauer} Min.`;
      }
    } else {
      details = `${vonName} → ${nachName} · öffentliche Verkehrsmittel · ca. ${dauer} Min.`;
      hinweis = richtung === 'heim'
        ? 'Verbindung wird berechnet …'
        : `${knapp ? 'knapper Anschluss · ' : `${TRANSIT_PUFFER_MINUTEN} Min. Puffer · `}Verbindung wird berechnet …`;
    }
    const startTime = zeitAusMinuten(start);
    const endTime = zeitAusMinuten(ende);
    return {
      id: `weg-${date}-${startTime}-${titelSchluessel(titel)}-${titelSchluessel(vonName)}-${titelSchluessel(nachName)}`,
      person,
      personen: [person],
      source: 'weg',
      date,
      startTime,
      endTime,
      title: titel,
      details,
      symbol: rad ? '🚲' : '🚌',
      fahrt: {
        modus: rad ? 'rad' : 'oepnv',
        richtung,
        vonAdresse,
        nachAdresse,
        vonName,
        nachName,
        abMinute: start,
        anMinute: ende,
        bereitMinute: Math.max(0, von.ende || 0),
        zielMinute: heim ? 0 : Math.max(0, nach.start - puffer),
        terminMinute: heim ? 0 : nach.start,
        dauer,
        puffer,
        abgeholt: Boolean(von.abgeholt)
      },
      isSubstitution: false,
      isInactive: false,
      changes: [],
      hinweis
    };
  }

  function fahrtenAusStopps(stopps, person, date) {
    const heim = { typ: 'zuhause', name: 'Zuhause', adresse: state.zuhause.adresse, dauer: 0 };
    const kette = stopps.slice();
    if (kette.length && kette[0].ort.typ !== 'zuhause') {
      kette.unshift({ ort: heim, start: 0, ende: 0, titel: 'Zuhause' });
    }
    const letzter = kette[kette.length - 1];
    if (letzter && letzter.ort.typ !== 'zuhause') {
      kette.push({ ort: heim, start: letzter.ende, ende: letzter.ende, titel: 'Zuhause' });
    }
    const fahrten = [];
    for (let index = 0; index < kette.length - 1; index += 1) {
      const von = kette[index];
      const nach = kette[index + 1];
      if (gleicherOrt(von.ort, nach.ort)) continue;
      const fahrt = fahrtZwischen(von, nach, person, date);
      if (fahrt) fahrten.push(fahrt);
    }
    return fahrten;
  }

  function gruppiereFahrten(fahrten) {
    const gruppen = new Map();
    fahrten.forEach((fahrt) => {
      if (!gruppen.has(fahrt.id)) gruppen.set(fahrt.id, { ...fahrt, personen: [] });
      const gruppe = gruppen.get(fahrt.id);
      if (!gruppe.personen.includes(fahrt.person)) gruppe.personen.push(fahrt.person);
    });
    return Array.from(gruppen.values()).map((gruppe) => {
      const personen = gruppe.personen
        .sort((a, b) => personNamen().indexOf(a) - personNamen().indexOf(b));
      return { ...gruppe, person: personen[0], personen };
    });
  }

  /** Tageskette je Person: Zuhause, Schule, auswärtige Termine und zurück. */
  function wegTermine(items) {
    const zuhause = state.zuhause?.adresse || '';
    if (!zuhause || !state.personen.length) return [];
    // Nur der überschaubare Zeitraum um heute braucht Fahrten. Stundenplan
    // und Kalender reichen teils Monate weiter.
    const von = dateKey(addDays(new Date(), -WEG_PLAN_TAGE_VOR));
    const bis = dateKey(addDays(new Date(), WEG_PLAN_TAGE_NACH));
    const alle = [];
    state.personen.forEach(({ name: person }) => {
      const eigene = items.filter((item) => {
        if (item.date < von || item.date > bis) return false;
        const personen = personenVon(item);
        return personen.includes(person) || personen.includes('Alle');
      });
      const tage = new Map();
      eigene.forEach((item) => {
        if (!tage.has(item.date)) tage.set(item.date, []);
        tage.get(item.date).push(item);
      });
      tage.forEach((tagesItems, date) => {
        const stopps = heimfahrtEinplanen(tagesStopps(tagesItems));
        alle.push(...fahrtenAusStopps(stopps, person, date));
      });
    });
    return gruppiereFahrten(alle);
  }

  // Die Kalenderzeiten sind Berliner Wandzeit, die VBB-API rechnet in UTC.
  // Deshalb hier bewusst über Europe/Berlin umrechnen – unabhängig davon,
  // welche Zeitzone das Gerät eingestellt hat.
  const BERLIN_TEILE = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Berlin',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  });

  function berlinWerte(millis) {
    const werte = {};
    BERLIN_TEILE.formatToParts(new Date(millis)).forEach(({ type, value }) => {
      werte[type] = value;
    });
    return werte;
  }

  function berlinOffsetMinuten(millis) {
    const werte = berlinWerte(millis);
    const alsUtc = Date.UTC(
      Number(werte.year), Number(werte.month) - 1, Number(werte.day),
      Number(werte.hour) % 24, Number(werte.minute), Number(werte.second)
    );
    return (alsUtc - millis) / 60000;
  }

  function isoZeit(date, minuten) {
    const [jahr, monat, tag] = String(date).split('-').map(Number);
    const naiv = Date.UTC(jahr, monat - 1, tag, Math.floor(minuten / 60), minuten % 60);
    return new Date(naiv - berlinOffsetMinuten(naiv) * 60000).toISOString();
  }

  function minuteAusIso(iso) {
    const millis = Date.parse(String(iso || ''));
    if (!Number.isFinite(millis)) return 0;
    const werte = berlinWerte(millis);
    return (Number(werte.hour) % 24) * 60 + Number(werte.minute);
  }

  function symbolFuerProdukte(produkte) {
    const alle = produkte.join(' ');
    if (/national|regional|express|suburban/i.test(alle)) return '🚆';
    if (/subway/i.test(alle)) return '🚇';
    if (/tram/i.test(alle)) return '🚋';
    if (/ferry/i.test(alle)) return '⛴️';
    return '🚌';
  }

  function verbindungZusammenfassen(journey, fahrt) {
    const legs = Array.isArray(journey?.legs) ? journey.legs : [];
    if (!legs.length) return null;
    const erster = legs[0];
    const letzter = legs[legs.length - 1];
    if (!erster.departure || !letzter.arrival) return null;
    const abMinute = minuteAusIso(erster.departure);
    const anMinute = minuteAusIso(letzter.arrival);
    const linien = [];
    const produkte = [];
    let nurFuss = true;
    legs.forEach((leg) => {
      const line = leg.line;
      if (leg.walking || !line) return;
      nurFuss = false;
      const name = line.name || '';
      if (name && !linien.includes(name)) linien.push(name);
      if (line.product && !produkte.includes(line.product)) produkte.push(line.product);
    });
    const abHalt = erster.origin?.name || fahrt.fahrt.vonName;
    const anHalt = letzter.destination?.name || fahrt.fahrt.nachName;
    const dauer = Math.max(1, anMinute - abMinute);
    const ziel = fahrt.fahrt.terminMinute ?? fahrt.fahrt.anMinute;
    const puffer = Math.max(0, ziel - anMinute);
    const heim = fahrt.fahrt.richtung === 'heim';
    return {
      abMinute,
      anMinute,
      dauer,
      abZeit: zeitAusMinuten(abMinute),
      anZeit: zeitAusMinuten(anMinute),
      abHalt,
      anHalt,
      linien,
      produkt: produkte[0] || '',
      symbol: nurFuss ? '🚶' : symbolFuerProdukte(produkte),
      nurFuss,
      details: nurFuss
        ? `zu Fuß · ca. ${dauer} Min. · ${abHalt} → ${anHalt}`
        : `${linien.join(' → ') || 'Bus/Bahn'} · ${zeitAusMinuten(abMinute)}–${zeitAusMinuten(anMinute)} · ${dauer} Min.`,
      hinweis: `${abHalt} → ${anHalt}${heim ? '' : (anMinute > ziel ? ' · Ankunft nach Terminbeginn' : ` · ${puffer} Min. Puffer`)}`
    };
  }

  function transitCacheLaden() {
    try {
      const roh = JSON.parse(localStorage.getItem(TRANSIT_CACHE_KEY) || 'null');
      if (!roh || typeof roh !== 'object') return;
      state.transitCache = {
        orte: roh.orte && typeof roh.orte === 'object' ? roh.orte : {},
        fahrten: roh.fahrten && typeof roh.fahrten === 'object' ? roh.fahrten : {}
      };
    } catch (_) { /* Cache nicht lesbar */ }
  }

  function transitCacheSpeichern() {
    try {
      localStorage.setItem(TRANSIT_CACHE_KEY, JSON.stringify(state.transitCache));
    } catch (_) { /* Speicher nicht verfügbar */ }
  }

  function cachedVerbindung(fahrt) {
    const eintrag = state.transitCache.fahrten[fahrt.id];
    if (!eintrag || !eintrag.wert) return null;
    if (Date.now() - Number(eintrag.zeit || 0) > TRANSIT_FAHRT_TTL_MS) return null;
    return eintrag.wert;
  }

  function radFahrtItem(fahrt, dauer, label = 'zu Fuß / Rad') {
    const start = Math.max(0, fahrt.fahrt.abMinute || minutenAusZeit(fahrt.startTime));
    const ende = Math.min(1439, start + Math.max(1, Math.round(dauer)));
    return {
      ...fahrt,
      verbindung: null,
      startTime: zeitAusMinuten(start),
      endTime: zeitAusMinuten(ende),
      symbol: label.includes('Rad') ? '🚲' : '🚶',
      title: (fahrt.title || '').replace(/^→ /, `${label.includes('Rad') ? '🚲' : '🚶'} `).replace(/^← /, `${label.includes('Rad') ? '🚲' : '🚶'} `),
      details: `${label} · ca. ${Math.max(1, Math.round(dauer))} Min. · schneller als ÖPNV`,
      hinweis: '',
      verbindungFehler: false,
      verbindungGrund: '',
      verbindungOk: true,
      fahrt: { ...fahrt.fahrt, modus: 'rad', abMinute: start, anMinute: ende, dauer: Math.max(1, Math.round(dauer)) }
    };
  }

  function bekannteRadDauerFuerFahrt(fahrt) {
    const adressen = [fahrt.fahrt?.vonAdresse, fahrt.fahrt?.nachAdresse].map(normalisierteAdresse);
    for (const p of state.personen) {
      const s = p.schule;
      if (!s || !normalisierteAdresse(s.adresse)) continue;
      const sa = normalisierteAdresse(s.adresse);
      if (adressen.includes(sa) && adressen.some((a) => a && a !== sa)) return Number(s.dauer) || WEG_STANDARD_MINUTEN;
    }
    return null;
  }

  function verbindungAnwenden(fahrt, verbindung) {
    if (!verbindung) return;
    // Nur-Fuß: echte Zeiten/Dauer übernehmen.
    if (verbindung.nurFuss) {
      fahrt.verbindung = verbindung;
      fahrt.startTime = verbindung.abZeit;
      fahrt.endTime = verbindung.anZeit;
      fahrt.symbol = '🚶';
      fahrt.title = (fahrt.title || '').replace(/^→ /, '🚶 ').replace(/^← /, '🚶 ');
      fahrt.details = verbindung.details;
      fahrt.hinweis = '';
      fahrt.verbindungFehler = false;
      fahrt.verbindungGrund = '';
      fahrt.verbindungOk = true;
      fahrt.fahrt.modus = 'rad';
      fahrt.fahrt.abMinute = verbindung.abMinute;
      fahrt.fahrt.anMinute = verbindung.anMinute;
      fahrt.fahrt.dauer = verbindung.dauer;
      return;
    }
    // Bekannte Schul-/Radstrecke: schnelleres Verkehrsmittel wählen.
    const radDauer = bekannteRadDauerFuerFahrt(fahrt);
    if (radDauer && verbindung.dauer > radDauer) {
      const start = verbindung.abMinute ?? (fahrt.fahrt.abMinute || minutenAusZeit(fahrt.startTime));
      const ende = Math.min(1439, start + radDauer);
      fahrt.verbindung = verbindung; // zur Info behalten
      fahrt.startTime = zeitAusMinuten(start);
      fahrt.endTime = zeitAusMinuten(ende);
      fahrt.symbol = '🚲';
      fahrt.title = (fahrt.title || '').replace(/^→ /, '🚲 ').replace(/^← /, '🚲 ');
      fahrt.details = `mit dem Fahrrad · ca. ${radDauer} Min. · schneller als ÖPNV (${verbindung.dauer} Min.)`;
      fahrt.hinweis = '';
      fahrt.verbindungFehler = false;
      fahrt.verbindungGrund = '';
      fahrt.verbindungOk = true;
      fahrt.fahrt.modus = 'rad';
      fahrt.fahrt.abMinute = start;
      fahrt.fahrt.anMinute = ende;
      fahrt.fahrt.dauer = radDauer;
      return;
    }
    fahrt.verbindung = verbindung;
    fahrt.startTime = verbindung.abZeit;
    fahrt.endTime = verbindung.anZeit;
    fahrt.symbol = verbindung.symbol;
    fahrt.details = verbindung.details;
    fahrt.hinweis = verbindung.hinweis;
    fahrt.fahrt.modus = verbindung.nurFuss ? 'fuss' : 'oepnv';
    fahrt.fahrt.abMinute = verbindung.abMinute;
    fahrt.fahrt.anMinute = verbindung.anMinute;
    fahrt.fahrt.dauer = verbindung.dauer;
  }

  /** Kurzer, verständlicher Grund für die Anzeige bei fehlgeschlagener Abfrage. */
  function grundFuerFehler(fehler) {
    const text = String(fehler?.message || fehler || '');
    if (fehler?.name === 'AbortError' || /zeitüberschreitung|abort/i.test(text)) return 'Zeitüberschreitung';
    if (/VBB 429/.test(text)) return 'VBB drosselt die Anfragen';
    if (/VBB 5\d\d/.test(text)) return 'VBB ist nicht erreichbar';
    if (/VBB 4\d\d/.test(text)) return 'VBB hat die Anfrage abgelehnt';
    if (/Failed to fetch|NetworkError|Load failed|fetch/i.test(text)) return 'keine Internetverbindung';
    if (/Ort nicht gefunden/.test(text)) return 'Adresse nicht gefunden';
    if (/Haltestelle nicht gefunden/.test(text)) return 'keine Haltestelle in der Nähe';
    if (/Keine Verbindung/.test(text)) return 'keine passende Verbindung';
    return 'Abfrage fehlgeschlagen';
  }

  function verbindungFehlerSetzen(fahrt, fehler) {
    fahrt.verbindungFehler = true;
    fahrt.verbindungGrund = grundFuerFehler(fehler);
    fahrt.hinweis = `Nicht berechnet: ${fahrt.verbindungGrund}`;
  }

  /**
   * 'ok' = echte Verbindung, 'aktiv' = wird gerade berechnet,
   * 'fehler' = Abfrage fehlgeschlagen, 'offen' = wartet noch.
   */
  function verbindungStatus(item) {
    if (!item || item.source !== 'weg' || item.fahrt?.modus === 'rad') return '';
    // Vergangene Tage bleiben neutral: Dort wird nichts mehr nachgeladen.
    if (item.date < dateKey(new Date())) return '';
    if (item.verbindung) return 'ok';
    if (item.verbindungLaeuft) return 'aktiv';
    if (item.verbindungFehler) return 'fehler';
    return 'offen';
  }

  function verbindungKlasse(item) {
    const status = verbindungStatus(item);
    return status ? `ist-verbindung-${status}` : '';
  }

  /** Eine einzelne Fahrt berechnen – auch für den Knopf „Noch mal versuchen“. */
  async function verbindungFuerItem(fahrt, { neuZeichnen = true, startZeichnen = true } = {}) {
    if (!fahrt || fahrt.verbindungLaeuft) return;
    fahrt.verbindungLaeuft = true;
    fahrt.verbindungFehler = false;
    fahrt.verbindungGrund = '';
    fahrt.hinweis = 'Verbindung wird berechnet …';
    // Schon beim Start orange zeigen, nicht erst wenn die Fahrt fertig ist.
    if (startZeichnen) render();
    try {
      const verbindung = await vbbVerbindungFuer(fahrt);
      if (!verbindung) throw new Error('Keine Verbindung');
      verbindungAnwenden(fahrt, verbindung);
      state.transitCache.fahrten[fahrt.id] = { wert: verbindung, zeit: Date.now() };
      transitCacheSpeichern();
    } catch (fehler) {
      verbindungFehlerSetzen(fahrt, fehler);
    } finally {
      fahrt.verbindungLaeuft = false;
      if (neuZeichnen) render();
    }
  }

  async function verbindungErneutVersuchen(id) {
    const fahrt = state.items.find((item) => item.id === id && item.source === 'weg');
    if (!fahrt || fahrt.verbindungLaeuft) return;
    await verbindungFuerItem(fahrt);
  }

  async function vbbJson(pfad, parameter) {
    const url = new URL(`${TRANSIT_URL}${pfad}`);
    Object.entries(parameter || {}).forEach(([schluessel, wert]) => {
      if (wert !== undefined && wert !== null && wert !== '') {
        url.searchParams.set(schluessel, String(wert));
      }
    });
    for (let versuch = 0; versuch < 2; versuch += 1) {
      const steuerung = new AbortController();
      const timer = setTimeout(() => steuerung.abort(), 12000);
      try {
        const antwort = await fetch(url.toString(), {
          signal: steuerung.signal,
          headers: { Accept: 'application/json' }
        });
        if (!antwort.ok) {
          // Einmalige zweite Chance bei kurzen Aussetzern des Dienstes.
          if (antwort.status >= 500 && versuch === 0) {
            await new Promise((fertig) => setTimeout(fertig, 400));
            continue;
          }
          throw new Error(`VBB ${antwort.status}`);
        }
        return await antwort.json();
      } catch (fehler) {
        const netzfehler = fehler instanceof TypeError ||
          /Failed to fetch|NetworkError|Load failed/i.test(String(fehler));
        if (netzfehler && versuch === 0) {
          await new Promise((fertig) => setTimeout(fertig, 400));
          continue;
        }
        throw fehler;
      } finally {
        clearTimeout(timer);
      }
    }
    throw new Error('Abfrage fehlgeschlagen');
  }

  async function haltestelleFuer(adresse) {
    const schluessel = normalisierteAdresse(adresse);
    const gecacht = state.transitCache.orte[schluessel];
    if (gecacht?.wert && Date.now() - Number(gecacht.zeit || 0) < TRANSIT_ORT_TTL_MS) {
      return gecacht.wert;
    }
    const orte = await vbbJson('/locations', { query: adresse, results: 4 });
    const punkt = (Array.isArray(orte) ? orte : []).find((ort) =>
      Number.isFinite(ort.latitude) && Number.isFinite(ort.longitude));
    if (!punkt) throw new Error('Ort nicht gefunden');
    const nah = await vbbJson('/locations/nearby', {
      latitude: punkt.latitude,
      longitude: punkt.longitude,
      results: 4,
      stops: true,
      addresses: false,
      poi: false
    });
    const halt = (Array.isArray(nah) ? nah : []).find((ort) => ort.type === 'stop' && ort.id);
    if (!halt) throw new Error('Haltestelle nicht gefunden');
    const wert = { id: halt.id, name: halt.name || punkt.name || adresse };
    state.transitCache.orte[schluessel] = { wert, zeit: Date.now() };
    transitCacheSpeichern();
    return wert;
  }

  async function vbbVerbindungFuer(fahrt) {
    const von = await haltestelleFuer(fahrt.fahrt.vonAdresse);
    const nach = await haltestelleFuer(fahrt.fahrt.nachAdresse);
    const basis = {
      from: von.id,
      to: nach.id,
      results: 6,
      transfers: 2,
      language: 'de',
      startWithWalking: true
    };
    const ankunftMinute = (journey) => {
      const legs = journey?.legs || [];
      return minuteAusIso(legs[legs.length - 1]?.arrival);
    };
    const hole = async (abMinute) => {
      const daten = await vbbJson('/journeys', {
        ...basis,
        departure: isoZeit(fahrt.date, abMinute)
      });
      const journeys = Array.isArray(daten?.journeys) ? daten.journeys : [];
      return journeys.filter((journey) => {
        const ab = minuteAusIso(journey?.legs?.[0]?.departure);
        return ab >= abMinute - 1;
      });
    };

    const heim = fahrt.fahrt.richtung === 'heim';
    const ziel = fahrt.fahrt.zielMinute ?? fahrt.fahrt.anMinute;
    let journeys = await hole(fahrt.fahrt.abMinute);
    if (!journeys.length) throw new Error('Keine Verbindung');
    let auswahl;
    if (heim) {
      auswahl = journeys[0];
    } else {
      // Am liebsten die späteste Verbindung, die noch zehn Minuten vor dem
      // Termin ankommt.
      let puenktlich = journeys.filter((journey) => ankunftMinute(journey) <= ziel);
      if (!puenktlich.length) {
        // Die Schätzung war zu knapp: noch einmal ab dem tatsächlichen
        // Aufbruchsort suchen, damit keine spätere Verbindung verschenkt wird.
        const bereit = Math.max(0, Number(fahrt.fahrt.bereitMinute) || 0);
        if (bereit < fahrt.fahrt.abMinute - 1) {
          const frueher = await hole(bereit);
          if (frueher.length) {
            journeys = frueher.concat(journeys);
            puenktlich = journeys.filter((journey) => ankunftMinute(journey) <= ziel);
          }
        }
      }
      if (puenktlich.length) {
        puenktlich.sort((a, b) =>
          minuteAusIso(a.legs[0].departure) - minuteAusIso(b.legs[0].departure));
        auswahl = puenktlich[puenktlich.length - 1];
      } else {
        auswahl = journeys.reduce((beste, journey) =>
          ankunftMinute(journey) < ankunftMinute(beste) ? journey : beste, journeys[0]);
      }
    }
    return verbindungZusammenfassen(auswahl, fahrt);
  }

  async function transitFahrtenAktualisieren() {
    if (state.transitLaeuft) return;
    state.transitLaeuft = true;
    try {
      transitCacheLaden();
      const heute = dateKey(new Date());
      const grenze = dateKey(addDays(new Date(), WEG_HORIZONT_TAGE));
      const offen = state.items
        .filter((item) => item.source === 'weg' && item.fahrt?.modus === 'oepnv' &&
          item.fahrt.vonAdresse && item.fahrt.nachAdresse &&
          item.date >= heute && item.date <= grenze && !item.verbindung && !item.verbindungFehler)
        .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime))
        .slice(0, TRANSIT_MAX_ABFRAGEN);
      let geaendert = false;
      for (const fahrt of offen) {
        const gecacht = cachedVerbindung(fahrt);
        if (gecacht) {
          verbindungAnwenden(fahrt, gecacht);
          geaendert = true;
        } else {
          await verbindungFuerItem(fahrt, { neuZeichnen: false, startZeichnen: false });
          geaendert = true;
        }
      }
      if (geaendert) render();
    } finally {
      state.transitLaeuft = false;
    }
  }

  function parseDate(key) {
    const [year, month, day] = key.split('-').map(Number);
    return new Date(year, month - 1, day);
  }

  function dateKey(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function addDays(date, amount) {
    const result = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    result.setDate(result.getDate() + amount);
    return result;
  }

  function startOfWeek(date) {
    const weekday = (date.getDay() + 6) % 7; // Montag = 0
    return addDays(date, -weekday);
  }

  /** ISO-Kalenderwoche (KW 1 = Woche mit dem ersten Donnerstag im Jahr). */
  function kalenderwoche(date) {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const wochentag = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - wochentag);
    const jahresanfang = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    return Math.ceil((((d - jahresanfang) / 86400000) + 1) / 7);
  }

  function formatLongDate(date) {
    return `${WEEKDAYS[date.getDay()]}, ${date.getDate()}. ${MONTHS[date.getMonth()]} ${date.getFullYear()}, KW ${kalenderwoche(date)}`;
  }

  function formatShortDate(date) {
    return `${String(date.getDate()).padStart(2, '0')}.${String(date.getMonth() + 1).padStart(2, '0')}.`;
  }

  function zeitSpanneHtml(item) {
    const ende = item.endTime && minutenAusZeit(item.endTime) > minutenAusZeit(item.startTime)
      ? `<span class="zeit-ende">${escapeHtml(item.endTime)}</span>`
      : '';
    return `<span class="zeitblock${ende ? ' mit-ende' : ''}"><span class="zeit-start">${escapeHtml(item.startTime)}</span>${ende}</span>`;
  }

  function uhrzeitAusIso(wert) {
    const zeit = new Date(wert);
    return Number.isNaN(zeit.getTime()) ? '' :
      `${String(zeit.getHours()).padStart(2, '0')}:${String(zeit.getMinutes()).padStart(2, '0')} Uhr`;
  }

  function pdfKlassenText() {
    return state.pdfKlasse ? ` für ${state.pdfKlasse}` : '';
  }

  function pdfKurzZeit(iso) {
    return uhrzeitAusIso(iso).replace(/\s*Uhr$/, '');
  }

  /** Uhrzeit steht immer vorn: Symbol, Uhrzeit, Strich, dann der Text. */
  function zeitVorn(iso) {
    return iso ? `<span class="status-zeit">${escapeHtml(uhrzeitAusIso(iso))}</span> - ` : '';
  }

  function mnsLinkHtml() {
    return `<a class="status-link" href="${MNS_URL}" target="_blank" rel="noopener">MNSpro ↗</a>`;
  }

  function refreshMiniBtn(quellen, label, title) {
    // Auf GitHub Pages löst jede Aktualisierung den kompletten Workflow aus.
    // Deshalb immer ehrlich als Gesamt-Aktualisierung beschriften.
    const alle = ['kalender', 'mnspro', 'pdf'];
    const q = JSON.stringify(alle).replace(/"/g, '&quot;');
    const text = 'Alles aktualisieren';
    const hint = 'Alles aktualisieren (auf GitHub Pages: kompletter Abgleich)';
    return `<button class="mini-refresh" type="button" data-refresh-quellen="${q}" aria-label="${text}" title="${hint}">↻</button>`;
  }

  function quelleAlterText(iso) {
    const ms = Date.parse(String(iso || ''));
    if (!Number.isFinite(ms)) return 'kein Stand';
    const min = Math.max(0, Math.round((Date.now() - ms) / 60000));
    if (min < 1) return 'gerade eben';
    if (min < 60) return `vor ${min} Min.`;
    const std = Math.round(min / 60);
    if (std < 24) return `vor ${std} Std.`;
    const tage = Math.round(std / 24);
    return `vor ${tage} Tag${tage === 1 ? '' : 'en'}`;
  }

  function quelleAmpel(iso, fehlermeldung = '', warnMinuten = 90) {
    if (fehlermeldung) return { klasse: 'ist-fehler', label: 'Fehler', icon: '🔴' };
    const ms = Date.parse(String(iso || ''));
    if (!Number.isFinite(ms)) return { klasse: 'ist-offen', label: 'fehlt', icon: '⚪' };
    const alt = Date.now() - ms > warnMinuten * 60 * 1000;
    return alt ? { klasse: 'ist-alt', label: 'alt', icon: '🟡' } : { klasse: 'ist-ok', label: 'aktuell', icon: '🟢' };
  }

  function letzterVersuchText(art) {
    const v = state.letzteVersuche?.[art];
    if (!v) return '';
    if (v.ok) return `letzter Versuch ${escapeHtml(quelleAlterText(v.zeit))} ok`;
    return `letzter Versuch ${escapeHtml(quelleAlterText(v.zeit))} fehlgeschlagen`;
  }

  function versuchMerken(art, ok) {
    state.letzteVersuche = state.letzteVersuche || {};
    state.letzteVersuche[art] = { ok: !!ok, zeit: new Date().toISOString() };
  }

  function pdfAenderungsText(info) {
    if (!info || typeof info.eintraege !== 'number') return '';
    if (info.eintraege === 0) return `keine Änderungen${pdfKlassenText()}`;
    return `${info.eintraege} ${info.eintraege === 1 ? 'Änderung' : 'Änderungen'}${pdfKlassenText()}`;
  }

  function pdfStatusHtml(key, datum, nurVorhanden = false) {
    const info = state.pdfInfos[key];
    const seite = state.vertretungsSeite || '';
    const seitenLink = seite
      ? `<a class="pdf-status-link" href="${escapeHtml(seite)}" target="_blank" rel="noopener">Vertretungsplan ↗</a>`
      : '';
    const refresh = '';
    if (info && typeof info === 'object') {
      // Die heruntergeladene Datei liegt nur lokal; veröffentlicht wird nur der
      // Online-PDF-Link der Schule, damit der Link auch auf GitHub Pages funktioniert.
      const online = info.url
        ? `<a class="pdf-status-link" href="${escapeHtml(info.url)}" target="_blank" rel="noopener">PDF online ↗</a>`
        : seitenLink;
      const aenderung = pdfAenderungsText(info);
      const kern = aenderung
        ? `Vertretungs-PDF eingelesen · ${escapeHtml(aenderung)}`
        : 'Vertretungs-PDF eingelesen';
      const klasse = Number(info.eintraege) > 0 ? 'ist-geaendert' : 'ist-vorhanden';
      const stand = info.heruntergeladen ? ` · Stand ${escapeHtml(quelleAlterText(info.heruntergeladen))}` : '';
      return `<p class="pdf-status ${klasse}" role="status"><span class="status-zeile">📄 ${zeitVorn(info.heruntergeladen)}${kern}${stand}${online ? ` · ${online}` : ''}</span>${refresh}</p>`;
    }
    // Am Wochenende erwarten wir gar keinen Plan – deshalb keine Warnung.
    if (datum.getDay() === 0 || datum.getDay() === 6) return '';
    if (nurVorhanden) return '';
    const versuch = state.pdfVersuche[key];
    if (!versuch) {
      return `<p class="pdf-status ist-offen" role="status"><span class="status-zeile">📄 Vertretungs-PDF für ${formatShortDate(datum)} noch nicht geprüft${seitenLink ? ` · ${seitenLink}` : ''}</span>${refresh}</p>`;
    }
    const versuchText = letzterVersuchText('pdf') ? ` · ${letzterVersuchText('pdf')}` : '';
    return `<p class="pdf-status ist-fehlend" role="status"><span class="status-zeile">⚠️ ${zeitVorn(versuch)}Vertretungs-PDF für ${formatShortDate(datum)} noch nicht vorhanden${seitenLink ? ` · ${seitenLink}` : ''}${versuchText}</span>${refresh}</p>`;
  }

  /** MNSpro-Stand für genau diesen Tag – Änderungen werden pro Tag gezählt. */
  function mnsStatusHtml(key, datum) {
    const zeit = state.quellenZeiten.mns;
    const refresh = '';
    if (!zeit) {
      const fehler = state.quellenFehler?.mns?.length ? ` · ${escapeHtml(state.quellenFehler.mns[0].replace(/^[^:]+: /, ''))}` : '';
      const versuch = letzterVersuchText('mnspro') ? ` · ${letzterVersuchText('mnspro')}` : '';
      return `<p class="mns-status ist-offen" role="status"><span class="status-zeile">📚 MNSpro noch nicht geladen${fehler} · ${mnsLinkHtml()}${versuch}</span>${refresh}</p>`;
    }
    const tag = state.mnsProTag[key];
    const wochenende = datum.getDay() === 0 || datum.getDay() === 6;
    if (wochenende && (!tag || !tag.gesamt)) return '';
    const stand = ` · Stand ${escapeHtml(quelleAlterText(zeit))}`;
    if (!tag || !tag.gesamt) {
      return `<p class="mns-status ist-offen" role="status"><span class="status-zeile">📚 ${zeitVorn(zeit)}MNSpro: keine Einträge${stand} · ${mnsLinkHtml()}</span>${refresh}</p>`;
    }
    const text = tag.geaendert === 0
      ? 'MNSpro: keine Änderungen'
      : `MNSpro: ${tag.geaendert} ${tag.geaendert === 1 ? 'Änderung' : 'Änderungen'}`;
    const klasse = tag.geaendert ? 'ist-geaendert' : 'ist-vorhanden';
    return `<p class="mns-status ${klasse}" role="status"><span class="status-zeile">📚 ${zeitVorn(zeit)}${escapeHtml(text)}${stand} · ${mnsLinkHtml()}</span>${refresh}</p>`;
  }

  /** Kurzform für die schmalen Tagespalten der Wochenansicht. */
  function pdfKompaktHtml(key, datum) {
    const info = state.pdfInfos[key];
    const seite = state.vertretungsSeite || '';
    if (info && typeof info === 'object') {
      const aenderung = pdfAenderungsText(info);
      const sichtbar = typeof info.eintraege === 'number'
        ? (info.eintraege === 0 ? '✓' : String(info.eintraege))
        : '✓';
      const zeit = info.heruntergeladen ? `${escapeHtml(pdfKurzZeit(info.heruntergeladen))} · ` : '';
      const titel = `Vertretungs-PDF eingelesen${aenderung ? ` · ${aenderung}` : ''}${info.heruntergeladen ? ` · Stand ${uhrzeitAusIso(info.heruntergeladen)}` : ''}`;
      const link = info.url
        ? ` <a class="pdf-status-link" href="${escapeHtml(info.url)}" target="_blank" rel="noopener" title="PDF online öffnen" aria-label="PDF online öffnen">↗</a>`
        : (seite ? ` <a class="pdf-status-link" href="${escapeHtml(seite)}" target="_blank" rel="noopener" title="Vertretungsplan öffnen" aria-label="Vertretungsplan öffnen">↗</a>` : '');
      const klasse = Number(info.eintraege) > 0 ? 'ist-geaendert' : 'ist-vorhanden';
      return `<div class="pdf-status pdf-status-kompakt ${klasse}" title="${escapeHtml(titel)}" aria-label="${escapeHtml(titel)}"><span class="status-zeile">PDF ${zeit}${sichtbar}${link}</span></div>`;
    }
    if (datum.getDay() === 0 || datum.getDay() === 6) {
      return '<div class="pdf-status pdf-status-kompakt" title="Wochenende – kein Plan erwartet">PDF ·</div>';
    }
    const versuch = state.pdfVersuche[key];
    if (!versuch) {
      const titel = `Vertretungs-PDF für ${formatShortDate(datum)} noch nicht geprüft`;
      const link = seite ? ` <a class="pdf-status-link" href="${escapeHtml(seite)}" target="_blank" rel="noopener" title="Vertretungsplan öffnen" aria-label="Vertretungsplan öffnen">↗</a>` : '';
      return `<div class="pdf-status pdf-status-kompakt ist-offen" title="${escapeHtml(titel)}" aria-label="${escapeHtml(titel)}"><span class="status-zeile">PDF ?${link}</span></div>`;
    }
    const titel = `Vertretungs-PDF für ${formatShortDate(datum)} noch nicht vorhanden · zuletzt geprüft ${uhrzeitAusIso(versuch)}`;
    const link = seite ? ` <a class="pdf-status-link" href="${escapeHtml(seite)}" target="_blank" rel="noopener" title="Vertretungsplan öffnen" aria-label="Vertretungsplan öffnen">↗</a>` : '';
    return `<div class="pdf-status pdf-status-kompakt ist-fehlend" title="${escapeHtml(titel)}" aria-label="${escapeHtml(titel)}"><span class="status-zeile">PDF ⚠️ ${escapeHtml(pdfKurzZeit(versuch))}${link}</span></div>`;
  }

  /** MNSpro-Kurzform für die Wochenansicht. */
  function mnsKompaktHtml(key, datum) {
    const zeit = state.quellenZeiten.mns;
    const tag = state.mnsProTag[key];
    const wochenende = datum.getDay() === 0 || datum.getDay() === 6;
    if (!zeit || (wochenende && (!tag || !tag.gesamt))) return '';
    const kurz = escapeHtml(pdfKurzZeit(zeit));
    if (!tag || !tag.gesamt) {
      const titel = `MNSpro: keine Einträge · Stand ${uhrzeitAusIso(zeit)}`;
      return `<div class="pdf-status pdf-status-kompakt ist-offen" title="${escapeHtml(titel)}" aria-label="${escapeHtml(titel)}"><span class="status-zeile">MNS – · ${kurz}</span></div>`;
    }
    const sichtbar = tag.geaendert ? String(tag.geaendert) : '✓';
    const text = tag.geaendert
      ? `MNSpro: ${tag.geaendert} ${tag.geaendert === 1 ? 'Änderung' : 'Änderungen'}`
      : 'MNSpro: keine Änderungen';
    const titel = `${text} · Stand ${uhrzeitAusIso(zeit)}`;
    const klasse = tag.geaendert ? 'ist-geaendert' : 'ist-vorhanden';
    return `<div class="pdf-status pdf-status-kompakt ${klasse}" title="${escapeHtml(titel)}" aria-label="${escapeHtml(titel)}"><span class="status-zeile">MNS ${sichtbar} · ${kurz}</span></div>`;
  }

  function importZeit(meta) {
    return String(meta?.importiert || meta?.letzterAbruf || '');
  }

  function hinweis(art, text) {
    const liste = state.quellenFehler[art];
    const wert = String(text);
    if (!liste.includes(wert)) liste.push(wert);
  }

  function warnungHinzufuegen(text) {
    const wert = String(text);
    if (!state.warnings.includes(wert)) state.warnings.push(wert);
  }

  function personFuerDatei(datei) {
    const schluessel = {
      'kalender.json': 'familie',
      'schulkalender.json': 'schule',
      'kalender1.json': 'kalender1',
      'arbeit.json': 'arbeit',
      'mnspro.json': 'mnspro',
      'vertretungen.json': 'vertretungen'
    }[datei];
    const person = String(state.quellen?.[schluessel]?.person || '').trim();
    return person && person !== 'Alle' ? person : '';
  }

  function kalenderName(datei) {
    const person = personFuerDatei(datei);
    const zusatz = {
      'kalender.json': 'Familie',
      'schulkalender.json': 'Schule',
      'arbeit.json': 'Arbeit'
    }[datei] || '';
    return ['Kalender', person, zusatz].filter(Boolean).join(' ');
  }

  /** Neuester gültiger Zeitstempel – die Anzeige übernimmt zeitVorn(). */
  function letzteUhrzeit(zeiten) {
    const gueltig = zeiten.filter((zeit) => Number.isFinite(Date.parse(zeit)))
      .sort((a, b) => Date.parse(b) - Date.parse(a));
    return gueltig.length ? gueltig[0] : '';
  }

  function kurzerGrund(text) {
    const wert = String(text);
    if (/konnte nicht geladen werden/i.test(wert)) return 'konnte nicht geladen werden';
    if (/nicht verfügbar/i.test(wert)) return 'nicht verfügbar';
    if (/fehlgeschlagen/i.test(wert)) return 'fehlgeschlagen';
    return wert.split(':')[0].slice(0, 70);
  }

  function quellenStatusHtml() {
    const mnsFehler = state.quellenFehler.mns;
    const kalenderFehler = state.quellenFehler.kalender;
    const mnsZeit = letzteUhrzeit([state.quellenZeiten.mns]);
    const kalenderZeit = letzteUhrzeit(state.quellenZeiten.kalender);
    const mnsPerson = personFuerDatei('mnspro.json');
    const mnsName = `MNSpro${mnsPerson ? ` (${mnsPerson})` : ''}`;

    const kalenderMeldungen = kalenderFehler.map((warnung) => {
      const trenn = warnung.indexOf(': ');
      const name = trenn >= 0 ? warnung.slice(0, trenn) : 'Kalender';
      const grund = trenn >= 0 ? warnung.slice(trenn + 2) : warnung;
      return `${name} unvollständig (${kurzerGrund(grund)})`;
    });

    const kalenderAmpel = quelleAmpel(kalenderZeit, kalenderFehler[0] || '', 90);
    const mnsAmpel = quelleAmpel(mnsZeit, mnsFehler[0] || '', 90);
    const pdfZeiten = Object.values(state.pdfInfos || {}).map((i) => i?.heruntergeladen).filter(Boolean);
    const pdfLetzter = letzteUhrzeit(pdfZeiten);
    const pdfFehler = Object.keys(state.pdfVersuche || {}).length && !pdfLetzter ? 'nicht vorhanden' : '';
    const pdfAmpel = quelleAmpel(pdfLetzter, pdfFehler, 24 * 60);

    const aktualisiert = state.letzteAktualisierung
      ? `<p class="quellen-status ${state.aktualisierungVeraltet ? 'ist-fehlend' : 'ist-vorhanden'}" role="status">${state.aktualisierungVeraltet ? '⚠️' : '🕒'} ${zeitVorn(state.letzteAktualisierung)}${state.aktualisierungVeraltet ? 'Aktualisierung ausgeblieben' : 'Zuletzt aktualisiert'} · ${escapeHtml(quelleAlterText(state.letzteAktualisierung))}</p>`
      : '';

    const zeilen = [
      `<div class="quelle-zeile"><span class="quelle-ampel ${kalenderAmpel.klasse}" title="${kalenderAmpel.label}">${kalenderAmpel.icon}</span><span class="quelle-text"><strong>Kalender</strong> ${kalenderZeit ? escapeHtml(quelleAlterText(kalenderZeit)) : 'kein Stand'}${kalenderMeldungen.length ? ` · ${escapeHtml(kalenderMeldungen.join(' · '))}` : ' · aktuell'}${letzterVersuchText('kalender') ? ` · ${letzterVersuchText('kalender')}` : ''}</span></div>`,
      `<div class="quelle-zeile"><span class="quelle-ampel ${mnsAmpel.klasse}" title="${mnsAmpel.label}">${mnsAmpel.icon}</span><span class="quelle-text"><strong>${escapeHtml(mnsName)}</strong> ${mnsZeit ? escapeHtml(quelleAlterText(mnsZeit)) : 'kein Stand'}${mnsFehler.length ? ` · ${escapeHtml(mnsFehler[0].replace(/^[^:]+: /, ''))}` : ' · bereit'}${letzterVersuchText('mnspro') ? ` · ${letzterVersuchText('mnspro')}` : ''} · ${mnsLinkHtml()}</span></div>`,
      `<div class="quelle-zeile"><span class="quelle-ampel ${pdfAmpel.klasse}" title="${pdfAmpel.label}">${pdfAmpel.icon}</span><span class="quelle-text"><strong>Vertretungs-PDF</strong> ${pdfLetzter ? escapeHtml(quelleAlterText(pdfLetzter)) : 'kein Stand'}${pdfFehler && !pdfLetzter ? ' · noch kein passendes PDF' : ''}${letzterVersuchText('pdf') ? ` · ${letzterVersuchText('pdf')}` : ''}</span></div>`
    ];

    return `<div class="quellen-panel">
      ${aktualisiert}
      <div class="quellen-kopf"><span class="quellen-kopf-titel">Datenquellen</span><span class="quellen-kopf-hinweis">Stand pro Quelle</span>${refreshMiniBtn(['kalender','mnspro','pdf'], 'Alles aktualisieren', 'Alles aktualisieren (auf GitHub Pages: kompletter Abgleich)')}</div>
      <div class="quellen-liste">${zeilen.join('')}</div>
      ${renderLegendeHtml()}
    </div>`;
  }

  function sortByTime(items) {
    return items.slice().sort((a, b) =>
      a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime) || a.title.localeCompare(b.title, 'de')
    );
  }

  function isCancelled(item) {
    const diffEntfall = (item.changes || []).some((aenderung) => aenderung.entfaellt);
    const text = `${item.title} ${item.details} ${item.hinweis || ''}`;
    return item.istEntfallen || diffEntfall || /entfällt|fällt aus|abgesagt|geschlossen/i.test(text);
  }

  function loadPersonList(key) {
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      if (Array.isArray(saved) && saved.every((person) => typeof person === 'string') &&
          new Set(saved).size === saved.length) {
        return saved.slice();
      }
    } catch (_) { /* gespeicherter Wert nicht lesbar */ }
    return null;
  }

  function savePersonList(key, list) {
    try { localStorage.setItem(key, JSON.stringify(list)); } catch (_) { /* Speicher nicht verfügbar */ }
  }

  function loadFilter() {
    return loadPersonList(FILTER_KEY) || [];
  }

  function loadSolo() {
    return loadPersonList(SOLO_KEY) || [];
  }

  function istTagesAnsicht() {
    return state.modus !== 'week';
  }

  function istWochenAnsicht() {
    return state.modus === 'week';
  }

  function wochenOffset() {
    return state.modus === 'week' ? state.offset : 0;
  }

  function ansichtTage() {
    return istTagesAnsicht() ? 1 : 7;
  }

  function viewAusUrl() {
    const wert = new URLSearchParams(location.search).get('view');
    if (wert === 'today' || wert === 'yesterday' || wert === 'tomorrow') return { modus: 'day', offset: TAGE_OFFSET[wert] || 0 };
    if (wert === 'week' || wert === 'week-prev' || wert === 'week-next') {
      return { modus: 'week', offset: wert === 'week-prev' ? -1 : (wert === 'week-next' ? 1 : 0) };
    }
    return null;
  }

  function loadViewState() {
    const url = viewAusUrl();
    if (url) return url;
    try {
      const saved = localStorage.getItem(VIEW_KEY);
      if (saved === 'people' || saved === 'week') return { modus: 'week', offset: 0 };
      if (saved === 'week-prev') return { modus: 'week', offset: -1 };
      if (saved === 'week-next') return { modus: 'week', offset: 1 };
      if (saved === 'yesterday') return { modus: 'day', offset: -1 };
      if (saved === 'tomorrow') return { modus: 'day', offset: 1 };
      if (saved === 'today') return { modus: 'day', offset: 0 };
      // Neues Format: "day:0" / "week:-1"
      const m = /^([a-z]+):(-?\d+)$/.exec(String(saved || ''));
      if (m && (m[1] === 'day' || m[1] === 'week')) return { modus: m[1], offset: Number(m[2]) };
    } catch (_) { /* Speicher nicht verfügbar */ }
    return { modus: 'day', offset: 0 };
  }

  function loadPersonenModus() {
    try {
      if (localStorage.getItem(VIEW_KEY) === 'people') return true;
      return localStorage.getItem(PERSONEN_KEY) === '1';
    } catch (_) { /* Speicher nicht verfügbar */ }
    return false;
  }

  function alteAnsichtAufraeumen() {
    try {
      if (localStorage.getItem(VIEW_KEY) === 'people') localStorage.setItem(VIEW_KEY, 'week');
    } catch (_) { /* Speicher nicht verfügbar */ }
  }

  function loadFilterCollapsed() {
    try {
      return localStorage.getItem(FILTER_COLLAPSED_KEY) === '1';
    } catch (_) { /* Speicher nicht verfügbar */ }
    return false;
  }

  function loadNotifyEnabled() {
    try {
      return localStorage.getItem(NOTIFY_KEY) === '1';
    } catch (_) { /* Speicher nicht verfügbar */ }
    return false;
  }

  function saveNotifyEnabled(value) {
    try { localStorage.setItem(NOTIFY_KEY, value ? '1' : '0'); } catch (_) { /* Speicher nicht verfügbar */ }
  }

  function sprungButtonsAktualisieren() {
    if (elements.jumpNow) {
      // Die aktuelle Uhrzeit gibt es nur in der aktuellen Ansicht (Heute/Diese Woche).
      elements.jumpNow.hidden = !(state.offset === 0);
    }
    if (elements.zoomReset) elements.zoomReset.hidden = Math.abs(state.zoom - 1) < 0.005;
  }

  function zoomSetzen(wert, speichern = true) {
    const begrenzt = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, wert));
    state.zoom = Math.round(begrenzt * 100) / 100;
    document.documentElement.style.setProperty('--ui-zoom', String(state.zoom));
    sprungButtonsAktualisieren();
    if (!speichern) return;
    try { localStorage.setItem(ZOOM_KEY, String(state.zoom)); } catch (_) { /* Speicher nicht verfügbar */ }
  }

  function loadZoom() {
    let gespeichert = 1;
    try {
      const wert = Number(localStorage.getItem(ZOOM_KEY));
      if (Number.isFinite(wert) && wert > 0) gespeichert = wert;
    } catch (_) { /* Speicher nicht verfügbar */ }
    zoomSetzen(gespeichert);
  }

  function saveView() {
    try { localStorage.setItem(VIEW_KEY, `${state.modus}:${state.offset}`); } catch (_) { /* Speicher nicht verfügbar */ }
  }

  function navAktualisieren() {
    if (!elements.zeitHeute) return;
    const istHeute = state.offset === 0;
    elements.zeitHeute.textContent = istHeute ? 'Heute' : 'Heute ↺';
    elements.zeitHeute.classList.toggle('is-aktuell', istHeute);
    elements.zeitHeute.title = istHeute ? 'Aktueller Zeitraum' : 'Zurück zu heute';
    elements.modusTag.classList.toggle('is-active', state.modus === 'day');
    elements.modusTag.setAttribute('aria-pressed', String(state.modus === 'day'));
    elements.modusWoche.classList.toggle('is-active', state.modus === 'week');
    elements.modusWoche.setAttribute('aria-pressed', String(state.modus === 'week'));
    elements.zeitPrev.title = state.modus === 'week' ? 'Eine Woche zurück' : 'Einen Tag zurück';
    elements.zeitNext.title = state.modus === 'week' ? 'Eine Woche vor' : 'Einen Tag vor';
  }

  function savePersonenModus() {
    try { localStorage.setItem(PERSONEN_KEY, state.nachPersonen ? '1' : '0'); } catch (_) { /* Speicher nicht verfügbar */ }
  }

  function aktivitaet(message) {
    const zeit = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const zeile = `${zeit}  ${message}`;
    state.aktivitaet.push(zeile);
    if (state.aktivitaet.length > 80) state.aktivitaet = state.aktivitaet.slice(-80);
    if (elements.activityLog) {
      elements.activityLog.value = state.aktivitaet.slice(-8).join('\n');
      elements.activityLog.scrollTop = elements.activityLog.scrollHeight;
    }
  }

  function toast(message) {
    elements.toast.textContent = message;
    elements.toast.hidden = false;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => { elements.toast.hidden = true; }, 1800);
  }

  /* ---------- Anfahrts-Erinnerungen (nur bei geöffneter App) ---------- */

  function erinnerungUnterstuetzt() {
    return typeof Notification !== 'undefined';
  }

  function erinnerungAktiv() {
    return state.notifyEnabled && erinnerungUnterstuetzt() && Notification.permission === 'granted';
  }

  function erinnerungStatusText() {
    if (!erinnerungUnterstuetzt()) return 'Erinnerungen werden von diesem Browser nicht unterstützt.';
    if (Notification.permission === 'denied') return 'Benachrichtigungen sind im Browser blockiert.';
    if (erinnerungAktiv()) return 'Anfahrts-Erinnerungen sind aktiv, solange diese App geöffnet ist (15 Minuten vorher).';
    return 'Anfahrts-Erinnerungen sind aus.';
  }

  function erinnerungUiAktualisieren() {
    const btn = elements.notifyBtn;
    if (!btn) return;
    const aktiv = erinnerungAktiv();
    btn.classList.toggle('ist-aktiv', aktiv);
    btn.setAttribute('aria-pressed', aktiv ? 'true' : 'false');
    btn.textContent = aktiv ? '🔔' : '🔕';
    btn.title = erinnerungStatusText();
    btn.setAttribute('aria-label', aktiv ? 'Anfahrts-Erinnerungen aktiv' : 'Anfahrts-Erinnerungen aus');
  }

  function erinnerungStart(item) {
    const tag = parseDate(item.date);
    if (!tag) return null;
    return new Date(tag.getFullYear(), tag.getMonth(), tag.getDate(), 0, minutenAusZeit(item.startTime));
  }

  function erinnerungSenden(item) {
    const start = erinnerungStart(item);
    if (!start) return;
    const zeit = start.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    const name = (Array.isArray(item.personen) ? item.personen : [item.person]).filter(Boolean).join(', ');
    const ziel = item.title || item.fach || 'Termin';
    const ort = item.ort ? ` · ${item.ort}` : '';
    const body = `${zeit} ${ziel}${name ? ` · ${name}` : ''}${ort}`;
    try {
      new Notification('Anfahrt in 15 Minuten', { body, tag: `fahrt-${item.id}` });
      aktionProtokollieren(`Erinnerung: ${body}`);
    } catch (_) {
      // Benachrichtigung konnte nicht angezeigt werden (z. B. blockiert)
    }
  }

  function erinnerungenPruefen() {
    if (!erinnerungAktiv()) return;
    const jetzt = Date.now();
    const bald = jetzt + 15 * 60 * 1000;
    (state.items || []).forEach((item) => {
      if (!istHinfahrt(item)) return;
      if (state.notifiedIds.has(item.id)) return;
      const start = erinnerungStart(item);
      if (!start) return;
      const ts = start.getTime();
      if (ts <= jetzt) { state.notifiedIds.add(item.id); return; } // schon vorbei
      if (ts <= bald) {
        state.notifiedIds.add(item.id);
        erinnerungSenden(item);
      }
    });
  }

  async function erinnerungUmschalten() {
    if (!erinnerungUnterstuetzt()) {
      toast('Benachrichtigungen werden hier nicht unterstützt.');
      erinnerungUiAktualisieren();
      return;
    }
    if (erinnerungAktiv()) {
      state.notifyEnabled = false;
      saveNotifyEnabled(false);
      erinnerungUiAktualisieren();
      toast('Anfahrts-Erinnerungen aus.');
      return;
    }
    if (Notification.permission === 'denied') {
      toast('Benachrichtigungen sind im Browser blockiert.');
      erinnerungUiAktualisieren();
      return;
    }
    let permission = Notification.permission;
    if (permission !== 'granted') {
      try { permission = await Notification.requestPermission(); } catch (_) { permission = 'denied'; }
    }
    if (permission === 'granted') {
      state.notifyEnabled = true;
      saveNotifyEnabled(true);
      erinnerungUiAktualisieren();
      toast('Erinnerungen aktiv (nur solange die App geöffnet ist).');
      erinnerungenPruefen();
    } else {
      state.notifyEnabled = false;
      saveNotifyEnabled(false);
      erinnerungUiAktualisieren();
      toast('Benachrichtigung nicht erlaubt.');
    }
  }

  /* ---------- Daten laden ---------- */

  function normalizeItems(raw) {
    if (!Array.isArray(raw)) throw new Error('Ungültiges Datenformat');

    const items = raw.filter((item) =>
      item && typeof item.id !== 'undefined' &&
      typeof item.person === 'string' && item.person.length > 0 &&
      Object.prototype.hasOwnProperty.call(SOURCES, item.source) &&
      /^\d{4}-\d{2}-\d{2}$/.test(item.date) &&
      /^\d{2}:\d{2}$/.test(item.startTime)
    ).map((item) => ({
      id: String(item.id),
      person: item.person,
      personen: Array.isArray(item.personen) && item.personen.length
        ? item.personen.filter((person) => typeof person === 'string' && person.length > 0)
        : [item.person],
      source: item.source,
      date: item.date,
      startTime: item.startTime,
      endTime: /^\d{2}:\d{2}$/.test(item.endTime) ? item.endTime : '',
      title: String(item.title || 'Ohne Titel'),
      details: String(item.details || ''),
      isSubstitution: Boolean(item.isSubstitution),
      sources: Array.isArray(item.sources) && item.sources.length
        ? item.sources.filter((source) => Object.prototype.hasOwnProperty.call(SOURCES, source))
        : [item.source],
      changes: Array.isArray(item.changes)
        ? item.changes.filter((aenderung) => aenderung && aenderung.feld)
          .map((aenderung) => ({
            feld: String(aenderung.feld),
            alt: String(aenderung.alt || ''),
            neu: String(aenderung.neu || ''),
            entfaellt: Boolean(aenderung.entfaellt)
          }))
        : [],
      hinweis: String(item.hinweis || ''),
      istEntfallen: Boolean(item.istEntfallen)
    }));

    return sortByTime(items);
  }

  function kalenderwoche(datum) {
    const ziel = new Date(Date.UTC(datum.getFullYear(), datum.getMonth(), datum.getDate()));
    ziel.setUTCDate(ziel.getUTCDate() + 4 - (ziel.getUTCDay() || 7));
    const jahresanfang = new Date(Date.UTC(ziel.getUTCFullYear(), 0, 1));
    return Math.ceil((((ziel - jahresanfang) / 86400000) + 1) / 7);
  }

  function passtZumWochenrhythmus(eintrag, datum) {
    const modus = eintrag.wochenrhythmus;
    if (!modus || !['gerade', 'ungerade'].includes(modus)) return true;
    const istGerade = kalenderwoche(datum) % 2 === 0;
    return modus === 'gerade' ? istGerade : !istGerade;
  }

  function istImZeitraum(eintrag, datum) {
    const tag = dateKey(datum);
    if (eintrag.gueltigAb && tag < eintrag.gueltigAb) return false;
    if (eintrag.gueltigBis && tag > eintrag.gueltigBis) return false;
    return true;
  }

  function ferienTage(raw) {
    const tage = new Set();
    (raw.meta?.ferien || []).forEach((block) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(block.von)) return;
      const ende = /^\d{4}-\d{2}-\d{2}$/.test(block.bis) ? parseDate(block.bis) : parseDate(block.von);
      for (let tag = parseDate(block.von); tag <= ende; tag = addDays(tag, 1)) tage.add(dateKey(tag));
    });
    return tage;
  }

  function expandStundenplaene(raw) {
    if (!raw || !Array.isArray(raw.entries)) throw new Error('Ungültiges Stundenplan-Format');

    const gueltigVon = parseDate(raw.meta?.gueltigVon || '2026-08-01');
    const gueltigBis = parseDate(raw.meta?.gueltigBis || '2027-07-31');
    const gesperrteTage = ferienTage(raw);
    const aenderungen = Array.isArray(raw.aenderungen) ? raw.aenderungen : [];
    const proWochentag = new Map();

    const eintragHinzufuegen = (eintrag) => {
      if (!eintrag.person || !/^\d{2}:\d{2}$/.test(eintrag.startTime)) return;
      (eintrag.wochentage || []).forEach((kuerzel) => {
        const wochentag = WOCHENTAGE[kuerzel];
        if (!wochentag) return;
        if (!proWochentag.has(wochentag)) proWochentag.set(wochentag, []);
        proWochentag.get(wochentag).push(eintrag);
      });
    };

    raw.entries.forEach(eintragHinzufuegen);

    const termine = [];
    for (let datum = new Date(gueltigVon); datum <= gueltigBis; datum = addDays(datum, 1)) {
      const tag = dateKey(datum);
      if (gesperrteTage.has(tag)) continue;

      const aktiveAenderungen = aenderungen.filter((aenderung) => istImZeitraum(aenderung, datum));
      const ersetzteIds = new Set(aktiveAenderungen.filter((aenderung) => aenderung.ersetzt).map((aenderung) => aenderung.ersetzt));
      const kandidaten = (proWochentag.get(datum.getDay()) || []).slice();

      aktiveAenderungen.forEach((aenderung) => {
        const passt = (aenderung.wochentage || []).some((kuerzel) => WOCHENTAGE[kuerzel] === datum.getDay());
        if (aenderung.aktion !== 'entfernt' && passt) kandidaten.push(aenderung);
      });

      kandidaten
        .filter((eintrag) => !ersetzteIds.has(eintrag.id))
        .filter((eintrag) => istImZeitraum(eintrag, datum))
        .filter((eintrag) => passtZumWochenrhythmus(eintrag, datum))
        .forEach((eintrag) => {
          termine.push({
            id: `sp-${eintrag.id}-${tag}`,
            person: eintrag.person,
            source: 'timetable',
            date: tag,
            startTime: eintrag.startTime,
            endTime: /^\d{2}:\d{2}$/.test(eintrag.endTime) ? eintrag.endTime : '',
            title: String(eintrag.title || 'Ohne Titel'),
            details: String(eintrag.details || ''),
            rad: Boolean(eintrag.rad),
            isSubstitution: false,
            isInactive: Boolean(eintrag.istInaktiv)
          });
        });
    }

    return termine;
  }

  function itemSchluessel(item) {
    return `${item.person}|${item.date}|${item.startTime}|${item.endTime}`;
  }

  function mergeSchluessel(item) {
    const personen = personenVon(item).slice()
      .sort((a, b) => personNamen().indexOf(a) - personNamen().indexOf(b));
    return `${personen.join('+')}|${item.date}|${item.startTime}`;
  }

  function eindeutig(werte) {
    const gesehen = new Set();
    return werte.filter((wert) => {
      const schluessel = String(wert || '').trim().toLocaleLowerCase('de');
      if (!schluessel || gesehen.has(schluessel)) return false;
      gesehen.add(schluessel);
      return true;
    });
  }

  function textteileZusammen(items, feld) {
    return eindeutig(items.flatMap((item) =>
      String(item[feld] || '').split(' · ').map((teil) => teil.trim())
    )).join(' · ');
  }

  function titelZusammen(items) {
    const titel = eindeutig(items.map((item) => item.title)).filter((kandidat) =>
      !items.some((item) => item.title !== kandidat &&
        item.title.toLocaleLowerCase('de').includes(kandidat.toLocaleLowerCase('de')))
    );
    titel.sort((a, b) => {
      const aMitAenderung = items.some((item) => item.title === a && (item.changes || []).length);
      const bMitAenderung = items.some((item) => item.title === b && (item.changes || []).length);
      return Number(bMitAenderung) - Number(aMitAenderung);
    });
    return titel.join(' · ') || items[0].title;
  }

  function aenderungenZusammen(items) {
    const ergebnis = [];
    items.forEach((item) => (item.changes || []).forEach((aenderung) => {
      const schluessel = [aenderung.feld, aenderung.alt, aenderung.neu, aenderung.entfaellt].join('|');
      if (!ergebnis.some((vorhanden) =>
        [vorhanden.feld, vorhanden.alt, vorhanden.neu, vorhanden.entfaellt].join('|') === schluessel
      )) ergebnis.push(aenderung);
    }));
    return ergebnis;
  }

  function eintraegeZusammenfuehren(items) {
    const gruppen = new Map();
    items.forEach((item) => {
      const schluessel = mergeSchluessel(item);
      if (!gruppen.has(schluessel)) gruppen.set(schluessel, []);
      gruppen.get(schluessel).push(item);
    });

    return Array.from(gruppen.values()).map((gruppe) => {
      if (gruppe.length === 1) return gruppe[0];
      const zeitliche = gruppe.map((item) => item.endTime || '').sort();
      const quellen = eindeutig(gruppe.flatMap((item) =>
        Array.isArray(item.sources) && item.sources.length ? item.sources : [item.source]
      ));
      const personen = eindeutig(gruppe.flatMap(personenVon))
        .sort((a, b) => personNamen().indexOf(a) - personNamen().indexOf(b));

      return {
        ...gruppe[0],
        person: personen[0] || gruppe[0].person,
        personen: personen.length ? personen : personenVon(gruppe[0]),
        source: gruppe[0].source,
        startTime: gruppe.reduce((fruehest, item) => item.startTime < fruehest ? item.startTime : fruehest, gruppe[0].startTime),
        endTime: zeitliche[zeitliche.length - 1] || gruppe[0].endTime,
        sources: quellen,
        title: titelZusammen(gruppe),
        details: textteileZusammen(gruppe, 'details'),
        hinweis: textteileZusammen(gruppe, 'hinweis'),
        changes: aenderungenZusammen(gruppe),
        isSubstitution: gruppe.some((item) => item.isSubstitution),
        istEntfallen: gruppe.some((item) => item.istEntfallen),
        isInactive: gruppe.some((item) => item.isInactive),
        rad: gruppe.some((item) => item.rad)
      };
    });
  }

  function vertretungenEinbauen(stundenplan, vertretungen) {
    const planNachSchluessel = new Map();
    stundenplan.forEach((item) => {
      const schluessel = itemSchluessel(item);
      if (!planNachSchluessel.has(schluessel)) planNachSchluessel.set(schluessel, item);
    });

    function basisFuer(vertretung) {
      const exakt = planNachSchluessel.get(itemSchluessel(vertretung));
      if (exakt && !exakt.isSubstitution) return [exakt];
      // Fallback: ein Vertretungs-Block (z. B. Stunden 5-6) kann mehrere
      // Stundenplan-Slots abdecken. Dann alle passenden Slots ersetzen.
      return stundenplan.filter((item) =>
        !item.isSubstitution
        && item.person === vertretung.person
        && item.date === vertretung.date
        && item.startTime >= vertretung.startTime
        && item.endTime <= vertretung.endTime
      );
    }

    const ersetzteIds = new Set();
    const eingearbeitet = [];
    vertretungen.forEach((vertretung) => {
      const treffer = basisFuer(vertretung).filter((basis) => !ersetzteIds.has(basis.id));
      if (!treffer.length) {
        eingearbeitet.push(vertretung);
        return;
      }

      treffer.forEach((basis) => {
        ersetzteIds.add(basis.id);
        const entfall = isCancelled(vertretung);
        const raumTreffer = /Raum\s+([^\s·]+)/i.exec(basis.details);
        const alterRaum = raumTreffer ? raumTreffer[1] : '';

        // Beim Ausfall bleiben die Werte des Stundenplans durchgestrichen stehen.
        // Bei einem Wechsel kommen die alten und neuen Werte aus dem Vertretungs-PDF.
        const diff = entfall
          ? [
              { feld: 'Fach', alt: basis.title, neu: '', entfaellt: true },
              ...(alterRaum ? [{ feld: 'Raum', alt: alterRaum, neu: '', entfaellt: true }] : [])
            ]
          : vertretung.changes;

        eingearbeitet.push({
          ...basis,
          id: `${basis.id}--${vertretung.id}`,
          source: 'substitution',
          sources: ['timetable', 'substitution'],
          changes: diff,
          hinweis: vertretung.hinweis || vertretung.details,
          details: '',
          isSubstitution: true,
          title: basis.title
        });
      });
    });

    return stundenplan.filter((item) => !ersetzteIds.has(item.id)).concat(eingearbeitet);
  }

  function base64ZuBytes(text) {
    const normalisiert = String(text).replace(/-/g, '+').replace(/_/g, '/');
    const binär = atob(normalisiert);
    const bytes = new Uint8Array(binär.length);
    for (let index = 0; index < binär.length; index += 1) bytes[index] = binär.charCodeAt(index);
    return bytes;
  }

  async function entschluesseln(paket, passwort) {
    const material = await crypto.subtle.importKey(
      'raw', new TextEncoder().encode(passwort), 'PBKDF2', false, ['deriveKey']
    );
    const schluessel = await crypto.subtle.deriveKey(
      {
        name: 'PBKDF2', salt: base64ZuBytes(paket.salt),
        iterations: Number(paket.iterationen) || 1000000, hash: 'SHA-256'
      },
      material,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
    const klartext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64ZuBytes(paket.iv) }, schluessel, base64ZuBytes(paket.daten)
    );
    return JSON.parse(new TextDecoder().decode(klartext));
  }

  function passwortAbfrage() {
    return new Promise((resolve) => {
      elements.unlockPanel.hidden = false;
      elements.passwordInput.value = '';
      elements.passwordInput.focus();
      const absenden = (event) => {
        event.preventDefault();
        elements.unlockForm.removeEventListener('submit', absenden);
        elements.unlockCancel.removeEventListener('click', abbrechen);
        resolve(elements.passwordInput.value);
      };
      const abbrechen = () => {
        elements.unlockForm.removeEventListener('submit', absenden);
        elements.unlockCancel.removeEventListener('click', abbrechen);
        elements.unlockError.hidden = true;
        resolve('');
      };
      elements.unlockForm.addEventListener('submit', absenden);
      elements.unlockCancel.addEventListener('click', abbrechen);
    });
  }

  function warte(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function sperreAusloesen() {
    elements.unlockPanel.hidden = true;
    elements.lockoutPanel.hidden = false;
    state.fehlversuche = 0;
    state.sperreBis = Date.now() + 15000;
    elements.lockoutBack.disabled = true;

    if (state.sperrTimer) clearInterval(state.sperrTimer);
    const aktualisieren = () => {
      const rest = Math.max(0, Math.ceil((state.sperreBis - Date.now()) / 1000));
      elements.lockoutText.textContent = rest > 0
        ? `Bitte warte noch ${rest} Sekunde${rest === 1 ? '' : 'n'}, dann kannst du es erneut versuchen.`
        : 'Die Eingabe ist wieder möglich.';
      elements.lockoutBack.disabled = rest > 0;
      if (rest === 0 && state.sperrTimer) {
        clearInterval(state.sperrTimer);
        state.sperrTimer = null;
      }
    };
    aktualisieren();
    state.sperrTimer = setInterval(aktualisieren, 250);
  }

  async function gespeichertesPasswort() {
    if (state.credentialVersucht) return '';
    state.credentialVersucht = true;
    if (!navigator.credentials || !window.PasswordCredential) return '';
    try {
      // Manche Browser hängen hier; dann lieber die normale Abfrage zeigen.
      const credential = await Promise.race([
        navigator.credentials.get({ password: true, mediation: 'silent' }),
        new Promise((resolve) => setTimeout(() => resolve(null), 1500))
      ]);
      return credential && credential.password ? credential.password : '';
    } catch (_) {
      return '';
    }
  }

  async function passwortMerken(passwort) {
    if (!elements.rememberPassword.checked) return;
    if (!navigator.credentials || !window.PasswordCredential) {
      toast('Passwort merken wird von diesem Browser nicht unterstützt.');
      return;
    }
    try {
      // Auch Speichern darf die Oberfläche nicht blockieren.
      await Promise.race([
        navigator.credentials.store(new PasswordCredential({
          id: 'familien-dashboard',
          name: 'Familien-Dashboard',
          password: passwort
        })),
        new Promise((resolve) => setTimeout(resolve, 1500))
      ]);
    } catch (_) {
      toast('Passwort konnte nicht gespeichert werden.');
    }
  }

  async function verschluesselteDateien() {
    aktivitaet('Verschlüsselte Daten werden geladen …');
    const antwort = await fetch(VERSCHLUESSELT_URL, { cache: 'no-cache' });
    if (!antwort.ok) return null;
    const paket = await antwort.json();
    if (!paket || !paket.daten || !paket.salt || !paket.iv) return null;

    while (true) {
      const passwort = state.passwort || await gespeichertesPasswort() || await passwortAbfrage();
      if (passwort) aktivitaet('Passwort vorhanden – entschlüssele Daten …');
      if (!passwort) {
        elements.unlockPanel.hidden = true;
        return undefined;
      }
      try {
        const nutzlast = await entschluesseln(paket, passwort);
        state.passwort = passwort;
        state.fehlversuche = 0;
        await passwortMerken(passwort);
        elements.unlockPanel.hidden = true;
        elements.unlockError.hidden = true;
        return nutzlast;
      } catch (error) {
        state.passwort = '';
        state.fehlversuche += 1;
        elements.unlockError.hidden = false;
        if (state.fehlversuche >= 3) {
          sperreAusloesen();
          return undefined;
        }
        const teile = elements.unlockForm.querySelectorAll('input, button');
        teile.forEach((teil) => { teil.disabled = true; });
        await warte(Math.min(1000 * 2 ** (state.fehlversuche - 1), 8000));
        teile.forEach((teil) => { teil.disabled = false; });
      }
    }
  }

  function personenAusDateien(dateien) {
    const namen = new Set();
    Object.values(dateien).forEach((inhalt) => {
      const eintraege = Array.isArray(inhalt)
        ? inhalt
        : (inhalt && typeof inhalt === 'object' ? inhalt.entries : []) || [];
      eintraege.forEach((eintrag) => {
        if (!eintrag || typeof eintrag !== 'object') return;
        [eintrag.person, ...(Array.isArray(eintrag.personen) ? eintrag.personen : [])]
          .filter((name) => typeof name === 'string' && name && name !== 'Alle')
          .forEach((name) => namen.add(name));
      });
    });
    return Array.from(namen).map((name, index) => ({
      name, farbe: FARBEN[index % FARBEN.length], rollen: []
    }));
  }

  async function dateienLaden(neuLaden = false) {
    if (state.dateien && !neuLaden) return state.dateien;
    const nutzlast = await verschluesselteDateien();
    if (nutzlast === undefined) return undefined;
    // Wenn der verschlüsselte Block gerade nicht erreichbar ist, bleiben bereits
    // geladene Termine erhalten – sie werden nicht durch leere Dateien ersetzt.
    if (!nutzlast && state.dateien) return state.dateien;

    if (nutzlast && Array.isArray(nutzlast.personen)) {
      state.personen = nutzlast.personen
        .filter((person) => person && typeof person.name === 'string' && person.name)
        .map((person, index) => ({
          name: person.name,
          farbe: person.farbe || FARBEN[index % FARBEN.length],
          rollen: Array.isArray(person.rollen) ? person.rollen : []
        }));
    }

    if (nutzlast && nutzlast.quellen && typeof nutzlast.quellen === 'object') {
      state.quellen = nutzlast.quellen;
    }

    state.zuhause = {};
    if (nutzlast && nutzlast.zuhause && typeof nutzlast.zuhause === 'object') {
      const adresse = String(nutzlast.zuhause.adresse || '').trim();
      if (adresse) state.zuhause = { adresse };
    }

    state.wege = {};
    if (nutzlast && nutzlast.wege && typeof nutzlast.wege === 'object') {
      Object.entries(nutzlast.wege).forEach(([ziel, minuten]) => {
        const dauer = Number(minuten);
        if (Number.isFinite(dauer)) {
          state.wege[ziel] = Math.max(1, Math.min(120, Math.round(dauer)));
        }
      });
    }

    if (nutzlast && nutzlast.dateien && typeof nutzlast.dateien === 'object') {
      state.dateien = nutzlast.dateien;
      return state.dateien;
    }
    if (state.dateien) return state.dateien;

    const [dashboardResponse, kalenderResponse, schulResponse, kalender1Response,
      arbeitResponse, stundenplanResponse, mnsproResponse, vertretungenResponse] = await Promise.all([
      fetch(DATA_URL, { cache: 'no-cache' }),
      fetch(KALENDER_URL, { cache: 'no-cache' }),
      fetch(SCHULKALENDER_URL, { cache: 'no-cache' }),
      fetch(KALENDER1_URL, { cache: 'no-cache' }),
      fetch(ARBEIT_URL, { cache: 'no-cache' }),
      fetch(TIMETABLE_URL, { cache: 'no-cache' }),
      fetch(MNSPRO_URL, { cache: 'no-cache' }),
      fetch(VERTRETUNGEN_URL, { cache: 'no-cache' })
    ]);
    const dateien = {
      'dashboard.json': dashboardResponse.ok ? await dashboardResponse.json() : [],
      'timetables.json': stundenplanResponse.ok ? await stundenplanResponse.json() : { entries: [] },
      'kalender.json': kalenderResponse.ok ? await kalenderResponse.json() : { entries: [] },
      'schulkalender.json': schulResponse.ok ? await schulResponse.json() : { entries: [] },
      'kalender1.json': kalender1Response.ok ? await kalender1Response.json() : { entries: [] },
      'arbeit.json': arbeitResponse.ok ? await arbeitResponse.json() : { entries: [] },
      'mnspro.json': mnsproResponse.ok ? await mnsproResponse.json() : { entries: [] },
      'vertretungen.json': vertretungenResponse.ok ? await vertretungenResponse.json() : { entries: [] }
    };
    if (!state.personen.length) state.personen = personenAusDateien(dateien);
    state.dateien = dateien;
    return dateien;
  }

  async function loadData(neuLaden = false) {
    try {
      aktivitaet(neuLaden ? 'Aktualisiere Daten …' : 'Lade Daten …');
      state.warnings = [];
      state.quellenFehler = { mns: [], kalender: [] };
      state.quellenZeiten = { mns: '', kalender: [] };
      const dateien = await dateienLaden(neuLaden);
      if (!dateien) {
        if (!state.items.length) {
          elements.statusLine.textContent = 'Gesperrt – bitte Passwort eingeben.';
          elements.content.innerHTML = emptyState(
            'Passwort nötig',
            'Tippe auf „↻ Aktualisieren“ oder lade die Seite neu und gib dann das Dashboard-Passwort ein.'
          );
        }
        return;
      }
      const readable = (name) => dateien[name] !== null && dateien[name] !== undefined;
      const roh = (name) => dateien[name];

      const termine = normalizeItems(Array.isArray(roh('dashboard.json')) ? roh('dashboard.json') : []);
      const stundenplan = expandStundenplaene(roh('timetables.json') || { entries: [] });

      let kalenderTermine = [];
      if (readable('kalender.json')) {
        aktivitaet('Kalender: kalender.json wird gelesen …');
        const inhalt = roh('kalender.json');
        kalenderTermine = normalizeItems(Array.isArray(inhalt.entries) ? inhalt.entries : []);
        state.quellenZeiten.kalender.push(importZeit(inhalt.meta));
        (Array.isArray(inhalt.meta?.warnungen) ? inhalt.meta.warnungen : []).forEach((warnung) =>
          hinweis('kalender', `${kalenderName('kalender.json')}: ${String(warnung)}`));
      } else {
        hinweis('kalender', `${kalenderName('kalender.json')}: Datei nicht verfügbar – importierte Termine fehlen.`);
      }

      if (readable('schulkalender.json')) {
        aktivitaet('Kalender: schulkalender.json wird gelesen …');
        const inhalt = roh('schulkalender.json');
        kalenderTermine = kalenderTermine.concat(
          normalizeItems(Array.isArray(inhalt.entries) ? inhalt.entries : [])
        );
        state.quellenZeiten.kalender.push(importZeit(inhalt.meta));
        (Array.isArray(inhalt.meta?.warnungen) ? inhalt.meta.warnungen : []).forEach((warnung) =>
          hinweis('kalender', `${kalenderName('schulkalender.json')}: ${String(warnung)}`));
      }

      for (const datei of ['kalender1.json', 'arbeit.json']) {
        if (!readable(datei)) {
          hinweis('kalender', `${kalenderName(datei)}: Datei nicht verfügbar – Termine fehlen.`);
          continue;
        }
        aktivitaet(`Kalender: ${datei} wird gelesen …`);
        const inhalt = roh(datei);
        kalenderTermine = kalenderTermine.concat(
          normalizeItems(Array.isArray(inhalt.entries) ? inhalt.entries : [])
        );
        state.quellenZeiten.kalender.push(importZeit(inhalt.meta));
        (Array.isArray(inhalt.meta?.warnungen) ? inhalt.meta.warnungen : []).forEach((warnung) =>
          hinweis('kalender', `${kalenderName(datei)}: ${String(warnung)}`));
      }

      let mnsproTermine = [];
      if (readable('mnspro.json')) {
        aktivitaet('MNSpro: mnspro.json wird gelesen …');
        const inhalt = roh('mnspro.json');
        mnsproTermine = normalizeItems(Array.isArray(inhalt.entries) ? inhalt.entries : []);
        state.quellenZeiten.mns = importZeit(inhalt.meta);
        // Änderungen pro Tag zählen: Vertretungen und geänderte Einträge.
        const proTag = {};
        mnsproTermine.forEach((eintrag) => {
          const zaehler = proTag[eintrag.date] || (proTag[eintrag.date] = { gesamt: 0, geaendert: 0 });
          zaehler.gesamt += 1;
          if (eintrag.isSubstitution || eintrag.source === 'substitution' || eintrag.changes.length) {
            zaehler.geaendert += 1;
          }
        });
        state.mnsProTag = proTag;
        (Array.isArray(inhalt.meta?.warnungen) ? inhalt.meta.warnungen : []).forEach((warnung) =>
          hinweis('mns', `${personFuerDatei('mnspro.json') || 'MNSpro'}: ${String(warnung)}`));
      } else {
        state.mnsProTag = {};
        hinweis('mns', `${personFuerDatei('mnspro.json') || 'MNSpro'}: Stundenplan nicht verfügbar – aktuelle Unterrichtstage fehlen.`);
      }

      let vertretungen = [];
      if (readable('vertretungen.json')) {
        aktivitaet('Vertretungsplan: vertretungen.json wird gelesen …');
        const inhalt = roh('vertretungen.json');
        vertretungen = normalizeItems(Array.isArray(inhalt.entries) ? inhalt.entries : []);
        (Array.isArray(inhalt.meta?.warnungen) ? inhalt.meta.warnungen : [])
          .forEach((warnung) => warnungHinzufuegen(warnung));
        state.vertretungsDatum = /^\d{4}-\d{2}-\d{2}$/.test(inhalt.meta?.datum || '') ? inhalt.meta.datum : '';
        state.pdfInfos = inhalt.meta?.pdfs && typeof inhalt.meta.pdfs === 'object' ? inhalt.meta.pdfs : {};
        state.pdfVersuche = inhalt.meta?.versuche && typeof inhalt.meta.versuche === 'object' ? inhalt.meta.versuche : {};
        state.pdfKlasse = String(inhalt.meta?.klasse || '').trim();
        state.vertretungsSeite = String(inhalt.meta?.seite || '').trim();
      } else {
        warnungHinzufuegen('Vertretungsdatei nicht verfügbar – es werden keine Vertretungen angezeigt.');
        state.vertretungsDatum = '';
        state.pdfInfos = {};
        state.pdfVersuche = {};
        state.pdfKlasse = '';
        state.vertretungsSeite = '';
      }

      const pdfZeiten = Object.values(state.pdfInfos)
        .map((info) => Date.parse(info?.heruntergeladen || ''))
        .filter((zeit) => Number.isFinite(zeit));
      const importZeiten = [...state.quellenZeiten.kalender, state.quellenZeiten.mns]
        .concat(pdfZeiten)
        .map((zeit) => (typeof zeit === 'number' ? zeit : Date.parse(zeit)))
        .filter((zeit) => Number.isFinite(zeit));
      state.letzteAktualisierung = importZeiten.length
        ? new Date(Math.max(...importZeiten)).toISOString()
        : '';
      state.aktualisierungVeraltet = !!state.letzteAktualisierung
        && Date.now() - Date.parse(state.letzteAktualisierung) > 90 * 60 * 1000;

      state.active = state.personen.filter((person) => state.active.includes(person.name)).map((person) => person.name);
      if (!state.active.length) state.active = state.personen.map((person) => person.name);
      state.soloed = state.soloed.filter((name) => state.personen.some((person) => person.name === name));
      renderFilter();
      filterStickyBeobachten();
      filterStickyOffsetAktualisieren();

      // Nachmittags-Hobby/AG-Einträge aus dem Stundenplan nur zeigen, wenn es
      // im Google-Kalender eine passende Gegenstück-Buchung gibt. So fällt eine
      // gelöschte/verschobene Einzel-Ausnahme nicht als alter Serientermin auf.
      const stundenplanGefiltert = hobbyOhneKalenderGegenpart(
        vertretungenEinbauen(stundenplan, vertretungen), kalenderTermine
      );

      const alleTermine = standardAdresseErfgaenzen(eintraegeZusammenfuehren(
        termine.concat(kalenderTermine, mnsproTermine, stundenplanGefiltert)
      ));
      // Wege erst nach dem Zusammenführen bestimmen: So zählt pro Person wirklich
      // die Tageskette aus Aufenthalten, auch wenn mehrere Quellen denselben Termin liefern.
      state.items = sortByTime(alleTermine.concat(wegTermine(alleTermine)));
      const datumZusatz = state.vertretungsDatum
        ? ` · Vertretungen vom ${formatShortDate(parseDate(state.vertretungsDatum))}`
        : '';
      elements.syncLine.textContent = `${state.items.length} Termine geladen${datumZusatz} · offline verfügbar`;
      render();
      aktivitaet(`Fertig: ${state.items.length} Einträge angezeigt.`);
      transitFahrtenAktualisieren();
    } catch (error) {
      console.error('Dashboard-Daten konnten nicht geladen werden:', error);
      showError();
    }
  }

  function showError() {
    elements.quellenSection.hidden = true;
    elements.quellenSection.innerHTML = '';
    elements.warningSection.hidden = true;
    elements.warningSection.innerHTML = '';
    elements.noticeSection.hidden = true;
    elements.content.innerHTML = `
      <div class="empty-state error-state">
        <div class="empty-icon" aria-hidden="true">⚠️</div>
        <h2 class="empty-title">Daten konnten nicht geladen werden</h2>
        <p class="empty-text">Bitte öffne diese Seite über einen lokalen Server oder GitHub Pages und prüfe
          <code>data/dashboard.json</code>, <code>data/timetables.json</code> und <code>data/vertretungen.json</code>. Beispiel:
          <code>python3 -m http.server 8000</code> und dann <code>http://127.0.0.1:8000</code> aufrufen.</p>
      </div>`;
    elements.statusLine.textContent = 'Keine Verbindung zu den Termindaten.';
  }

  /* ---------- Filter ---------- */

  function renderFilter() {
    const buttons = state.personen.map((eintrag) => {
      const person = eintrag.name;
      const active = state.active.includes(person);
      const solo = state.soloed.includes(person);
      return `<div class="person-control${solo ? ' is-soloed' : ''}" style="--accent:${eintrag.farbe}">
        <button class="person-btn${active ? ' is-active' : ''}" type="button" data-action="toggle" data-person="${person}"
          aria-pressed="${active}" aria-label="${person} ein- oder ausblenden"><span class="dot" aria-hidden="true"></span>${person}</button>
        <button class="solo-btn${solo ? ' is-solo' : ''}" type="button" data-action="solo" data-person="${person}"
          aria-pressed="${solo}" aria-label="Solo für ${person}" title="Solo für ${person}">S</button>
      </div>`;
    });

    const resetActive = state.active.length === state.personen.length && state.soloed.length === 0;
    buttons.push(`<button class="person-btn all-btn${resetActive ? ' is-active' : ''}" type="button" data-action="all"
      style="--accent:${ALLE_FARBE}" aria-pressed="${resetActive}" aria-label="Alle Personen anzeigen"><span class="reset-icon" aria-hidden="true">↺</span>Alle</button>`);

    elements.filterBar.innerHTML = buttons.join('');
    elements.filterHint.textContent = state.soloed.length
      ? `Solo: ${state.soloed.join(' + ')}`
      : resetActive
        ? 'Alle Familienmitglieder'
        : `Auswahl: ${state.active.join(' + ')}`;

    elements.filterPanel.classList.toggle('is-collapsed', state.filterCollapsed);
    elements.filterToggle.textContent = state.filterCollapsed ? '⌄' : '⌃';
    elements.filterToggle.setAttribute('aria-expanded', String(!state.filterCollapsed));
    elements.filterToggle.setAttribute('aria-label', state.filterCollapsed ? 'Filter wiederherstellen' : 'Filter minimieren');
    elements.filterToggle.title = state.filterCollapsed ? 'Filter wiederherstellen' : 'Filter minimieren';
    filterStickyOffsetAktualisieren();
  }

  function ganztagMessen() {
    state.ganztagDaten = [];
    if (!state.nachPersonen) return;
    const sentinels = Array.from(elements.content.querySelectorAll('.ganztag-sentinel'));

    // Erst alles in den expandierten Grundzustand bringen. Nur wenn alle
    // Zeilen gleichzeitig "groß" sind, sind die gemessenen Dokumentpositionen
    // untereinander vergleichbar.
    sentinels.forEach((sentinel) => {
      const sticky = sentinel.nextElementSibling;
      if (!sticky || !sticky.classList.contains('zeitachse-kopf-sticky')) return;
      const row = sticky.querySelector('.zeitachse-ganztag-zeile');
      if (!row) return;
      row.style.removeProperty('--p-zeile');
      delete row.dataset.pZeile;
      const spacer0 = sticky.nextElementSibling?.classList?.contains('ganztag-spacer') ? sticky.nextElementSibling : null;
      if (spacer0) spacer0.style.height = '0px';
      row.querySelectorAll('.ganztag-item').forEach((el) => {
        el.classList.remove('ist-einzeilig', 'messe-min');
        el.style.removeProperty('--p');
        el.style.removeProperty('--h-exp');
        el.style.removeProperty('--h-min');
        delete el.dataset.p;
      });
    });

    sentinels.forEach((sentinel) => {
      const sticky = sentinel.nextElementSibling;
      if (!sticky || !sticky.classList.contains('zeitachse-kopf-sticky')) return;
      const row = sticky.querySelector('.zeitachse-ganztag-zeile');
      if (!row) return;
      const items = Array.from(row.querySelectorAll('.ganztag-item'));
      if (!items.length) return;
      const pinTop = Math.ceil(parseFloat(getComputedStyle(sticky).top) || 0);
      // Ein gemeinsamer Scrollweg für alle Ganztag-Karten dieser Zeile:
      // jede Karte schrumpft gleichmäßig bis auf eine Zeile. Dadurch gibt es
      // keinen Reihenfolge-Effekt (erste Karte fertig, zweite wackelt) und
      // keine Abhängigkeit zwischen Personenspalten.
      const eintraege = items.map((el) => {
        el.classList.remove('ist-einzeilig');
        el.style.removeProperty('--p');
        el.style.removeProperty('--h-exp');
        el.style.removeProperty('--h-min');
        const alteTransition = el.style.transition;
        el.style.transition = 'none';
        el.style.setProperty('--p', '1');
        el.classList.add('messe-min');
        const hMin = Math.max(10, el.offsetHeight);
        el.classList.remove('messe-min');
        el.style.removeProperty('--p');
        // Ausgangshöhe deckeln (2 Zeilen reichen). Vollansicht per Antippen.
        const hExp = Math.min(44, Math.max(hMin + 1, el.offsetHeight));
        el.style.setProperty('--h-min', `${hMin}px`);
        el.style.setProperty('--h-exp', `${hExp}px`);
        el.style.setProperty('--p', '0');
        // Transition erst nach dem finalen Zustand wieder aktivieren.
        el.style.transition = alteTransition;
        return { el, spanne: Math.max(1, hExp - hMin) };
      });
      // Feste Scrollstrecke: immer erreichbar, unabhängig von der Texthöhe.
      // Die visuelle Höhe interpoliert trotzdem von hExp bis hMin.
      const spanne = 56;
      // Dokumentposition im expandierten Zustand einfrieren.
      const sentinelDocTop = window.scrollY + sentinel.getBoundingClientRect().top;
      const spacer = sticky.nextElementSibling?.classList?.contains('ganztag-spacer') ? sticky.nextElementSibling : null;
      // Expandierte Gesamthöhe der Zeile merken, damit der Platzhalter die
      // Seitenhöhe stabil hält (kein Scroll-Klemm-Effekt beim Schrumpfen).
      const rowHExp = row.getBoundingClientRect().height;

      state.ganztagDaten.push({ sentinel, row, spacer, pinTop, sentinelDocTop, eintraege, spanne, rowHExp });
    });
    ganztagScrollAktualisieren();
  }

  function ganztagScrollAktualisieren() {
    if (!state.ganztagDaten.length) return;
    // Reine Arithmetik auf dem festen Referenzwert: kein getBoundingClientRect
    // pro Frame, damit der Scrollstand nicht von Layout-Änderungen abhängt.
    state.ganztagDaten.forEach((eintrag) => {
      const { row, spacer, pinTop, sentinelDocTop, eintraege, spanne, rowHExp } = eintrag;
      if (!spanne || !eintraege.length) return;
      const weg = Math.max(0, window.scrollY - (sentinelDocTop - pinTop));
      // Sobald die Ganztag-Zeile am Sticky-Punkt angekommen ist: einklappen.
      // Kein Scrollstrecken-Rechnen mehr – das war störanfällig.
      const p = weg > 2 ? 1 : 0;
      const wert = p.toFixed(3);
      eintraege.forEach(({ el }) => {
        if (el.dataset.p !== wert) {
          el.dataset.p = wert;
          el.style.setProperty('--p', wert);
        }
        const einzeilig = p > 0.82;
        if (el.classList.contains('ist-einzeilig') !== einzeilig) el.classList.toggle('ist-einzeilig', einzeilig);
      });
      // Auch die Zeile selbst verliert Polster und Abstände – am Ende bleibt
      // genau eine Textzeile je Termin übrig (max. Anzahl pro Person).
      if (row.dataset.pZeile !== wert) {
        row.dataset.pZeile = wert;
        row.style.setProperty('--p-zeile', wert);
      }

      // Platzhalter gleicht die geschrumpfte Höhe aus, damit die Seitenhöhe
      // stabil bleibt und scrollY nicht vom Browser geklemmt wird.
      if (spacer) {
        const rowHNow = row.getBoundingClientRect().height;
        const verloren = Math.max(0, (rowHExp || rowHNow) - rowHNow);
        const h = `${Math.round(verloren)}px`;
        if (spacer.style.height !== h) spacer.style.height = h;
      }
    });
  }

  function filterStickyOffsetAktualisieren() {
    const panel = elements.filterPanel;
    if (!panel) return;
    // Der Filter klebt oben (top:0). Seine Höhe bestimmt, wo die
    // Spalten-/Personenköpfe darunter kleben dürfen.
    const hoehe = Math.ceil(panel.getBoundingClientRect().height || panel.offsetHeight || 0);
    if (hoehe < 20) return;
    // 1px Überlappung: sonst bleibt ein durchscheinender Spalt zwischen Filter und Tageskopf.
    // Nur schreiben, wenn sich der Wert ändert – verhindert Neuberechnung beim Scrollen.
    const top = Math.max(0, hoehe - 1);
    const prevTop = document.documentElement.style.getPropertyValue('--filter-sticky-top');
    if (prevTop !== `${top}px`) document.documentElement.style.setProperty('--filter-sticky-top', `${top}px`);
    // In "Nach Personen" klebt zusätzlich der Tageskopf; Spaltenköpfe müssen darunter bleiben.
    let dayH = 0;
    if (state.nachPersonen && elements.content) {
      elements.content.querySelectorAll('.person-day-head').forEach((el) => {
        const rect = el.getBoundingClientRect();
        const stil = getComputedStyle(el);
        // Abrunden, damit die Personenüberschriften die Tagesüberschrift
        // minimal überlappen statt einen Subpixel-Streifen freizulassen.
        const h = Math.floor((rect.height || el.offsetHeight || 0) + parseFloat(stil.marginBottom || '0') || 0);
        if (h > dayH) dayH = h;
      });
      if (dayH > 0) state.personDayHeadH = dayH;
      else if (state.personDayHeadH) dayH = state.personDayHeadH;
      else dayH = 48; // Fallback, damit Personen-Spaltenkopf nie hinter dem Tageskopf landet
    } else {
      state.personDayHeadH = 0;
      dayH = 0;
    }
    const prevDayH = document.documentElement.style.getPropertyValue('--person-day-head-h');
    const nextDayH = `${dayH}px`;
    if (prevDayH !== nextDayH) document.documentElement.style.setProperty('--person-day-head-h', nextDayH);
    // Kein zusätzliches Setzen von position/top per JavaScript: Die Köpfe kleben
    // ausschließlich über die CSS-Variablen. Inline-Werte würden bei jedem Scroll
    // neu geschrieben und die fixierten Köpfe sichtbar zittern lassen.
    if (prevTop !== `${top}px` || prevDayH !== nextDayH) ganztagMessen();
  }

  function filterStickyBeobachten() {
    const panel = elements.filterPanel;
    if (!panel || state.filterObserver) return;
    if (typeof ResizeObserver === 'undefined') return;
    state.filterObserver = new ResizeObserver(() => filterStickyOffsetAktualisieren());
    state.filterObserver.observe(panel);
  }

  function zeitachsenScrollSyncInit() {
    elements.content.querySelectorAll('.zeitachse-block').forEach((block) => {
      const wraps = Array.from(block.querySelectorAll('.zeitachse-wrap'));
      if (wraps.length < 2) return;
      wraps.forEach((wrap) => {
        if (wrap.dataset.syncBound === '1') return;
        wrap.dataset.syncBound = '1';
        wrap.addEventListener('scroll', () => {
          if (wrap.dataset.syncing === '1') return;
          if (state.personSprungProgrammatischBis && Date.now() < state.personSprungProgrammatischBis) return;
          const left = wrap.scrollLeft;
          wraps.forEach((other) => {
            if (other === wrap) return;
            if (Math.abs(other.scrollLeft - left) < 1) return;
            other.dataset.syncing = '1';
            other.scrollLeft = left;
            other.dataset.syncing = '0';
          });
          clearTimeout(state.personSprungTimer);
          state.personSprungTimer = setTimeout(personSprungAktualisieren, 120);
        }, { passive: true });
      });
    });
  }

  function toggleFilterCollapse() {
    state.filterCollapsed = !state.filterCollapsed;
    try { localStorage.setItem(FILTER_COLLAPSED_KEY, state.filterCollapsed ? '1' : '0'); } catch (_) { /* Speicher nicht verfügbar */ }
    renderFilter();
    filterStickyOffsetAktualisieren();
  }

  function handleFilterAction(event) {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const { action, person } = button.dataset;

    if (action === 'all') {
      state.soloed = [];
      state.active = personNamen();
      toast('Ansicht: alle Familienmitglieder');
    } else if (action === 'solo') {
      toggleSolo(person);
    } else if (action === 'toggle') {
      if (!togglePerson(person)) return;
    } else {
      return;
    }

    savePersonList(FILTER_KEY, state.active);
    savePersonList(SOLO_KEY, state.soloed);
    renderFilter();
    render();
  }

  function togglePerson(person) {
    if (state.active.includes(person)) {
      if (state.active.length === 1) {
        toast('Mindestens eine Person bleibt aktiv');
        return false;
      }
      state.active = state.active.filter((active) => active !== person);
      toast(`${person} ausgeblendet`);
    } else {
      state.active = personNamen().filter((active) => active === person || state.active.includes(active));
      toast(`${person} eingeblendet`);
    }
    return true;
  }

  function toggleSolo(person) {
    if (state.soloed.includes(person)) {
      state.soloed = state.soloed.filter((soloed) => soloed !== person);
      toast(state.soloed.length ? `Solo: ${state.soloed.join(' + ')}` : 'Solo beendet');
    } else {
      state.soloed = personNamen().filter((soloed) => soloed === person || state.soloed.includes(soloed));
      toast(`Solo: ${state.soloed.join(' + ')}`);
    }
  }

  function effectivePersons() {
    return state.soloed.length ? state.soloed : state.active;
  }

  function personenVon(item) {
    return Array.isArray(item.personen) && item.personen.length ? item.personen : [item.person];
  }

  function personNamen() {
    return state.personen.map((person) => person.name);
  }

  function personFarbe(person) {
    if (person === 'Alle') return ALLE_FARBE;
    const treffer = state.personen.find((eintrag) => eintrag.name === person);
    if (treffer) return treffer.farbe;
    const index = Math.max(0, personNamen().indexOf(person));
    return FARBEN[index % FARBEN.length];
  }

  function visibleItems() {
    const persons = effectivePersons();
    const showAll = persons.length === state.personen.length;
    return sortByTime(state.items.filter((item) =>
      showAll || personenVon(item).some((person) => person === 'Alle' || persons.includes(person))
    ));
  }

  /* ---------- Darstellungsbausteine ---------- */

  function personChip(person) {
    const name = escapeHtml(person);
    return `<span class="person-chip" style="--person-color:${personFarbe(person)}" title="${name}" aria-label="${name}" data-label="${name}" tabindex="0"><span class="marker-label">${name}</span></span>`;
  }

  function personChips(item) {
    return personenVon(item).map(personChip).join('');
  }

  function personenGradient(item) {
    const personen = personenVon(item);
    // „Alle“ betrifft jede einzelne Person – die Kante zeigt daher alle Farben.
    const farbenFuer = personen.length === 1 && personen[0] === 'Alle' ? personNamen() : personen;
    if (farbenFuer.length === 1) return personFarbe(farbenFuer[0]);
    return `linear-gradient(to bottom, ${farbenFuer.map((person, index) => {
      const farbe = personFarbe(person);
      const von = Math.round((index / farbenFuer.length) * 1000) / 10;
      const bis = Math.round(((index + 1) / farbenFuer.length) * 1000) / 10;
      return `${farbe} ${von}% ${bis}%`;
    }).join(', ')})`;
  }

  function sourceBadges(item) {
    const quellen = Array.isArray(item.sources) && item.sources.length ? item.sources : [item.source];
    return quellen.map((source) => {
      const meta = SOURCES[source] || SOURCES.calendar;
      const label = escapeHtml(meta.label);
      const icon = source === 'weg' ? (item.symbol || meta.icon) : meta.icon;
      return `<span class="source-badge" style="--source-color:${meta.color}" title="${label}" aria-label="${label}" data-label="${label}" tabindex="0"><span class="marker-icon" aria-hidden="true">${icon}</span><span class="marker-label">${label}</span></span>`;
    }).join('');
  }

  function istPdfNotiz(item) {
    const quellen = Array.isArray(item.sources) && item.sources.length ? item.sources : [item.source];
    return quellen.every((source) => source === 'pdf');
  }

  function aenderungZuFeld(item, feld) {
    return (item.changes || []).find((aenderung) => aenderung.feld === feld) || null;
  }

  function stundenPrefix(item) {
    if (!SCHULSTUNDEN_QUELLEN.includes(item.source)) return '';
    // Pausen und Mahlzeiten sind keine Unterrichtsstunden.
    if (/frühstück|mittagessen/iu.test(String(item.title || ''))) return '';
    // Hort ist kein Unterricht – auch nicht zur regulären Schulstundenzeit.
    const text = `${item.title || ''} ${item.details || ''} ${item.hinweis || ''}`;
    if (/\bHort\b/iu.test(text)) return '';
    const nummer = STUNDEN_STARTZEITEN[item.startTime];
    return nummer ? `${nummer}. ` : '';
  }

  function aenderungHtml(aenderung, label = '') {
    const alt = aenderung.alt ? `<del class="change-alt">${escapeHtml(aenderung.alt)}</del>` : '';
    const entfaellt = Boolean(aenderung.entfaellt);
    // Ohne alten Wert gibt es keinen Pfeil – sonst stünde „→ 205“ hinter einer Leerstelle.
    const pfeil = alt ? '<span class="change-arrow" aria-hidden="true">→</span>' : '';
    const neu = aenderung.neu
      ? `${pfeil}<span class="change-neu">${escapeHtml(aenderung.neu)}</span>`
      : entfaellt
        ? `${pfeil}<span class="change-weg">entfällt</span>`
        : '';
    const text = `${label ? `${escapeHtml(label)} ` : ''}${alt}${neu}`;
    return text.trim();
  }

  function lehrkraftHtml(teil) {
    const treffer = /^Lehrkraft:?\s+(.+?)\s+→\s+(.+)$/u.exec(teil);
    if (!treffer) return '';
    const alt = treffer[1].trim();
    const neu = treffer[2].trim();
    const entfaellt = /^entfällt$/iu.test(neu);
    return aenderungHtml(
      { alt, neu: entfaellt ? '' : neu, entfaellt },
      'Lehrkraft'
    );
  }

  function fachTitelHtml(item) {
    const prefix = stundenPrefix(item);
    // Berechnete Fahrten bekommen ihr Verkehrsmittel mit Abstand vor den Titel.
    const weg = item.source === 'weg' ? `${item.symbol || '🚲'} ` : '';
    const fach = aenderungZuFeld(item, 'Fach');
    if (!fach) return `${weg}${prefix}${escapeHtml(item.title)}`;
    return `${weg}${prefix}${aenderungHtml(fach)}`;
  }

  function statusBadges(item, opts = {}) {
    const cancelled = isCancelled(item);
    const change = item.isSubstitution || cancelled
      ? `<span class="change-badge${cancelled ? ' is-cancelled' : ''}">${cancelled ? 'ENTFÄLLT' : 'GEÄNDERT'}</span>`
      : '';
    const frei = item.isInactive
      ? '<span class="inactive-badge" title="Nicht beansprucht">frei</span>'
      : '';
    const optional = opts.optional
      ? `<span class="optional-badge" title="Optionaler Termin">${opts.optionalAn ? 'OPTIONAL · AN' : 'OPTIONAL'}</span>`
      : '';
    return `${change}${frei}${optional}`;
  }

  // „Mitnehmen“ ist wichtig und steht deshalb direkt unter der Überschrift – fett und vor allen anderen Texten.
  function detailsHtml(item, klasse = 'event-details') {
    // Bei Bus und Bahn gehören Linie, Zeit und Dauer in eine Zeile.
    if (item.source === 'weg' && item.fahrt?.modus !== 'rad') {
      return `<p class="${klasse}">${textMitAdressLinks(item.details || '')}</p>`;
    }
    const teile = String(item.details || '').split(' · ')
      .map((teil) => teil.trim())
      .filter(Boolean);
    const mitnehmen = teile.filter((teil) => /mitnehmen/i.test(teil));
    const lehrkraftAenderung = aenderungZuFeld(item, 'Lehrkraft');
    const andere = teile.filter((teil) =>
      !/mitnehmen/i.test(teil) && !(lehrkraftAenderung && /^Lehrkraft\b/iu.test(teil))
    );
    // Die erste Raum-/Ortzeile bleibt in der Zeitachse immer sichtbar.
    let raumMarkiert = Boolean(aenderungZuFeld(item, 'Raum'));
    const zeile = (teil, zusatz = '') => {
      const istRaum = !raumMarkiert && (
        /^(Raum|Ort|Aula|Halle|Saal|Turnhalle)\b/iu.test(teil) || IST_STRASSE.test(teil)
      );
      if (istRaum) raumMarkiert = true;
      const inhalt = lehrkraftHtml(teil) || textMitAdressLinks(teil);
      return `<p class="${klasse}${zusatz}${istRaum ? ' raum-details' : ''}">${inhalt}</p>`;
    };
    return [
      ...(lehrkraftAenderung ? [`<p class="${klasse}">${aenderungHtml(lehrkraftAenderung, 'Lehrkraft')}</p>`] : []),
      ...mitnehmen.map((teil) => zeile(teil, ' mitnehmen')),
      ...andere.map((teil) => zeile(teil))
    ].join('');
  }

  function raumZeile(item, klasse = 'event-details') {
    const raum = aenderungZuFeld(item, 'Raum');
    if (!raum) return '';
    return `<p class="${klasse} raum-details">Raum ${aenderungHtml(raum)}</p>`;
  }

  function verbindungHinweisHtml(item, klasse = 'event-details') {
    if (!item.hinweis) return '';
    const knopf = item.verbindungFehler && !item.verbindungLaeuft
      ? ` <button type="button" class="verbindung-retry" data-verbindung-retry="${escapeHtml(item.id)}" aria-label="Verbindung noch einmal versuchen">↻ Noch mal versuchen</button>`
      : '';
    const roh = String(item.hinweis);
    const badge = roh.includes('Adresse fehlt')
      ? '<span class="hinweis-badge ist-offen">Adresse fehlt</span> '
      : '';
    return `<p class="${klasse}">${badge}${textMitAdressLinks(item.hinweis)}${knopf}</p>`;
  }

  function wegRichtung(item) {
    const r = item && item.fahrt && item.fahrt.richtung;
    if (r === 'hin' || r === 'rueck') return r;
    const t = String(item && item.title || '');
    if (/^→/.test(t)) return 'hin';
    if (/^←/.test(t)) return 'rueck';
    return '';
  }

  function istHinfahrt(item) { return item && item.source === 'weg' && wegRichtung(item) === 'hin'; }
  function istRueckfahrt(item) { return item && item.source === 'weg' && wegRichtung(item) === 'rueck'; }

  function verbindungenInfos(items) {
    const infos = items.map(() => ({ rolle: '', gruppe: '', hin: false, rueck: false }));
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index];
      if (!istHinfahrt(item)) continue;
      let terminIndex = -1;
      for (let j = index + 1; j < items.length; j += 1) {
        const kandidat = items[j];
        if (istRueckfahrt(kandidat)) continue;
        if (kandidat.source === 'weg') break;
        if (istGanztag(kandidat)) continue;
        terminIndex = j;
        break;
      }
      if (terminIndex < 0) continue;
      const gruppe = String(item.id || `fahrt-${index}`);
      infos[index] = { rolle: 'hin', gruppe, hin: true, rueck: false };
      infos[terminIndex].gruppe = infos[terminIndex].gruppe || gruppe;
      infos[terminIndex].hin = true;
      // zugehörige Rückfahrt suchen
      for (let k = terminIndex + 1; k < items.length; k += 1) {
        const kandidat = items[k];
        if (istHinfahrt(kandidat)) break;
        if (kandidat.source === 'weg' && !istRueckfahrt(kandidat)) break;
        if (istGanztag(kandidat)) continue;
        if (istRueckfahrt(kandidat)) {
          infos[k] = { rolle: 'rueck', gruppe, hin: false, rueck: true };
          infos[terminIndex].rueck = true;
          infos[terminIndex].gruppe = gruppe;
        }
        break;
      }
    }
    // Rückfahrten ohne erkannte Hinfahrt trotzdem an Termin binden
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index];
      if (!istRueckfahrt(item) || infos[index].gruppe) continue;
      for (let i = index - 1; i >= 0; i -= 1) {
        const kandidat = items[i];
        if (istHinfahrt(kandidat)) continue;
        if (kandidat.source === 'weg') break;
        if (istGanztag(kandidat)) continue;
        const gruppe = String(kandidat.id || `fahrt-r-${index}`);
        infos[index] = { rolle: 'rueck', gruppe, hin: false, rueck: true };
        infos[i].gruppe = infos[i].gruppe || gruppe;
        infos[i].rueck = true;
        break;
      }
    }
    return infos;
  }

  function eventCard(item, verbindung = {}) {
    const meta = SOURCES[item.source] || SOURCES.calendar;
    const cancelled = isCancelled(item);
    const optional = istOptional(item);
    const optionalAn = optional && state.optionaleAn.has(optionalSchluessel(item));
    const badges = statusBadges(item, { optional, optionalAn });
    const hin = istHinfahrt(item);
    const rueck = istRueckfahrt(item);
    const mitte = verbindung.gruppe && item.source !== 'weg';
    const classes = [
      'event-card',
      item.isSubstitution ? 'is-substitution' : '',
      cancelled ? 'is-cancelled' : '',
      item.isInactive ? 'is-inactive' : '',
      item.source === 'weg' ? 'is-weg' : '',
      hin ? 'ist-weg-hin' : '',
      rueck ? 'ist-weg-rueck' : '',
      mitte ? 'ist-fahrt-mitte' : '',
      verbindung.gruppe ? 'hat-fahrt-gruppe' : '',
      verbindungKlasse(item),
      istBeendet(item) ? 'is-vergangen' : '',
      optional ? 'is-optional' : '',
      (optional && !optionalAn) ? 'is-optional-aus' : '',
      badges ? 'hat-status' : ''
    ].filter(Boolean).join(' ');
    const gruppeAttr = verbindung.gruppe ? ` data-fahrt-gruppe="${escapeHtml(verbindung.gruppe)}" data-fahrt-rolle="${escapeHtml(verbindung.rolle || '')}"` : (hin ? ` data-fahrt-anker="${escapeHtml(item.id)}" data-fahrt-rolle="hin"` : '');
    const optionalHinweis = optional
      ? `<p class="event-details optional-hinweis">${optionalAn ? 'Optional · wird für die Heimfahrt berücksichtigt' : 'Optional · heute nicht für die Heimfahrt geplant'} <button type="button" class="optional-toggle" data-optional-toggle="${escapeHtml(optionalSchluessel(item))}">${optionalAn ? 'doch nicht' : 'heute doch'}</button></p>`
      : '';

    return `<article class="${classes}"${endeDaten(item)}${gruppeAttr} style="--source-color:${meta.color}; --person-gradient:${personenGradient(item)}">
      ${badges ? `<div class="status-badges">${badges}</div>` : ''}
      <div class="event-meta">${sourceBadges(item)}${personChips(item)}</div>
      <h3 class="event-title${aenderungZuFeld(item, 'Fach') ? ' event-title-diff' : ''}">${fachTitelHtml(item)}</h3>
      ${detailsHtml(item)}
      ${raumZeile(item)}
      ${optionalHinweis}
      ${verbindungHinweisHtml(item, 'event-details')}
    </article>`;
  }

  function uhrzeitKurz(datum = new Date()) {
    return `${String(datum.getHours()).padStart(2, '0')}:${String(datum.getMinutes()).padStart(2, '0')}`;
  }

  /** Trennlinie für die aktuelle Uhrzeit in der normalen Tagesliste. */
  function jetztTrennerHtml(datum = new Date()) {
    return `<div class="jetzt-trenner" data-jetzt-trenner="1">
      <div class="jetzt-trenner-zeit">${uhrzeitKurz(datum)}</div>
      <div class="jetzt-trenner-linie"><span>Jetzt</span></div>
    </div>`;
  }

  /** Position der Jetzt-Linie: vor dem ersten Termin, der noch läuft oder kommt. */
  function jetztEinfuegeIndex(items, datum = new Date()) {
    const minuten = datum.getHours() * 60 + datum.getMinutes();
    let letzterZeitpunkt = null;
    for (let index = 0; index < items.length; index += 1) {
      if (istGanztag(items[index])) continue;
      letzterZeitpunkt = index;
      if (endMinute(items[index]) > minuten) return index;
    }
    return letzterZeitpunkt === null ? -1 : letzterZeitpunkt + 1;
  }

  function timeline(items, pdfHtml = '', mitJetzt = false) {
    if (!items.length) return pdfHtml ? `<div class="timeline">${pdfHtml}</div>` : '';
    // Die Tagesmeldung steht unmittelbar vor dem ersten Ganztags-Termin.
    const ersteGanztagPosition = items.findIndex(istGanztag);
    const einfgPosition = ersteGanztagPosition >= 0 ? ersteGanztagPosition : 0;
    const jetzt = new Date();
    const jetztIndex = mitJetzt ? jetztEinfuegeIndex(items, jetzt) : -1;
    const verbindungen = verbindungenInfos(items);
    const inhalt = items.map((item, index) => {
      const verbindung = verbindungen[index] || { rolle: '', gruppe: '' };
      return `
      ${index === einfgPosition ? pdfHtml : ''}
      ${index === jetztIndex ? jetztTrennerHtml(jetzt) : ''}
      <div class="timeline-item" data-termin-ende="${endMinute(item)}"${istGanztag(item) ? ' data-ganztag="1"' : ''}>
        <div class="time-col">${zeitSpanneHtml(item)}</div>
        ${eventCard(item, verbindung)}
      </div>`;
    }).join('');
    return `<div class="timeline">${inhalt}${jetztIndex === items.length ? jetztTrennerHtml(jetzt) : ''}</div>`;
  }

  function renderWarnings(zusatz = []) {
    const alle = state.warnings.slice();
    for (const warnung of zusatz) {
      if (warnung && !alle.includes(warnung)) alle.push(warnung);
    }
    if (!alle.length) {
      elements.warningSection.hidden = true;
      elements.warningSection.innerHTML = '';
      return;
    }

    elements.warningSection.hidden = false;
    elements.warningSection.innerHTML = `
      <div class="warning-panel">
        <div class="warning-head"><span aria-hidden="true">⚠️</span>Hinweise</div>
        <ul>${alle.map((warnung) => `<li>${escapeHtml(warnung)}</li>`).join('')}</ul>
      </div>`;
  }

  function renderLegendeHtml() {
    return `<details class="legende-panel">
      <summary>Legende / Durchblick</summary>
      <div class="legende-grid">
        <span class="legende-item"><span class="legende-swatch is-entfall"></span>Entfall/abgesagt</span>
        <span class="legende-item"><span class="legende-swatch is-vertretung"></span>Vertretung/Änderung</span>
        <span class="legende-item"><span class="legende-swatch is-ganztag"></span>Ganztag</span>
        <span class="legende-item"><span class="legende-swatch is-weg"></span>Anfahrt/Rückfahrt</span>
        <span class="legende-item"><span class="legende-badge">Adresse fehlt</span>kein Fahrweg berechenbar</span>
        <span class="legende-item"><span class="legende-badge">PDF 2</span>Änderungen aus Vertretungs-PDF</span>
      </div>
      <p class="legende-hinweis">Ampel: 🟢 aktuell, 🟡 alt, 🔴 Fehler/fehlend, ⚪ noch kein Stand. „↻“ aktualisiert lokal nur die gewählte Quelle; auf GitHub Pages wird dabei der komplette Abgleich gestartet.</p>
    </details>`;
  }

  function summaryPillsHtml(dayItems, key, datum) {
    const relevante = dayItems.filter((item) => item.source !== 'weg');
    const entfaelle = relevante.filter((item) => isCancelled(item)).length;
    const aenderungen = relevante.filter((item) => item.isSubstitution || (item.changes || []).length).length;
    const ohneAdresse = dayItems.filter((item) => item.source === 'weg' && item.fahrt?.hatAdresse === false).length;
    const info = state.pdfInfos?.[key];
    const pdfFehlt = !info && state.pdfVersuche?.[key] && !(datum && (datum.getDay() === 0 || datum.getDay() === 6));
    const teile = [];
    if (entfaelle) teile.push(`<span class="summary-pill ist-warn">⚠️ ${entfaelle} Entfall${entfaelle === 1 ? '' : 'e'}</span>`);
    if (aenderungen) teile.push(`<span class="summary-pill ist-info">🔄 ${aenderungen} Änderung${aenderungen === 1 ? '' : 'en'}</span>`);
    if (ohneAdresse) teile.push(`<span class="summary-pill ist-offen">📍 ${ohneAdresse}× Adresse fehlt</span>`);
    if (pdfFehlt) teile.push(`<span class="summary-pill ist-warn">📄 PDF fehlt</span>`);
    if (!teile.length) teile.push('<span class="summary-pill ist-ok">✅ Keine Auffälligkeiten</span>');
    return teile.join('');
  }

  function renderSummaryHtml(dayItems, key = '', datum = null) {
    return `<div class="summary-panel" aria-label="Kurzüberblick"><span class="summary-label">Kurzüberblick</span>${summaryPillsHtml(dayItems, key, datum)}</div>`;
  }

  const AMPEL_RANG = { 'ist-fehler': 4, 'ist-alt': 3, 'ist-offen': 2, 'ist-ok': 1 };

  function quellenZusammenfassung(quellen) {
    const kurz = (ampel) => {
      if (ampel.klasse === 'ist-fehler') return 'Fehler';
      if (ampel.klasse === 'ist-alt') return 'alt';
      if (ampel.klasse === 'ist-offen') return 'fehlt';
      return 'aktuell';
    };
    const probleme = quellen.filter((q) => q.ampel.klasse === 'ist-fehler'
      || q.ampel.klasse === 'ist-alt'
      || (q.ampel.klasse === 'ist-offen' && q.ampel.label !== 'Wochenende'));
    if (!probleme.length) {
      const offen = quellen.find((q) => q.ampel.klasse === 'ist-offen');
      return offen
        ? { ampel: offen.ampel, text: `Alle aktuell · ${offen.name}: ${offen.ampel.label}` }
        : { ampel: { klasse: 'ist-ok', label: 'aktuell', icon: '🟢' }, text: 'Alle Quellen aktuell' };
    }
    const schlimmste = probleme.reduce((worst, q) =>
      (AMPEL_RANG[q.ampel.klasse] || 0) > (AMPEL_RANG[worst.ampel.klasse] || 0) ? q : worst);
    return {
      ampel: schlimmste.ampel,
      text: probleme.map((q) => `${q.name} ${kurz(q.ampel)}`).join(' · ')
    };
  }

  function tagQuellenStatusHtml(key, datum, dayItems, optionen = {}) {
    const kompakt = !!optionen.kompakt;
    const mnsFehler = state.quellenFehler.mns;
    const kalenderFehler = state.quellenFehler.kalender;
    const mnsZeit = letzteUhrzeit([state.quellenZeiten.mns]);
    const kalenderZeit = letzteUhrzeit(state.quellenZeiten.kalender);
    const mnsPerson = personFuerDatei('mnspro.json');
    const mnsName = `MNSpro${mnsPerson ? ` (${mnsPerson})` : ''}`;
    const kalenderMeldungen = kalenderFehler.map((warnung) => {
      const trenn = warnung.indexOf(': ');
      const name = trenn >= 0 ? warnung.slice(0, trenn) : 'Kalender';
      const grund = trenn >= 0 ? warnung.slice(trenn + 2) : warnung;
      return `${name} unvollständig (${kurzerGrund(grund)})`;
    });
    const kalenderAmpel = quelleAmpel(kalenderZeit, kalenderFehler[0] || '', 90);
    const mnsAmpel = quelleAmpel(mnsZeit, mnsFehler[0] || '', 90);
    const info = state.pdfInfos?.[key];
    const pdfZeit = info?.heruntergeladen || '';
    const versuch = state.pdfVersuche?.[key] || '';
    const wochenende = datum.getDay() === 0 || datum.getDay() === 6;
    const pdfFehler = (!wochenende && !info && versuch) ? 'noch nicht vorhanden' : '';
    const pdfAmpel = wochenende && !info ? { klasse: 'ist-offen', label: 'Wochenende', icon: '⚪' } : quelleAmpel(pdfZeit || (info ? 'x' : ''), pdfFehler, 24 * 60);
    const seite = state.vertretungsSeite || '';
    const pdfLink = info?.url
      ? `<a class="status-link" href="${escapeHtml(info.url)}" target="_blank" rel="noopener">PDF ↗</a>`
      : (seite ? `<a class="status-link" href="${escapeHtml(seite)}" target="_blank" rel="noopener">Vertretungsplan ↗</a>` : '');
    const pdfAenderung = pdfAenderungsText(info);
    const pdfText = info
      ? `${escapeHtml(quelleAlterText(pdfZeit))}${pdfAenderung ? ` · ${escapeHtml(pdfAenderung)}` : ' · eingelesen'}${pdfLink ? ` · ${pdfLink}` : ''}`
      : (wochenende ? 'Wochenende · kein Plan erwartet' : (versuch ? `noch nicht vorhanden · geprüft ${escapeHtml(quelleAlterText(versuch))}${pdfLink ? ` · ${pdfLink}` : ''}` : `noch nicht geprüft${pdfLink ? ` · ${pdfLink}` : ''}`));

    const mnsTag = state.mnsProTag[key];
    const mnsAenderung = !mnsTag || !mnsTag.gesamt
      ? 'keine Einträge für diesen Tag'
      : (mnsTag.geaendert ? `${mnsTag.geaendert} Änderung${mnsTag.geaendert === 1 ? '' : 'en'}` : 'keine Änderungen');
    const mnsText = `${mnsZeit ? escapeHtml(quelleAlterText(mnsZeit)) : 'kein Stand'} · ${escapeHtml(mnsAenderung)}${mnsFehler.length ? ` · ${escapeHtml(mnsFehler[0].replace(/^[^:]+: /, ''))}` : ''} · ${mnsLinkHtml()}`;
    const kalenderText = `${kalenderZeit ? escapeHtml(quelleAlterText(kalenderZeit)) : 'kein Stand'}${kalenderMeldungen.length ? ` · ${escapeHtml(kalenderMeldungen.join(' · '))}` : ' · aktuell'}${letzterVersuchText('kalender') ? ` · ${letzterVersuchText('kalender')}` : ''}`;

    const quellen = [
      { name: 'Kalender', ampel: kalenderAmpel },
      { name: mnsName, ampel: mnsAmpel },
      { name: 'PDF', ampel: pdfAmpel }
    ];
    const zusammen = quellenZusammenfassung(quellen);
    const zeilen = [
      `<div class="quelle-zeile"><span class="quelle-ampel ${kalenderAmpel.klasse}" title="Kalender: ${kalenderAmpel.label}">${kalenderAmpel.icon}</span><span class="quelle-text"><strong>Kalender</strong> ${kalenderText}</span></div>`,
      `<div class="quelle-zeile"><span class="quelle-ampel ${mnsAmpel.klasse}" title="MNSpro: ${mnsAmpel.label}">${mnsAmpel.icon}</span><span class="quelle-text"><strong>${escapeHtml(mnsName)}</strong> ${mnsText}</span></div>`,
      `<div class="quelle-zeile"><span class="quelle-ampel ${pdfAmpel.klasse}" title="Vertretungs-PDF: ${pdfAmpel.label}">${pdfAmpel.icon}</span><span class="quelle-text"><strong>Vertretungs-PDF</strong> ${pdfText}</span></div>`
    ].join('');
    return `<div class="tag-status-panel${kompakt ? ' ist-kompakt' : ''}">
      <div class="tag-status-kopf">
        <span class="quellen-kopf-titel">Datenquellen &amp; Hinweise</span>
        <span class="quellen-kopf-hinweis">${escapeHtml(formatShortDate(datum))}</span>
        ${refreshMiniBtn(['kalender','mnspro','pdf'], 'Alles aktualisieren', 'Alles aktualisieren (auf GitHub Pages: kompletter Abgleich)')}
      </div>
      <details class="quellen-details" data-quellen-tag="${escapeHtml(key)}">
        <summary class="quellen-zusammenfassung" title="${escapeHtml(zusammen.text)} · Antippen für Einzelheiten">
          <span class="quelle-ampel ${zusammen.ampel.klasse}" title="${escapeHtml(zusammen.ampel.label)}">${zusammen.ampel.icon}</span>
          <span class="quellen-zusammenfassung-text">${escapeHtml(zusammen.text)}</span>
          <span class="quellen-chevron" aria-hidden="true">⌄</span>
        </summary>
        <div class="quellen-liste">${zeilen}</div>
      </details>
      <div class="summary-panel summary-panel-inline" aria-label="Kurzüberblick"><span class="summary-label">Kurzüberblick</span>${summaryPillsHtml(dayItems, key, datum)}</div>
      ${kompakt ? '' : renderLegendeHtml()}
    </div>`;
  }

  function renderQuellenStatus() {
    const aktualisiert = state.letzteAktualisierung
      ? `<p class="quellen-status ${state.aktualisierungVeraltet ? 'ist-fehlend' : 'ist-vorhanden'}" role="status">${state.aktualisierungVeraltet ? '⚠️' : '🕒'} ${zeitVorn(state.letzteAktualisierung)}${state.aktualisierungVeraltet ? 'Aktualisierung ausgeblieben' : 'Zuletzt aktualisiert'} · ${escapeHtml(quelleAlterText(state.letzteAktualisierung))}</p>`
      : '';
    elements.quellenSection.hidden = false;
    elements.quellenSection.innerHTML = `<div class="quellen-panel quellen-panel-global">${aktualisiert}${renderLegendeHtml()}</div>`;
  }

  function renderNotices(pdfItems) {
    if (!pdfItems.length) {
      elements.noticeSection.hidden = true;
      elements.noticeSection.innerHTML = '';
      return;
    }

    elements.noticeSection.hidden = false;
    elements.noticeSection.innerHTML = `
      <details class="notice-panel" open>
        <summary><span class="notice-icon" aria-hidden="true">📄</span>PDF-Mitteilungen
          <span class="notice-count">(${pdfItems.length})</span></summary>
        <div class="notice-body">${pdfItems.map((item) => `
          <div class="pdf-note">
            <div class="pdf-note-head">${personChips(item)}<time>${escapeHtml(item.startTime)}</time></div>
            <p class="pdf-note-title">${escapeHtml(item.title)}</p>
            ${item.details ? `<p class="pdf-note-text">${textMitAdressLinks(item.details)}</p>` : ''}
          </div>`).join('')}</div>
      </details>`;
  }

  function emptyState(title, text) {
    return `<div class="empty-state">
      <div class="empty-icon" aria-hidden="true">🗓️</div>
      <h2 class="empty-title">${escapeHtml(title)}</h2>
      <p class="empty-text">${escapeHtml(text)}</p>
    </div>`;
  }

  function filterDescription() {
    if (state.soloed.length) return `Solo: ${state.soloed.join(' + ')}`;
    return state.active.length === state.personen.length ? 'alle Personen' : state.active.join(' + ');
  }

  function tagesLabel() {
    const o = state.offset;
    if (o === 0) return 'heute';
    if (o === -1) return 'gestern';
    if (o === 1) return 'morgen';
    if (o < 0) return `vor ${Math.abs(o)} Tagen`;
    return `in ${o} Tagen`;
  }

  function renderDay() {
    const today = new Date();
    const day = addDays(today, state.offset);
    const dayItems = visibleItems().filter((item) => item.date === dateKey(day));
    const pdfItems = dayItems.filter(istPdfNotiz);
    const timelineItems = dayItems.filter((item) => !istPdfNotiz(item));
    const label = tagesLabel();

    renderNotices(pdfItems);
    const dayTermine = dayItems.filter((item) => item.source !== 'weg');
    elements.statusLine.textContent = `${filterDescription()}`;
    const tagesStatus = tagQuellenStatusHtml(dateKey(day), day, dayItems);
    const dayHead = `<div class="view-day-head${state.offset === 0 ? ' is-today' : ''}">
      <div><span class="week-day-name">${escapeHtml(label)}</span>
        <span class="week-day-date">${escapeHtml(formatLongDate(day))}</span></div>
      <span class="week-day-count">${dayTermine.length} ${dayTermine.length === 1 ? 'Termin' : 'Termine'}</span>
    </div>`;
    elements.content.innerHTML = dayHead + tagesStatus + (timelineItems.length
      ? timeline(timelineItems, '', state.offset === 0)
      : emptyState(`Keine Termine für ${label}`, 'Für die ausgewählten Personen sind keine Einträge vorhanden. Tippe auf „Alle“, um wieder den ganzen Familienplan zu sehen.'));
  }

  function minutenAusZeit(zeit) {
    const treffer = /^(\d{1,2}):(\d{2})$/.exec(String(zeit || ''));
    if (!treffer) return 0;
    const stunde = Number(treffer[1]);
    const minute = Number(treffer[2]);
    return stunde <= 23 && minute <= 59 ? stunde * 60 + minute : 0;
  }

  function endMinute(item) {
    const start = minutenAusZeit(item.startTime);
    const ende = minutenAusZeit(item.endTime);
    return ende > start ? ende : start + KARTEN_MINUTEN;
  }

  function istGanztag(item) {
    const start = minutenAusZeit(item.startTime);
    const ende = minutenAusZeit(item.endTime);
    return start === 0 && (!item.endTime || ende >= 1380);
  }

  /** Endzeitpunkt eines Termins – Ganztagstermine enden mit dem Tageswechsel. */
  function itemEndeMs(item) {
    const tag = parseDate(item.date);
    if (istGanztag(item)) {
      return new Date(tag.getFullYear(), tag.getMonth(), tag.getDate() + 1).getTime();
    }
    return new Date(tag.getFullYear(), tag.getMonth(), tag.getDate(), 0, endMinute(item)).getTime();
  }

  function istBeendet(item) {
    return Date.now() >= itemEndeMs(item);
  }

  function endeKlasse(item) {
    return istBeendet(item) ? ' is-vergangen' : '';
  }

  function endeDaten(item) {
    return ` data-ende-zeit="${itemEndeMs(item)}"`;
  }

  function jetztMinuten() {
    const jetzt = new Date();
    return jetzt.getHours() * 60 + jetzt.getMinutes();
  }

  /** Aktualisiert Ausgrauen und Jetzt-Linie ohne die Ansicht neu aufzubauen. */
  function jetztAktualisieren() {
    const jetzt = Date.now();
    elements.content.querySelectorAll('[data-ende-zeit]').forEach((element) => {
      const ende = Number(element.dataset.endeZeit);
      if (Number.isFinite(ende)) element.classList.toggle('is-vergangen', jetzt >= ende);
    });
    const minuten = jetztMinuten();
    elements.content.querySelectorAll('[data-jetzt-start]').forEach((element) => {
      const start = Number(element.dataset.jetztStart);
      const hoehe = Number(element.dataset.jetztHoehe);
      const top = (minuten - start) * PX_PRO_MINUTE;
      const sichtbar = Number.isFinite(top) && Number.isFinite(hoehe) && top >= 0 && top <= hoehe;
      element.hidden = !sichtbar;
      if (sichtbar) element.style.top = `${top}px`;
    });
    jetztTrennerAktualisieren();
  }

  /** Hält die Jetzt-Linie in der Tagesliste an der richtigen Stelle. */
  function jetztTrennerAktualisieren() {
    const trenner = elements.content.querySelector('[data-jetzt-trenner]');
    if (!trenner) return;
    const jetzt = new Date();
    const zeit = trenner.querySelector('.jetzt-trenner-zeit');
    if (zeit) zeit.textContent = uhrzeitKurz(jetzt);
    const minuten = jetzt.getHours() * 60 + jetzt.getMinutes();
    const zeilen = Array.from(elements.content.querySelectorAll('.timeline-item[data-termin-ende]'));
    let naechste = null;
    let letzteZeit = null;
    for (const zeile of zeilen) {
      if (zeile.dataset.ganztag === '1') continue;
      letzteZeit = zeile;
      if (Number(zeile.dataset.terminEnde) > minuten) { naechste = zeile; break; }
    }
    if (naechste) naechste.before(trenner);
    else if (letzteZeit) letzteZeit.after(trenner);
  }

  function sichtbareTagesBloecke() {
    return Array.from(elements.content.querySelectorAll('.week-day, .person-day'));
  }

  function sprungZielTop(element) {
    const panelHoehe = elements.filterPanel ? Math.ceil(elements.filterPanel.getBoundingClientRect().height || 0) : 0;
    const dayHead = element.closest('.person-day')?.querySelector('.person-day-head')
      || (element.classList && element.classList.contains('week-day') ? element.querySelector('.week-day-head') : null);
    const dayHeadH = dayHead ? Math.ceil(dayHead.getBoundingClientRect().height || 0) : 0;
    const extra = element.classList && element.classList.contains('view-day-head') ? 10 : 0;
    return window.scrollY + element.getBoundingClientRect().top - panelHoehe - dayHeadH - 14 - extra;
  }

  // Unterkante der fixierten Köpfe: hier beginnt der frei scrollbare Inhalt.
  function sichtbarerInhaltTop() {
    let top = elements.filterPanel ? Math.ceil(elements.filterPanel.getBoundingClientRect().height || 0) : 0;
    if (elements.content) {
      elements.content.querySelectorAll('.person-day-head, .zeitachse-kopf-sticky').forEach((el) => {
        const klebeTop = parseFloat(getComputedStyle(el).top);
        if (!Number.isFinite(klebeTop)) return;
        const rect = el.getBoundingClientRect();
        if (rect.top <= klebeTop + 3) top = Math.max(top, klebeTop + rect.height);
      });
    }
    return top;
  }

  // Smooth-Scroll ändert unterwegs die Ganztag-Höhen und damit die
  // Dokumentpositionen. Danach mehrmals still nachkorrigieren – beim
  // Zusammendrücken der Ganztag-Zeilen verschiebt sich das Ziel weiter.
  function fensterSprung(berechneTop) {
    const maximum = () => Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const ziel = () => Math.min(maximum(), Math.max(0, berechneTop()));
    window.scrollTo({ top: ziel(), behavior: 'smooth' });
    let versuche = 0;
    const korrigiere = () => {
      if (versuche >= 4) return;
      versuche += 1;
      const neu = ziel();
      if (Math.abs(neu - window.scrollY) > 2) {
        window.scrollTo({ top: neu, behavior: 'auto' });
      }
      // Ganztag-Höhen können sich nach dem Sprung noch anpassen.
      if (versuche < 4) setTimeout(korrigiere, versuche === 1 ? 120 : 220);
    };
    const nachScroll = () => {
      window.removeEventListener('scrollend', nachScroll);
      setTimeout(korrigiere, 60);
    };
    window.addEventListener('scrollend', nachScroll, { once: true });
    setTimeout(() => {
      window.removeEventListener('scrollend', nachScroll);
      korrigiere();
    }, 750);
  }

  function scrollZuElement(element) {
    if (!element) return false;
    fensterSprung(() => sprungZielTop(element));
    return true;
  }

  function scrollZuElementZentriert(element) {
    if (!element) return false;
    fensterSprung(() => {
      const oben = sichtbarerInhaltTop();
      const sichtbareHoehe = Math.max(120, window.innerHeight - oben);
      const zielMitte = oben + sichtbareHoehe / 2;
      const rect = element.getBoundingClientRect();
      return window.scrollY + (rect.top + rect.height / 2 - zielMitte);
    });
    return true;
  }

  // Dokumentposition der Tagesüberschrift. Bewusst über den (nicht klebenden)
  // umgebenden Block gemessen: Dessen Position ist unabhängig vom Scrollstand,
  // während ein klebender Kopf immer an derselben Bildschirmstelle liegt.
  function tagesKopfTop(tag, kopf) {
    if (!tag || !kopf) return kopf ? window.scrollY + kopf.getBoundingClientRect().top : 0;
    const tagStil = getComputedStyle(tag);
    const kopfStil = getComputedStyle(kopf);
    return window.scrollY + tag.getBoundingClientRect().top
      + (parseFloat(tagStil.borderTopWidth) || 0)
      + (parseFloat(tagStil.paddingTop) || 0)
      + (parseFloat(kopfStil.marginTop) || 0);
  }

  // Der Tagesblock, in dem die fixierte Zone (unter dem Filter) gerade liegt.
  function aktiverTagesBlock(bloecke, panelHoehe) {
    if (!bloecke.length) return null;
    const grenze = panelHoehe + 8;
    return bloecke.find((block) => block.getBoundingClientRect().bottom > grenze)
      || bloecke[bloecke.length - 1];
  }

  function scrollZumTagesanfang() {
    // Bis zum Tagesanfang des gerade betrachteten Tages: Die Tagesüberschrift
    // steht direkt unter dem Filter, die Personenüberschriften folgen unmittelbar.
    const panelHoehe = elements.filterPanel ? Math.ceil(elements.filterPanel.getBoundingClientRect().height || 0) : 0;
    let tag = null;
    let kopf = null;
    if (state.nachPersonen) {
      tag = aktiverTagesBlock(Array.from(elements.content.querySelectorAll('.person-day')), panelHoehe);
      kopf = tag ? tag.querySelector('.person-day-head') : null;
    } else if (istWochenAnsicht()) {
      tag = aktiverTagesBlock(Array.from(elements.content.querySelectorAll('.week-day')), panelHoehe);
      kopf = tag ? tag.querySelector('.week-day-head') : null;
    } else {
      tag = elements.content;
      kopf = elements.content.querySelector('.view-day-head');
    }
    fensterSprung(() => (kopf ? tagesKopfTop(tag, kopf) - panelHoehe + 1 : 0));
    return true;
  }

  function scrollZumTagesende() {
    // Das Ende des Tages, den man gerade ansieht – nicht das Ende der ganzen
    // Liste. Der Block wird einmal gewählt und für die Korrektur beibehalten.
    const panelHoehe = elements.filterPanel ? Math.ceil(elements.filterPanel.getBoundingClientRect().height || 0) : 0;
    const bloecke = sichtbareTagesBloecke();
    const block = (state.nachPersonen || istWochenAnsicht())
      ? aktiverTagesBlock(bloecke, panelHoehe)
      : (bloecke[bloecke.length - 1] || elements.content);
    fensterSprung(() => (block
      ? window.scrollY + block.getBoundingClientRect().bottom - window.innerHeight + 96
      : 0));
    return true;
  }

  function scrollZumJetzt() {
    const linie = Array.from(elements.content.querySelectorAll('.jetzt-linie, .jetzt-marke, [data-jetzt-trenner]'))
      .find((el) => !el.hidden && el.getClientRects().length > 0);
    if (linie) return scrollZuElementZentriert(linie);
    // Fallback: nächster aktueller/nächster Terminblock
    const kandidaten = Array.from(elements.content.querySelectorAll('[data-ende-zeit]'))
      .map((el) => ({ el, ende: Number(el.dataset.endeZeit) }))
      .filter((x) => Number.isFinite(x.ende) && x.ende >= Date.now());
    if (kandidaten.length) return scrollZuElementZentriert(kandidaten[0].el);
    // Kein "Jetzt"/kein heutiger Termin: auf den Anfang des sichtbaren Bereichs.
    return scrollZumTagesanfang();
  }

  function personSprungZiele() {
    const koepfe = Array.from(elements.content.querySelectorAll('.zeit-spalte-kopf[data-person-spalte]'));
    if (koepfe.length > 1) return { typ: 'zeit', ziele: koepfe };
    const cols = Array.from(elements.content.querySelectorAll('.person-column'));
    if (cols.length > 1) return { typ: 'spalten', ziele: cols };
    return { typ: '', ziele: [] };
  }

  function personSprungKontext() {
    const bloecke = Array.from(elements.content.querySelectorAll('.zeitachse-block[data-personen-block], .person-day'));
    let bereich = document;
    if (bloecke.length > 1) {
      const oben = window.scrollY + 120;
      let besterBlock = null;
      let besterDist = Infinity;
      bloecke.forEach((block) => {
        const r = block.getBoundingClientRect();
        const top = window.scrollY + r.top;
        const sichtbar = Math.max(0, Math.min(window.scrollY + window.innerHeight, top + r.height) - Math.max(window.scrollY, top));
        const dist = Math.abs((top + Math.min(r.height, 300)) - oben);
        const score = sichtbar > 60 ? dist : dist + 100000;
        if (score < besterDist) { besterDist = score; besterBlock = block; }
      });
      bereich = besterBlock || bloecke[0];
    } else if (bloecke.length === 1) {
      bereich = bloecke[0];
    }
    let koepfe = Array.from(bereich.querySelectorAll('.zeit-spalte-kopf[data-person-spalte]'));
    let typ = koepfe.length > 1 ? 'zeit' : '';
    let ziele = koepfe;
    if (ziele.length < 2) {
      const cols = Array.from(bereich.querySelectorAll('.person-column'));
      if (cols.length > 1) { typ = 'spalten'; ziele = cols; }
    }
    if (ziele.length < 2) {
      const global = personSprungZiele();
      typ = global.typ; ziele = global.ziele;
    }
    if (ziele.length < 2) return null;
    // Anker: direkt rechts neben der fixierten Zeitleiste/Skala (52px + 8px Gap + Luft)
    const ankerLinks = typ === 'zeit' ? 72 : 12;
    let aktiv = 0;
    let bester = Infinity;
    ziele.forEach((el, index) => {
      const d = Math.abs(el.getBoundingClientRect().left - ankerLinks);
      if (d < bester) { bester = d; aktiv = index; }
    });
    const left = ziele[aktiv].getBoundingClientRect().left;
    // Wenn die aktive Spalte deutlich rechts vom Anker liegt, ist eigentlich die vorige gemeint.
    if (left > ankerLinks + 40 && aktiv > 0) aktiv -= 1;

    let scroller = null;
    let maxScroll = 0;
    let scrollLeft = 0;
    if (typ === 'zeit') {
      const block = ziele[aktiv].closest('.zeitachse-block') || bereich;
      scroller = block ? block.querySelector('.zeitachse-wrap-body') || block.querySelector('.zeitachse-wrap') : null;
      if (scroller) {
        maxScroll = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
        scrollLeft = scroller.scrollLeft;
      }
    } else {
      maxScroll = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
      scrollLeft = window.scrollX;
    }
    return { typ, ziele, bereich, aktiv, ankerLinks, scroller, maxScroll, scrollLeft };
  }

  function hatNebeneinanderPersonen() {
    const { typ, ziele } = personSprungZiele();
    if (ziele.length < 2) return false;
    if (typ === 'zeit') {
      // Nur anzeigen, wenn horizontal wirklich gescrollt werden kann.
      const block = ziele[0] && ziele[0].closest('.zeitachse-block');
      const scroller = block ? block.querySelector('.zeitachse-wrap-body') || block.querySelector('.zeitachse-wrap') : null;
      if (scroller) return scroller.scrollWidth - scroller.clientWidth > 8;
      return true;
    }
    const tops = ziele.map((c) => Math.round(c.getBoundingClientRect().top));
    return tops.some((t, i) => tops.some((t2, j) => i !== j && Math.abs(t - t2) < 40));
  }

  function personSprungAktualisieren() {
    const nav = elements.personenSprungNav;
    if (!nav) return;
    const zeigen = state.nachPersonen && hatNebeneinanderPersonen();
    nav.hidden = !zeigen;
    if (!zeigen) return;
    const kontext = personSprungKontext();
    if (!kontext) return;
    const { scrollLeft, maxScroll } = kontext;
    // Nur der echte Scroll-Rand zählt. So kann die letzte Person immer bis ganz nach rechts
    // "einrasten" und der Button bleibt nutzbar, solange noch Scroll-Raum da ist.
    const amAnfang = scrollLeft <= 2;
    const amEnde = maxScroll <= 2 || scrollLeft >= maxScroll - 2;
    if (elements.personPrev) {
      elements.personPrev.disabled = amAnfang;
      elements.personPrev.setAttribute('aria-disabled', String(amAnfang));
      elements.personPrev.classList.toggle('is-disabled', amAnfang);
    }
    if (elements.personNext) {
      elements.personNext.disabled = amEnde;
      elements.personNext.setAttribute('aria-disabled', String(amEnde));
      elements.personNext.classList.toggle('is-disabled', amEnde);
    }
  }

  function personSprungScroll(scroller, left, zielEl, ankerLinks) {
    if (!scroller) return;
    const max = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
    const ziel = Math.min(max, Math.max(0, left));
    const wraps = scroller.closest('.zeitachse-block')?.querySelectorAll('.zeitachse-wrap');
    const alle = (wraps && wraps.length) ? Array.from(wraps) : [scroller];
    // Nur den Body-Wrapper animieren. Den anderen Wrapper per Frame
    // nachführen. Zwei unabhängige smooth-Scrolls liefen auf dem Handy
    // auseinander und sprangen nach dem Loslassen wieder zurück.
    state.personSprungProgrammatischBis = Date.now() + 1200;
    alle.forEach((wrap) => { wrap.dataset.syncing = '1'; });
    scroller.scrollTo({ left: ziel, behavior: 'smooth' });
    clearTimeout(state.personSprungTimer);
    let erledigt = false;

    const syncFolgen = () => {
      if (erledigt) return;
      alle.forEach((wrap) => {
        if (wrap === scroller) return;
        if (Math.abs(wrap.scrollLeft - scroller.scrollLeft) > 0.5) wrap.scrollLeft = scroller.scrollLeft;
      });
      state.personSprungRaf = requestAnimationFrame(syncFolgen);
    };
    cancelAnimationFrame(state.personSprungRaf || 0);
    state.personSprungRaf = requestAnimationFrame(syncFolgen);

    const fertig = () => {
      if (erledigt) return;
      erledigt = true;
      scroller.removeEventListener('scrollend', fertig);
      cancelAnimationFrame(state.personSprungRaf || 0);
      state.personSprungRaf = 0;
      // Einmal still nachjustieren. Gemessen wird die Body-Spalte (derselbe
      // Wrapper wie scrollLeft), damit Kopf/Body nicht versetzt enden.
      let endwert = Math.min(max, Math.max(0, scroller.scrollLeft));
      if (zielEl && Number.isFinite(ankerLinks)) {
        let messEl = zielEl;
        const index = zielEl.dataset?.personSpalte;
        if (index !== undefined) {
          const blockEl = scroller.closest('.zeitachse-block');
          const bodySpalte = blockEl && Array.from(blockEl.querySelectorAll('.spalten-zeit'))
            .find((el) => el.style.getPropertyValue('--spalte').trim() === index);
          if (bodySpalte) messEl = bodySpalte;
        }
        const abweichung = messEl.getBoundingClientRect().left - ankerLinks;
        if (Math.abs(abweichung) > 1) {
          const maxK = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
          endwert = Math.min(maxK, Math.max(0, scroller.scrollLeft + abweichung));
        }
      }
      alle.forEach((wrap) => {
        wrap.dataset.syncing = '1';
        // Native Smooth-Scroll explizit abbrechen, sonst läuft er auf manchen
        // Handys weiter bis zum alten Ziel und verschiebt die Spalte wieder.
        wrap.scrollTo({ left: endwert, behavior: 'auto' });
        if (Math.abs(wrap.scrollLeft - endwert) > 0.5) wrap.scrollLeft = endwert;
      });
      requestAnimationFrame(() => {
        alle.forEach((wrap) => {
          if (Math.abs(wrap.scrollLeft - endwert) > 0.5) wrap.scrollLeft = endwert;
          wrap.dataset.syncing = '0';
        });
        state.personSprungProgrammatischBis = 0;
        personSprungAktualisieren();
      });
    };
    scroller.addEventListener('scrollend', fertig, { once: true });
    state.personSprungTimer = setTimeout(fertig, 700);
  }

  function personSprung(richtung) {
    const kontext = personSprungKontext();
    if (!kontext) return;
    const { typ, ziele, bereich, aktiv, ankerLinks, scroller, maxScroll } = kontext;

    let zielIndex = Math.max(0, Math.min(ziele.length - 1, aktiv + richtung));

    // Ganz nach links.
    if (richtung < 0 && zielIndex <= 0) {
      if (typ === 'zeit' && scroller) {
        personSprungScroll(scroller, 0, ziele[0], ankerLinks);
      } else {
        state.personSprungProgrammatischBis = Date.now() + 420;
        window.scrollTo({ top: window.scrollY, left: 0, behavior: 'smooth' });
        clearTimeout(state.personSprungTimer);
        state.personSprungTimer = setTimeout(() => { state.personSprungProgrammatischBis = 0; personSprungAktualisieren(); }, 380);
      }
      return;
    }

    // Letzte Person: immer bis zum maximal möglichen rechten Anschlag.
    if (richtung > 0 && zielIndex >= ziele.length - 1) {
      if (typ === 'zeit' && scroller) {
        personSprungScroll(scroller, maxScroll, ziele[ziele.length - 1], ankerLinks);
      } else {
        const maxX = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
        state.personSprungProgrammatischBis = Date.now() + 420;
        window.scrollTo({ top: window.scrollY, left: maxX, behavior: 'smooth' });
        clearTimeout(state.personSprungTimer);
        state.personSprungTimer = setTimeout(() => { state.personSprungProgrammatischBis = 0; personSprungAktualisieren(); }, 380);
      }
      return;
    }

    const ziel = ziele[zielIndex];
    if (!ziel) return;

    if (typ === 'zeit') {
      const block = ziel.closest('.zeitachse-block') || bereich;
      const wrap = scroller || (block ? block.querySelector('.zeitachse-wrap-body') || block.querySelector('.zeitachse-wrap') : null);
      if (wrap) {
        const wrapRect = wrap.getBoundingClientRect();
        const zielRect = ziel.getBoundingClientRect();
        const delta = zielRect.left - wrapRect.left - ankerLinks;
        personSprungScroll(wrap, wrap.scrollLeft + delta, ziel, ankerLinks);
      }
      return;
    }

    // Normale Personen-Spalten: linke Kante ausrichten.
    const rect = ziel.getBoundingClientRect();
    const targetLeft = window.scrollX + rect.left - ankerLinks;
    const maxX = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
    state.personSprungProgrammatischBis = Date.now() + 420;
    window.scrollTo({ top: window.scrollY, left: Math.min(maxX, Math.max(0, targetLeft)), behavior: 'smooth' });
    clearTimeout(state.personSprungTimer);
    state.personSprungTimer = setTimeout(() => { state.personSprungProgrammatischBis = 0; personSprungAktualisieren(); }, 380);
  }

  function ganztagKarte(item, gradient) {
    const cancelled = isCancelled(item);
    const badges = statusBadges(item);
    const details = detailsHtml(item, 'week-details');
    const raum = raumZeile(item, 'week-details');
    const verbindung = verbindungHinweisHtml(item, 'week-details');
    const hinweis = (!raum && item.hinweis && !/^in\s+/i.test(item.hinweis))
      ? `<p class="week-details">${escapeHtml(item.hinweis)}</p>` : '';
    const meta = `<div class="event-meta">${sourceBadges(item)}${personChips(item)}</div>`;
    const extra = [meta, details, raum, verbindung || hinweis].filter(Boolean).join('');
    return `<div class="ganztag-item zeit-item${cancelled ? ' is-cancelled' : ''}${istBeendet(item) ? ' is-vergangen' : ''}${badges ? ' hat-status' : ''}"${endeDaten(item)} role="button" tabindex="0" aria-expanded="false" style="--person-gradient:${gradient}">
      ${badges ? `<div class="status-badges">${badges}</div>` : ''}
      <div class="ganztag-inhalt">
        <div class="ganztag-titel-zeile"><span class="ganztag-titel">${fachTitelHtml(item)}</span></div>
        <div class="ganztag-details">${extra || ''}</div>
      </div>
    </div>`;
  }

  function positionenFür(items) {
    const sortiert = items.slice().sort((a, b) => minutenAusZeit(a.startTime) - minutenAusZeit(b.startTime));
    return sortiert.map((item, index) => ({
      item,
      index,
      naechsterStart: index + 1 < sortiert.length ? minutenAusZeit(sortiert[index + 1].startTime) : null
    }));
  }

  function zeitKarte(item, zusatz, position, startMinute, gradient, verbindung = {}) {
    const cancelled = isCancelled(item);
    const badges = statusBadges(item);
    const start = minutenAusZeit(item.startTime);
    const top = Math.max(0, (start - startMinute) * PX_PRO_MINUTE);
    const ende = endMinute(item);
    const sichtbis = position.naechsterStart !== null && position.naechsterStart > start
      ? Math.min(ende, position.naechsterStart)
      : ende;
    const hoehe = Math.max(MIN_KARTEN_HOEHE, (sichtbis - start) * PX_PRO_MINUTE);
    const stil = `--person-gradient:${gradient};top:${top}px;height:${hoehe}px;z-index:${position.index + 1};left:2px;width:calc(100% - 4px)`;
    const hin = istHinfahrt(item);
    const rueck = istRueckfahrt(item);
    const mitte = verbindung.gruppe && item.source !== 'weg';
    const gruppeAttr = verbindung.gruppe ? ` data-fahrt-gruppe="${escapeHtml(verbindung.gruppe)}" data-fahrt-rolle="${escapeHtml(verbindung.rolle || '')}"` : (hin ? ` data-fahrt-anker="${escapeHtml(item.id)}" data-fahrt-rolle="hin"` : '');
    return `<div class="week-item zeit-item${item.isSubstitution ? ' is-substitution' : ''}${cancelled ? ' is-cancelled' : ''}${item.isInactive ? ' is-inactive' : ''}${item.source === 'weg' ? ' is-weg' : ''}${hin ? ' ist-weg-hin' : ''}${rueck ? ' ist-weg-rueck' : ''}${mitte ? ' ist-fahrt-mitte' : ''}${verbindung.gruppe ? ' hat-fahrt-gruppe' : ''} ${verbindungKlasse(item)}${istBeendet(item) ? ' is-vergangen' : ''}${badges ? ' hat-status' : ''}"${endeDaten(item)}${gruppeAttr} role="button" tabindex="0" aria-expanded="false" style="${stil}">
      ${badges ? `<div class="status-badges">${badges}</div>` : ''}
      ${zeitSpanneHtml(item)}
      <div>${zusatz}</div>
    </div>`;
  }

  function zeitachseHtml(spalten, pdfZeile = '', statusHtml = '') {
    const alleItems = spalten.reduce((sammlung, spalte) => sammlung.concat(spalte.items), []);
    if (!alleItems.length && !pdfZeile) return '';

    const zeitItems = alleItems.filter((item) => !istGanztag(item));
    const ganztagsItems = alleItems.filter(istGanztag);
    const vorbereitet = spalten.map((spalte, index) => ({
      index,
      heute: spalte.heute === true,
      kopf: spalte.kopf,
      karte: spalte.karte,
      ganztag: spalte.items.filter(istGanztag)
        .map((item) => (spalte.ganztag
          ? spalte.ganztag(item)
          : ganztagKarte(item, personenGradient(item))))
        .join(''),
      karten: positionenFür(spalte.items.filter((item) => !istGanztag(item)))
    }));

    let achse = '';
    let hoeheStil = '';
    if (zeitItems.length) {
      const jetzt = jetztMinuten();
      const hatHeute = vorbereitet.some((spalte) => spalte.heute);
      let erster = Math.min(...zeitItems.map((item) => minutenAusZeit(item.startTime)));
      let letzter = Math.max(...zeitItems.map(endMinute));
      // Die Jetzt-Linie soll auch dann sichtbar sein, wenn heute (noch) kein Termin liegt.
      if (hatHeute) {
        erster = Math.min(erster, jetzt - 30);
        letzter = Math.max(letzter, jetzt + 30);
      }
      const start = Math.max(0, Math.floor(erster / 60) * 60 - 60);
      const ende = Math.min(1440, Math.ceil(letzter / 60) * 60 + 60);
      const hoehe = Math.max(240, (ende - start) * PX_PRO_MINUTE);
      hoeheStil = `;--achsen-hoehe:${hoehe}px`;
      const jetztTop = hatHeute ? (jetzt - start) * PX_PRO_MINUTE : null;
      const marken = [];
      for (let minute = Math.ceil(start / 60) * 60; minute <= ende; minute += 60) {
        const stunde = String(Math.floor(minute / 60)).padStart(2, '0');
        marken.push(`<div class="zeitachse-marke" style="top:${(minute - start) * PX_PRO_MINUTE}px">${stunde}:00</div>`);
      }
      if (jetztTop !== null) {
        marken.push(`<div class="zeitachse-marke jetzt-marke" data-jetzt-start="${start}" data-jetzt-hoehe="${hoehe}" style="top:${jetztTop}px"><span class="jetzt-label">Jetzt</span></div>`);
      }
      achse = `<div class="skala" aria-hidden="true">${marken.join('')}</div>
        ${vorbereitet.map((spalte) => `<div class="spalten-zeit" style="--spalte:${spalte.index}">${spalte.heute && jetztTop !== null
          ? `<div class="jetzt-linie" data-jetzt-start="${start}" data-jetzt-hoehe="${hoehe}" style="top:${jetztTop}px" aria-hidden="true"></div>`
          : ''}${spalte.karten
          .map((position) => spalte.karte(position.item, position, start))
          .join('')}</div>`).join('')}`;
    }

    const ganztagZeile = ganztagsItems.length
      ? `<div class="ganztag-kopf">Ganztag</div>
         ${vorbereitet.map((spalte) => `<div class="ganztag-zelle" style="--spalte:${spalte.index}">${spalte.ganztag}</div>`).join('')}`
      : '';

    const kopfHtml = vorbereitet.map((spalte) => `<div class="spalten-kopf zeit-spalte-kopf" data-person-spalte="${spalte.index}" style="--spalte:${spalte.index}">${spalte.kopf}</div>`).join('');
    const nav = spalten.length > 1 ? `<div class="personen-sprung-nav" aria-label="Personenspalten springen">
      <button type="button" class="personen-sprung-btn" data-person-jump="-1" aria-label="Vorherige Person">‹</button>
      <span class="personen-sprung-text">Personen</span>
      <button type="button" class="personen-sprung-btn" data-person-jump="1" aria-label="Nächste Person">›</button>
    </div>` : '';
    return `<div class="zeitachse-block" data-personen-block="1">
      ${nav}
      ${statusHtml ? `<div class="person-tag-status">${statusHtml}</div>` : ''}
      <div class="ganztag-sentinel" aria-hidden="true"></div>
      <div class="zeitachse-kopf-sticky"><div class="zeitachse-wrap zeitachse-wrap-kopf">
        <div class="zeitachse zeitachse-kopf-zeile" style="--spalten:${spalten.length}">
          <div class="skala-kopf" aria-hidden="true"></div>
          ${kopfHtml}
        </div>
        ${ganztagZeile ? `<div class="zeitachse zeitachse-ganztag-zeile" style="--spalten:${spalten.length}">
          ${ganztagZeile}
        </div>` : ''}
      </div></div>
      ${ganztagZeile ? '<div class="ganztag-spacer" aria-hidden="true"></div>' : ''}
      <div class="zeitachse-wrap zeitachse-wrap-body"><div class="zeitachse" style="--spalten:${spalten.length}${hoeheStil}">
        ${pdfZeile}
        ${achse}
      </div></div>
    </div>`;
  }

  function wochenLabel(offset) {
    if (offset === 0) return 'diese Woche';
    if (offset === -1) return 'letzte Woche';
    if (offset === 1) return 'nächste Woche';
    if (offset < 0) return `vor ${Math.abs(offset)} Wochen`;
    return `in ${offset} Wochen`;
  }

  function tabBeschriften() {
    // Alte Tab-Beschriftung entfällt; die Navigation zeigt nur noch Zurück/Heute/Vor + Tag/Woche.
    return;
  }

  function renderWeek() {
    const today = new Date();
    const monday = addDays(startOfWeek(today), wochenOffset() * 7);
    const sunday = addDays(monday, 6);
    const from = dateKey(monday);
    const to = dateKey(sunday);
    const weekItems = visibleItems().filter((item) => item.date >= from && item.date <= to);
    const pdfItems = weekItems.filter(istPdfNotiz);

    renderNotices(pdfItems);
    const weekTermine = weekItems.filter((item) => item.source !== 'weg');
    elements.statusLine.textContent = `${weekTermine.length} ${weekTermine.length === 1 ? 'Termin' : 'Termine'} ${wochenLabel(wochenOffset())} · ${formatShortDate(monday)} – ${formatShortDate(sunday)} · ${filterDescription()}`;


    const tage = Array.from({ length: 7 }, (_, index) => {
      const date = addDays(monday, index);
      const key = dateKey(date);
      return {
        date,
        key,
        isToday: key === dateKey(today),
        items: weekItems.filter((item) => item.date === key)
      };
    });

    const normaleTage = tage.map((tag) => `<section class="week-day${tag.isToday ? ' is-today' : ''}">
      <div class="week-day-head">
        <div><span class="week-day-name">${WEEKDAYS[tag.date.getDay()]}</span>
          <span class="week-day-date">${formatShortDate(tag.date)}</span></div>
        <span class="week-day-count">${(() => { const n = tag.items.filter((item) => item.source !== 'weg').length; return tag.isToday ? `Heute · ${n} ${n === 1 ? 'Termin' : 'Termine'}` : `${n} ${n === 1 ? 'Termin' : 'Termine'}`; })()}</span>
      </div>
      ${tagQuellenStatusHtml(tag.key, tag.date, tag.items, { kompakt: true })}
      ${tag.items.length ? (() => { const verbindungen = verbindungenInfos(tag.items); return tag.items.map((item, index) => {
        const cancelled = isCancelled(item);
        const badges = statusBadges(item);
        const verbindung = verbindungen[index] || { rolle: '', gruppe: '' };
        const hin = istHinfahrt(item);
        const rueck = istRueckfahrt(item);
        const mitte = verbindung.gruppe && item.source !== 'weg';
        const gruppeAttr = verbindung.gruppe ? ` data-fahrt-gruppe="${escapeHtml(verbindung.gruppe)}" data-fahrt-rolle="${escapeHtml(verbindung.rolle || '')}"` : (hin ? ` data-fahrt-anker="${escapeHtml(item.id)}" data-fahrt-rolle="hin"` : '');
        return `<div class="week-item${item.isSubstitution ? ' is-substitution' : ''}${cancelled ? ' is-cancelled' : ''}${item.isInactive ? ' is-inactive' : ''}${item.source === 'weg' ? ' is-weg' : ''}${hin ? ' ist-weg-hin' : ''}${rueck ? ' ist-weg-rueck' : ''}${mitte ? ' ist-fahrt-mitte' : ''}${verbindung.gruppe ? ' hat-fahrt-gruppe' : ''} ${verbindungKlasse(item)}${istBeendet(item) ? ' is-vergangen' : ''}${badges ? ' hat-status' : ''}"${endeDaten(item)}${gruppeAttr} style="--person-gradient:${personenGradient(item)}">
          ${badges ? `<div class="status-badges">${badges}</div>` : ''}
          ${zeitSpanneHtml(item)}
          <div><div class="week-title${aenderungZuFeld(item, 'Fach') ? ' week-title-diff' : ''}">${fachTitelHtml(item)}</div>
            <div class="event-meta">${sourceBadges(item)}${personChips(item)}</div>
            ${detailsHtml(item, 'week-details')}
            ${raumZeile(item, 'week-details')}
            ${verbindungHinweisHtml(item, 'week-details')}
          </div>
        </div>`;
      }).join(''); })() : '<p class="week-empty">Keine Termine</p>'}
    </section>`);

    const zeitSpalten = tage.map((tag) => ({
      heute: tag.isToday,
      kopf: `<div><span class="week-day-name">${WEEKDAYS[tag.date.getDay()]}</span>
        <span class="week-day-date">${formatShortDate(tag.date)}</span></div>
        <span class="week-day-count">${tag.isToday ? 'Heute' : `${tag.items.length} ${tag.items.length === 1 ? 'Termin' : 'Termine'}`}</span>`,
      items: tag.items,
      karte: (item, position, start) => {
        const verbindungen = verbindungenInfos(tag.items);
        const verbindung = verbindungen[tag.items.indexOf(item)] || { rolle: '', gruppe: '' };
        return zeitKarte(
        item,
        `<div class="week-title${aenderungZuFeld(item, 'Fach') ? ' week-title-diff' : ''}">${fachTitelHtml(item)}</div>
         <div class="event-meta">${sourceBadges(item)}${personChips(item)}</div>
         ${detailsHtml(item, 'week-details')}
         ${raumZeile(item, 'week-details')}
         ${verbindungHinweisHtml(item, 'week-details')}`,
        position,
        start,
        personenGradient(item),
        verbindung
      ); },
      ganztag: (item) => ganztagKarte(item, personenGradient(item))
    }));

    const tagesStatusZeile = `<div class="pdf-kopf">Status</div>${tage.map((tag, index) => `
      <div class="pdf-zelle tag-status-zelle" style="--spalte:${index}">${tagQuellenStatusHtml(tag.key, tag.date, tag.items, { kompakt: true })}</div>`).join('')}`;

    elements.content.innerHTML = `<div class="normal-ansicht"><div class="week-list">${normaleTage.join('')}</div></div>${zeitachseHtml(zeitSpalten, tagesStatusZeile)}`;
  }

  function personenTage() {
    const today = new Date();
    const heuteKey = dateKey(today);

    if (istWochenAnsicht()) {
      const monday = addDays(startOfWeek(today), wochenOffset() * 7);
      return Array.from({ length: 7 }, (_, index) => {
        const date = addDays(monday, index);
        const key = dateKey(date);
        return {
          date,
          key,
          titel: `${WEEKDAYS[date.getDay()]}, ${formatShortDate(date)}`,
          hinweis: key === heuteKey ? 'Heute' : '',
          isToday: key === heuteKey,
          items: visibleItems().filter((item) => item.date === key)
        };
      });
    }

    const date = addDays(today, state.offset);
    const key = dateKey(date);
    const hinweis = state.offset === 0 ? 'Heute' : (state.offset === -1 ? 'Gestern' : (state.offset === 1 ? 'Morgen' : formatShortDate(date)));
    return [{
      date,
      key,
      titel: `${WEEKDAYS[date.getDay()]}, ${formatShortDate(date)}`,
      hinweis,
      isToday: state.offset === 0,
      items: visibleItems().filter((item) => item.date === key)
    }];
  }

  function renderPersonenTag(tag) {
    const personen = personNamen().filter((person) => effectivePersons().includes(person));
    const spalten = personen.map((person) => ({
      person,
      items: tag.items
        .filter((item) => personenVon(item).includes(person) || personenVon(item).includes('Alle'))
        .sort((a, b) => a.startTime.localeCompare(b.startTime))
    }));

    // x = ausstehend ohne Ganztag, y = ausstehend inkl. Ganztag, z = alle
    // Gleiche Zahlen werden weggelassen: "13 (13)/13" -> "13", "2 (2)/5" -> "2/5"
    // Anfahrten/Rückfahrten (source === 'weg') zählen nicht als Termine.
    const zaehle = (items) => {
      const termine = items.filter((item) => item.source !== 'weg');
      const x = termine.filter((item) => !istGanztag(item) && !istBeendet(item)).length;
      const y = termine.filter((item) => istGanztag(item) || !istBeendet(item)).length;
      const z = termine.length;
      if (x === y && y === z) return `${z}`;
      if (x === y) return `${x}/${z}`;
      if (y === z) return `${x} (${y})`;
      return `${x} (${y})/${z}`;
    };
    const gesamtTermine = tag.items.filter((item) => item.source !== 'weg').length;
    const kopf = `<div class="person-day-head">
      <div><span class="person-day-name">${tag.titel}</span>
        ${tag.hinweis ? `<span class="week-day-count">${tag.hinweis}</span>` : ''}</div>
      <span class="week-day-count">${zaehle(tag.items)} ${gesamtTermine === 1 ? 'Termin' : 'Termine'}</span>
    </div>`;
    const tagesStatus = tagQuellenStatusHtml(tag.key, tag.date, tag.items, { kompakt: istWochenAnsicht() });

    if (!tag.items.length) {
      return `<section class="person-day${tag.isToday ? ' is-today' : ''}">${kopf}${tagesStatus}<p class="week-empty">Keine Termine</p></section>`;
    }

    const normaleSpalten = spalten.map(({ person, items }) => `<section class="person-column">
      <div class="person-column-head">
        ${personChip(person)}
        <span class="week-day-count">${zaehle(items)} ${items.filter((item) => item.source !== 'weg').length === 1 ? 'Termin' : 'Termine'}</span>
      </div>
      ${items.length ? (() => { const verbindungen = verbindungenInfos(items); return items.map((item, index) => {
        const cancelled = isCancelled(item);
        const badges = statusBadges(item);
        const verbindung = verbindungen[index] || { rolle: '', gruppe: '' };
        const hin = istHinfahrt(item);
        const rueck = istRueckfahrt(item);
        const mitte = verbindung.gruppe && item.source !== 'weg';
        const gruppeAttr = verbindung.gruppe ? ` data-fahrt-gruppe="${escapeHtml(verbindung.gruppe)}" data-fahrt-rolle="${escapeHtml(verbindung.rolle || '')}"` : (hin ? ` data-fahrt-anker="${escapeHtml(item.id)}" data-fahrt-rolle="hin"` : '');
        return `<div class="week-item${item.isSubstitution ? ' is-substitution' : ''}${cancelled ? ' is-cancelled' : ''}${item.isInactive ? ' is-inactive' : ''}${item.source === 'weg' ? ' is-weg' : ''}${hin ? ' ist-weg-hin' : ''}${rueck ? ' ist-weg-rueck' : ''}${mitte ? ' ist-fahrt-mitte' : ''}${verbindung.gruppe ? ' hat-fahrt-gruppe' : ''} ${verbindungKlasse(item)}${istBeendet(item) ? ' is-vergangen' : ''}${badges ? ' hat-status' : ''}"${endeDaten(item)}${gruppeAttr} style="--person-gradient:${personenGradient({ personen: [person] })}">
          ${badges ? `<div class="status-badges">${badges}</div>` : ''}
          ${zeitSpanneHtml(item)}
          <div>
            <div class="week-title${aenderungZuFeld(item, 'Fach') ? ' week-title-diff' : ''}">${fachTitelHtml(item)}</div>
            <div class="event-meta">${sourceBadges(item)}${personChips(item)}</div>
            ${detailsHtml(item, 'week-details')}
            ${raumZeile(item, 'week-details')}
            ${verbindungHinweisHtml(item, 'week-details')}
          </div>
        </div>`;
      }).join(''); })() : '<p class="week-empty">Keine Termine</p>'}
    </section>`).join('');

    const zeitSpalten = spalten.map(({ person, items }) => ({
      heute: tag.isToday,
      kopf: `${personChip(person)}<span class="week-day-count">${zaehle(items)} ${items.filter((item) => item.source !== 'weg').length === 1 ? 'Termin' : 'Termine'}</span>`,
      items,
      karte: (item, position, start) => {
        const verbindungen = verbindungenInfos(items);
        const verbindung = verbindungen[items.indexOf(item)] || { rolle: '', gruppe: '' };
        return zeitKarte(
        item,
        `<div class="week-title${aenderungZuFeld(item, 'Fach') ? ' week-title-diff' : ''}">${fachTitelHtml(item)}</div>
         <div class="event-meta">${sourceBadges(item)}</div>
         ${detailsHtml(item, 'week-details')}
         ${raumZeile(item, 'week-details')}
         ${verbindungHinweisHtml(item, 'week-details')}`,
        position,
        start,
        personenGradient({ personen: [person] }),
        verbindung
      ); },
      ganztag: (item) => ganztagKarte(item, personenGradient({ personen: [person] }))
    }));

    return `<section class="person-day${tag.isToday ? ' is-today' : ''}">${kopf}${tagesStatus}
      <div class="normal-ansicht"><div class="people-list">${normaleSpalten}</div></div>
      ${zeitachseHtml(zeitSpalten)}
    </section>`;
  }

  function renderPeople() {
    const tage = personenTage();
    const alleItems = tage.reduce((sammlung, tag) => sammlung.concat(tag.items), []);
    const pdfItems = alleItems.filter(istPdfNotiz);

    renderNotices(pdfItems);
    const bereich = istWochenAnsicht()
      ? `${wochenLabel(wochenOffset())} · nach Personen und Tagen`
      : `für ${WEEKDAYS[tage[0].date.getDay()]}, ${formatShortDate(tage[0].date)} · nach Personen`;
    const alleTermine = alleItems.filter((item) => item.source !== 'weg');
    elements.statusLine.textContent = `${alleTermine.length} ${alleTermine.length === 1 ? 'Termin' : 'Termine'} ${bereich} · ${filterDescription()}`;
    elements.content.innerHTML = tage.map((tag) => renderPersonenTag(tag)).join('');
  }

  function render() {
    // Scroll-Position und offene Ampel-Details über das Neuzeichnen retten.
    // Wichtig: Nur sofort nach dem DOM-Umbau zurücksetzen. Kein späterer
    // rAF/Timer darf die Position erneut setzen – sonst kämpft er gegen
    // echtes Nutzerscrollen (und gegen den Personen-Sprung).
    const scrollY = window.scrollY;
    const scrollX = window.scrollX;
    const horizontaleScrolls = Array.from(elements.content.querySelectorAll('.zeitachse-wrap-body')).map((el) => el.scrollLeft);
    const offeneQuellen = new Set(
      Array.from(document.querySelectorAll('.quellen-details[open][data-quellen-tag]'))
        .map((el) => el.getAttribute('data-quellen-tag'))
        .filter(Boolean)
    );
    const globaleQuellenOffen = !!elements.quellenSection?.querySelector('.quellen-details')?.open;

    state.ganztagDaten = [];
    sprungButtonsAktualisieren();
    navAktualisieren();
    renderQuellenStatus();
    // Globalen Quellen-Status (oben) wieder so öffnen, wie er war.
    const globalDetails = elements.quellenSection?.querySelector('.quellen-details');
    if (globalDetails && globaleQuellenOffen) globalDetails.open = true;
    renderWarnings();
    if (state.animieren) {
      state.animieren = false;
      elements.content.classList.add('spalten-eintreten');
      clearTimeout(state.animationsTimer);
      state.animationsTimer = setTimeout(() => {
        elements.content.classList.remove('spalten-eintreten');
      }, 1100);
    }
    if (state.nachPersonen) renderPeople();
    else if (istWochenAnsicht()) renderWeek();
    else renderDay();
    // Offene Ampel-Details pro Tag wiederherstellen.
    if (offeneQuellen.size) {
      elements.content.querySelectorAll('.quellen-details[data-quellen-tag]').forEach((el) => {
        if (offeneQuellen.has(el.getAttribute('data-quellen-tag'))) el.open = true;
      });
    }
    aufklappbarkeitMarkieren();
    filterStickyOffsetAktualisieren();
    zeitachsenScrollSyncInit();
    personSprungAktualisieren();
    // Ganztag-Höhen sofort messen, damit kein Zwischen-Frame "alles groß"
    // sichtbar wird (das war der sichtbare Sprung/Zitter-Eindruck).
    ganztagMessen();
    // Nur der DOM-Umbau selbst darf die Position verschieben. Danach nicht
    // mehr eingreifen – sonst holt ein späterer Render den Nutzer wieder hoch.
    if (Math.abs(window.scrollY - scrollY) > 2 || Math.abs(window.scrollX - scrollX) > 2) {
      window.scrollTo(scrollX, scrollY);
    }
    const neueHorizontale = Array.from(elements.content.querySelectorAll('.zeitachse-wrap-body'));
    neueHorizontale.forEach((el, index) => {
      const left = horizontaleScrolls[index];
      if (!Number.isFinite(left)) return;
      const max = Math.max(0, el.scrollWidth - el.clientWidth);
      const ziel = Math.min(max, Math.max(0, left));
      const block = el.closest('.zeitachse-block');
      const wraps = block ? Array.from(block.querySelectorAll('.zeitachse-wrap')) : [el];
      wraps.forEach((wrap) => {
        wrap.dataset.syncing = '1';
        wrap.scrollLeft = ziel;
        wrap.dataset.syncing = '0';
      });
    });
    // Ein Nachlauf für späte Layout-Änderungen (Schriften, Umbruch).
    const stickyNachlauf = () => {
      const vorher = document.documentElement.style.getPropertyValue('--filter-sticky-top')
        + '|' + document.documentElement.style.getPropertyValue('--person-day-head-h');
      filterStickyOffsetAktualisieren();
      const nachher = document.documentElement.style.getPropertyValue('--filter-sticky-top')
        + '|' + document.documentElement.style.getPropertyValue('--person-day-head-h');
      if (nachher !== vorher) ganztagMessen();
      personSprungAktualisieren();
    };
    requestAnimationFrame(stickyNachlauf);
    setTimeout(stickyNachlauf, 350);
  }

  /* ---------- Initialisierung ---------- */

  function expandedKarteSetzen(karte) {
    elements.content.querySelectorAll('.zeit-item.is-expanded').forEach((eintrag) => {
      eintrag.classList.remove('is-expanded');
      eintrag.style.removeProperty('min-height');
      eintrag.setAttribute('aria-expanded', 'false');
    });
    if (karte) {
      // Die aufgeklappte Karte darf nie kleiner werden als vor dem Antippen.
      karte.style.minHeight = `${karte.offsetHeight}px`;
      karte.classList.add('is-expanded');
      karte.setAttribute('aria-expanded', 'true');
    }
    aufklappbarkeitMarkieren();
  }

  function istAllesLesbar(karte) {
    if (karte.classList.contains('ganztag-item')) {
      return !karte.querySelector('.ganztag-details')?.textContent.trim();
    }
    const teile = karte.querySelectorAll('.week-title, .week-details, .event-meta');
    for (const teil of teile) {
      if (getComputedStyle(teil).display === 'none' && teil.textContent.trim()) return false;
      if (teil.scrollHeight > teil.clientHeight + 2) return false;
      if (teil.scrollWidth > teil.clientWidth + 2) return false;
    }
    return karte.scrollHeight <= karte.clientHeight + 2;
  }

  // Nur Karten, die beim Antippen tatsächlich mehr Platz bekommen, zeigen die Hand.
  function aufklappbarkeitMarkieren() {
    elements.content.querySelectorAll('.spalten-zeit .zeit-item, .ganztag-zelle .ganztag-item.zeit-item').forEach((karte) => {
      const aufklappbar = !istAllesLesbar(karte);
      karte.classList.toggle('ist-aufklappbar', aufklappbar);
      if (aufklappbar) karte.setAttribute('title', 'Antippen zum vollständigen Anzeigen');
      else karte.removeAttribute('title');
    });
  }

  function karteAntippen(karte) {
    if (!karte) { expandedKarteSetzen(null); return; }
    if (elements.content.querySelector('.zeit-item.is-expanded') === karte) return;
    // Schon vollständig lesbar? Dann nichts vergrößern – und eine andere
    // aufgeklappte Karte schließen, damit weiterhin nur eine offen ist.
    if (istAllesLesbar(karte)) { expandedKarteSetzen(null); return; }
    expandedKarteSetzen(karte);
  }

  function karteVonKlick(event) {
    const ziel = event.target.closest?.('.spalten-zeit .zeit-item, .ganztag-zelle .ganztag-item.zeit-item');
    return ziel && elements.content.contains(ziel) ? ziel : null;
  }

  function panBeenden() {
    const pan = state.pan;
    if (!pan) return;
    clearTimeout(pan.timer);
    pan.wrap.classList.remove('ist-pan');
    state.pan = null;
  }

  function panAktivieren(pan) {
    clearTimeout(pan.timer);
    pan.aktiv = true;
    pan.wrap.classList.add('ist-pan');
    try { pan.wrap.setPointerCapture(pan.pointerId); } catch (_) { /* nicht unterstützt */ }
  }

  // Klicken/Ziehen auf der Scrollbar gehört nicht zur Karte.
  function istScrollbarBereich(karte, event) {
    if (!karte || event?.clientX == null) return false;
    const rect = karte.getBoundingClientRect();
    return event.clientX >= rect.right - 14 * state.zoom;
  }

  function panStarten(event) {
    if (state.pinch || state.zeiger.size > 1) return;
    const wrap = event.target.closest?.('.zeitachse-wrap');
    if (!wrap || wrap.scrollWidth <= wrap.clientWidth + 1) return;
    const karte = event.target.closest?.('.spalten-zeit .zeit-item, .ganztag-zelle .ganztag-item.zeit-item');
    if (istScrollbarBereich(karte, event)) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const pan = {
      wrap,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      scroll: wrap.scrollLeft,
      timer: null,
      aktiv: false,
      bewegt: false
    };
    // Longpress oder eine klare horizontale Bewegung startet das Ziehen.
    pan.timer = setTimeout(() => {
      if (state.pan === pan) panAktivieren(pan);
    }, 180);
    state.pan = pan;
  }

  function panBewegen(event) {
    const pan = state.pan;
    if (!pan || event.pointerId !== pan.pointerId) return;
    const differenz = event.clientX - pan.x;
    if (!pan.aktiv) {
      const vertikal = event.clientY - pan.y;
      if (Math.abs(differenz) > 8 && Math.abs(differenz) > Math.abs(vertikal)) panAktivieren(pan);
      else if (Math.abs(vertikal) > 8) { panBeenden(); return; }
      else return;
    }
    if (event.cancelable) event.preventDefault();
    if (Math.abs(differenz) > 3) pan.bewegt = true;
    const left = pan.scroll - differenz;
    pan.wrap.scrollLeft = left;
    const block = pan.wrap.closest?.('.zeitachse-block');
    if (block) {
      block.querySelectorAll('.zeitachse-wrap').forEach((other) => {
        if (other !== pan.wrap) other.scrollLeft = left;
      });
    }
  }

  function panAufheben(event) {
    const pan = state.pan;
    if (!pan || (event && event.pointerId !== pan.pointerId)) return;
    const bewegt = pan.bewegt;
    panBeenden();
    // Ein Klick direkt nach dem Ziehen gehört nicht zur Karte – danach tippen geht wieder.
    if (bewegt) state.panIgnorierenBis = Date.now() + 350;
  }

  /* Zwei Finger: auseinanderziehen vergrößert, zusammenziehen packt alles enger. */
  function pinchAbstand() {
    const [a, b] = Array.from(state.zeiger.values());
    return Math.hypot(a.x - b.x, a.y - b.y) || 1;
  }

  function zeigerHinzufuegen(event) {
    if (event.pointerType === 'mouse') return;
    // Nur innerhalb der Termintabelle pinchen – außen bleibt die Seiten-Geste aktiv.
    const wrap = event.target.closest?.('.zeitachse-wrap');
    if (!wrap) return;
    state.zeiger.set(event.pointerId, { x: event.clientX, y: event.clientY, wrap });
    if (state.zeiger.size === 2) {
      const [a, b] = Array.from(state.zeiger.values());
      if (a.wrap !== b.wrap) { state.pinch = null; return; }
      panBeenden();
      state.panIgnorierenBis = Date.now() + 500;
      state.pinch = { abstand: pinchAbstand(), zoom: state.zoom, wrap };
    } else if (state.zeiger.size > 2) {
      state.pinch = null;
    }
  }

  function zeigerBewegen(event) {
    const zeiger = state.zeiger.get(event.pointerId);
    if (!zeiger) return;
    zeiger.x = event.clientX;
    zeiger.y = event.clientY;
    if (state.zeiger.size !== 2 || !state.pinch) return;
    if (zeiger.wrap !== state.pinch.wrap) return;
    if (event.cancelable) event.preventDefault();
    zoomSetzen(state.pinch.zoom * (pinchAbstand() / state.pinch.abstand), false);
  }

  function zeigerEntfernen(event) {
    state.zeiger.delete(event.pointerId);
    if (state.zeiger.size < 2 && state.pinch) {
      state.pinch = null;
      state.panIgnorierenBis = Date.now() + 500;
      zoomSetzen(state.zoom);
      toast(`Zeige ${Math.round(state.zoom * 100)} %`);
    }
  }

  function refreshVonKlick(event) {
    const refreshBtn = event.target.closest?.('[data-refresh-quellen]');
    if (!refreshBtn) return false;
    event.preventDefault();
    event.stopPropagation();
    const roh = refreshBtn.getAttribute('data-refresh-quellen') || '[]';
    let quellen = [];
    try { quellen = JSON.parse(roh); } catch (_) { quellen = []; }
    const auswahl = { kalender: quellen.includes('kalender'), mnspro: quellen.includes('mnspro'), pdf: quellen.includes('pdf') };
    aktualisieren({ auswahl });
    return true;
  }

  function rebuildFahrten() {
    const basis = state.items.filter((item) => item.source !== 'weg');
    state.items = sortByTime(basis.concat(wegTermine(basis)));
  }

  function toggleOptional(schluessel) {
    if (!schluessel) return;
    if (state.optionaleAn.has(schluessel)) state.optionaleAn.delete(schluessel);
    else state.optionaleAn.add(schluessel);
    saveOptionaleAn();
    rebuildFahrten();
    render();
    transitFahrtenAktualisieren();
  }

  function handleContentClick(event) {
    if (Date.now() < state.panIgnorierenBis) return;
    if (refreshVonKlick(event)) return;
    const personJump = event.target.closest?.('[data-person-jump]');
    if (personJump && elements.content.contains(personJump)) {
      event.preventDefault();
      event.stopPropagation();
      const dir = Number(personJump.getAttribute('data-person-jump') || 0);
      if (dir) personSprung(dir);
      return;
    }
    const erneut = event.target.closest?.('[data-verbindung-retry]');
    if (erneut && elements.content.contains(erneut)) {
      event.preventDefault();
      event.stopPropagation();
      verbindungErneutVersuchen(erneut.getAttribute('data-verbindung-retry'));
      return;
    }
    const optional = event.target.closest?.('[data-optional-toggle]');
    if (optional && elements.content.contains(optional)) {
      event.preventDefault();
      event.stopPropagation();
      toggleOptional(optional.getAttribute('data-optional-toggle'));
      return;
    }
    const karte = karteVonKlick(event);
    if (karte && istScrollbarBereich(karte, event)) return;
    karteAntippen(karte);
  }

  function handleContentKeydown(event) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    if (event.target.closest?.('[data-verbindung-retry]')) return;
    if (event.target.closest?.('[data-optional-toggle]')) return;
    const karte = karteVonKlick(event);
    if (!karte) return;
    event.preventDefault();
    karteAntippen(karte);
  }

  function bindEvents() {
    elements.content.addEventListener('click', handleContentClick);
    elements.content.addEventListener('keydown', handleContentKeydown);
    elements.quellenSection?.addEventListener('click', refreshVonKlick);
    elements.content.addEventListener('pointerdown', panStarten);
    elements.content.addEventListener('pointermove', panBewegen);
    elements.content.addEventListener('pointerup', panAufheben);
    elements.content.addEventListener('pointercancel', panAufheben);
    document.body.addEventListener('pointerdown', zeigerHinzufuegen, { passive: true });
    window.addEventListener('pointermove', zeigerBewegen, { passive: false });
    window.addEventListener('pointerup', zeigerEntfernen);
    window.addEventListener('pointercancel', zeigerEntfernen);
    window.addEventListener('resize', () => {
      clearTimeout(state.stickyTimer);
      state.stickyTimer = setTimeout(() => { filterStickyOffsetAktualisieren(); ganztagMessen(); personSprungAktualisieren(); }, 80);
    });
    window.addEventListener('scroll', () => {
      // Nur die Ganztag-Höhen folgen dem Scrollweg (ein Frame, dann ein Wert pro Karte).
      // Die Klebeabstände selbst bleiben in CSS-Variablen, damit nichts zittert.
      if (state.nachPersonen && state.ganztagDaten.length && !state.ganztagScrollFrame) {
        state.ganztagScrollFrame = requestAnimationFrame(() => {
          state.ganztagScrollFrame = 0;
          ganztagScrollAktualisieren();
        });
      }
      if (state.nachPersonen && elements.personenSprungNav && !elements.personenSprungNav.hidden) {
        clearTimeout(state.personSprungTimer);
        state.personSprungTimer = setTimeout(personSprungAktualisieren, 80);
      }
    }, { passive: true });
    elements.filterBar.addEventListener('click', handleFilterAction);
    elements.filterToggle.addEventListener('click', toggleFilterCollapse);

    const zeitraumWechseln = (delta) => {
      state.offset += delta;
      saveView();
      navAktualisieren();
      render();
    };

    const modusSetzen = (modus) => {
      if (state.modus === modus) return;
      state.modus = modus;
      // Beim Wechsel sinnvoll starten: auf aktuellen Zeitraum.
      state.offset = 0;
      saveView();
      navAktualisieren();
      render();
    };

    elements.zeitPrev.addEventListener('click', () => zeitraumWechseln(-1));
    elements.zeitNext.addEventListener('click', () => zeitraumWechseln(1));
    elements.zeitHeute.addEventListener('click', () => {
      state.offset = 0;
      saveView();
      navAktualisieren();
      render();
    });
    elements.modusTag.addEventListener('click', () => modusSetzen('day'));
    elements.modusWoche.addEventListener('click', () => modusSetzen('week'));
    navAktualisieren();

    const personenModusAnzeigen = () => {
      elements.personenToggle.setAttribute('aria-pressed', String(state.nachPersonen));
      elements.personenToggle.textContent = state.nachPersonen ? 'Nach Personen ✓' : 'Nach Personen';
    };
    personenModusAnzeigen();
    elements.personenToggle.addEventListener('click', () => {
      state.nachPersonen = !state.nachPersonen;
      state.animieren = true;
      savePersonenModus();
      personenModusAnzeigen();
      render();
      toast(state.nachPersonen
        ? 'Termine werden jetzt nach Personen geordnet.'
        : 'Termine werden wieder nach Tagen geordnet.');
    });

    if (elements.notifyBtn) {
      erinnerungUiAktualisieren();
      elements.notifyBtn.addEventListener('click', erinnerungUmschalten);
    }

    if (elements.jumpStart) elements.jumpStart.addEventListener('click', scrollZumTagesanfang);
    if (elements.jumpNow) elements.jumpNow.addEventListener('click', scrollZumJetzt);
    if (elements.zoomReset) elements.zoomReset.addEventListener('click', () => {
      zoomSetzen(1);
      toast('Zoom zurückgesetzt');
    });
    if (elements.jumpEnd) elements.jumpEnd.addEventListener('click', scrollZumTagesende);
    if (elements.personPrev) elements.personPrev.addEventListener('click', () => personSprung(-1));
    if (elements.personNext) elements.personNext.addEventListener('click', () => personSprung(1));

    elements.installBtn.addEventListener('click', async () => {
      if (!state.installPrompt) return;
      state.installPrompt.prompt();
      await state.installPrompt.userChoice;
      state.installPrompt = null;
      elements.installBtn.hidden = true;
    });

    // Nach dem vollständigen Laden (Schriften/Icons) kann der Filter eine
    // andere Höhe haben – dann den Klebe-Abstand neu bestimmen.
    window.addEventListener('load', filterStickyOffsetAktualisieren);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', filterStickyOffsetAktualisieren);
    }
    if (elements.refreshBtn) elements.refreshBtn.addEventListener('click', () => aktualisieren());
    if (elements.refreshMenuBtn) {
      elements.refreshMenuBtn.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        refreshMenuSetzen(!!elements.refreshMenu?.hidden);
      });
    }
    if (elements.refreshRunBtn) {
      elements.refreshRunBtn.addEventListener('click', () => aktualisieren());
    }
    document.addEventListener('click', (event) => {
      if (!elements.refreshMenu || elements.refreshMenu.hidden) return;
      if (elements.refreshMenu.contains(event.target) || elements.refreshMenuBtn?.contains(event.target)) return;
      refreshMenuSetzen(false);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') refreshMenuSetzen(false);
    });
    if (elements.syncSettingsBtn) elements.syncSettingsBtn.addEventListener('click', () => syncAbfrage());
    if (elements.syncSave) elements.syncSave.addEventListener('click', syncSpeichern);
    if (elements.syncCancel) elements.syncCancel.addEventListener('click', () => syncPanelSchliessen(''));
    if (elements.syncUrlInput) {
      elements.syncUrlInput.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          syncSpeichern();
        }
      });
    }
    window.addEventListener('hashchange', () => {
      if (location.hash !== '#abgleich') return;
      history.replaceState(null, '', location.pathname + location.search);
      syncAbfrage();
    });

    elements.lockoutBack.addEventListener('click', () => {
      if (elements.lockoutBack.disabled) return;
      elements.lockoutPanel.hidden = true;
      elements.unlockPanel.hidden = false;
      elements.unlockError.hidden = true;
      elements.passwordInput.value = '';
      state.fehlversuche = 0;
      elements.passwordInput.focus();
      loadData();
    });

    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      state.installPrompt = event;
      if (!window.matchMedia('(display-mode: standalone)').matches) elements.installBtn.hidden = false;
    });
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    window.addEventListener('load', () => {
      // Nur neu laden, wenn die App vorher schon von einem Service Worker
      // gesteuert wurde (also bei einer Aktualisierung, nicht beim Erststart).
      const hatteController = !!navigator.serviceWorker.controller;
      let neugeladen = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hatteController || neugeladen) return;
        neugeladen = true;
        location.reload();
      });
      navigator.serviceWorker.register('./sw.js')
        .then((registration) => registration.update().catch(() => {}))
        .catch((error) => {
          console.warn('Service Worker nicht registriert:', error);
        });
    });
  }

  /* ---------- Abgleich über den Google-Zeitgeber ---------- */

  function syncZiel() {
    const eigen = (localStorage.getItem(SYNC_URL_KEY) || '').trim();
    return eigen || SYNC_TRIGGER_URL.trim();
  }

  function syncZielGueltig(url) {
    return /^https:\/\/\S+$/i.test(url) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(url);
  }

  /** Auf GitHub Pages gibt es keinen lokalen Import-Server. */
  function statischeSeite() {
    return /(^|\.)github\.io$/i.test(location.hostname) || location.protocol === 'file:';
  }

  function syncAbfrage(verknuepft = false) {
    if (state.syncAufloesen) {
      const vorher = state.syncAufloesen;
      state.syncAufloesen = null;
      vorher('');
    }
    elements.syncUrlInput.value = syncZiel();
    elements.syncError.hidden = true;
    elements.syncPanel.hidden = false;
    elements.syncUrlInput.focus();
    if (!verknuepft) return Promise.resolve('');
    return new Promise((aufloesen) => {
      state.syncAufloesen = aufloesen;
    });
  }

  /** Das Zahnrad erscheint nur, solange keine Adresse hinterlegt ist. */
  function syncEinstellungenAnpassen() {
    elements.syncSettingsBtn.hidden = !!syncZiel();
  }

  function syncPanelSchliessen(ergebnis) {
    elements.syncPanel.hidden = true;
    syncEinstellungenAnpassen();
    const aufloesen = state.syncAufloesen;
    state.syncAufloesen = null;
    if (aufloesen) aufloesen(ergebnis);
  }

  async function syncSpeichern() {
    const url = elements.syncUrlInput.value.trim().replace(/\/+$/, '');
    if (!syncZielGueltig(url)) {
      elements.syncError.hidden = false;
      elements.syncUrlInput.focus();
      return;
    }
    localStorage.setItem(SYNC_URL_KEY, url);
    const wartet = !!state.syncAufloesen;
    syncPanelSchliessen(url);
    toast('Abgleich-Adresse gespeichert.');
    if (!wartet) await aktualisieren();
  }

  /** Startet den GitHub-Lauf über die Apps-Script-Web-App. */
  async function syncStarten(url) {
    try {
      await fetch(url, {
        method: 'POST',
        mode: 'no-cors',
        cache: 'no-store',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify({ aktion: 'aktualisieren' })
      });
      return true;
    } catch (error) {
      console.warn('Abgleich konnte nicht gestartet werden:', error);
      return false;
    }
  }

  /** Fingerabdruck der veröffentlichten Datendatei – ändert sich bei jedem Lauf. */
  async function veroeffentlichterStand() {
    try {
      const antwort = await fetch(VERSCHLUESSELT_URL, { cache: 'no-store' });
      if (!antwort.ok) return '';
      const paket = await antwort.json();
      return paket && paket.iv ? String(paket.iv) : '';
    } catch (error) {
      return '';
    }
  }

  /** Wartet bis zu drei Minuten auf einen neuen Datenstand. */
  async function aufNeuenStandWarten(vorher, button, beschriftung) {
    if (!vorher) return false;
    const ende = Date.now() + 3 * 60 * 1000;
    while (Date.now() < ende) {
      await warte(15000);
      if (button) {
        const rest = Math.max(0, Math.ceil((ende - Date.now()) / 1000));
        button.textContent = `Warte auf Daten … ${rest} s`;
      }
      const jetzt = await veroeffentlichterStand();
      if (jetzt && jetzt !== vorher) return true;
    }
    if (button) button.textContent = beschriftung;
    return false;
  }

  function refreshAuswahl() {
    const auswahl = { kalender: true, mnspro: true, pdf: true };
    if (!elements.refreshMenu) return auswahl;
    elements.refreshMenu.querySelectorAll('input[name="refreshSource"]').forEach((input) => {
      auswahl[input.value] = !!input.checked;
    });
    return auswahl;
  }

  function refreshMenuSetzen(offen) {
    if (!elements.refreshMenu || !elements.refreshMenuBtn) return;
    elements.refreshMenu.hidden = !offen;
    elements.refreshMenuBtn.setAttribute('aria-expanded', offen ? 'true' : 'false');
  }

  function miniRefreshButtons(disabled) {
    document.querySelectorAll('[data-refresh-quellen]').forEach((btn) => {
      btn.disabled = !!disabled;
      btn.setAttribute('aria-busy', disabled ? 'true' : 'false');
    });
  }

  async function aktualisieren(optionen = {}) {
    const button = elements.refreshBtn;
    if (!button || button.disabled) return;
    const auswahl = { ...refreshAuswahl(), ...(optionen.auswahl || {}) };
    if (!auswahl.kalender && !auswahl.mnspro && !auswahl.pdf) {
      toast('Bitte mindestens eine Datenquelle auswählen.');
      return;
    }
    const gewaehlte = [
      auswahl.kalender ? 'Kalender' : null,
      auswahl.mnspro ? 'MNSpro' : null,
      auswahl.pdf ? 'Vertretungs-PDF (heute und morgen, wenn Werktag)' : null
    ].filter(Boolean);
    refreshMenuSetzen(false);
    button.disabled = true;
    miniRefreshButtons(true);
    const beschriftung = button.textContent;
    button.textContent = 'Aktualisiere …';
    try {
      // Lokaler Server (Entwicklung): gewählte Quellen direkt neu einlesen.
      // Nacheinander, damit nicht zwei Verschlüsselungsläufe gleichzeitig schreiben.
      if (!statischeSeite()) {
        aktivitaet(`Aktualisierung gestartet. Ausgewählte Quellen: ${gewaehlte.join(', ')}.`);
        let ok = false;
        const namen = [];
        if (auswahl.kalender) {
          aktivitaet('Lade Kalender …');
          const kalenderAntwort = await fetch('./api/refresh-kalender?force=1', {
            method: 'POST', cache: 'no-cache'
          }).catch(() => null);
          if (kalenderAntwort?.ok) { ok = true; namen.push('Kalender'); versuchMerken('kalender', true); aktivitaet('Kalender geladen.'); }
          else { versuchMerken('kalender', false); aktivitaet('Kalender konnte nicht geladen werden.'); }
        }
        if (auswahl.mnspro) {
          aktivitaet('Lade MNSpro …');
          const mnsproAntwort = await fetch('./api/refresh-mnspro?force=1', {
            method: 'POST', cache: 'no-cache'
          }).catch(() => null);
          if (mnsproAntwort?.ok) { ok = true; namen.push('MNSpro'); versuchMerken('mnspro', true); aktivitaet('MNSpro geladen.'); }
          else { versuchMerken('mnspro', false); aktivitaet('MNSpro konnte nicht geladen werden.'); }
        }
        if (auswahl.pdf) {
          aktivitaet('Lade Vertretungs-PDF (heute und morgen, wenn Werktag) …');
          const pdfAntwort = await fetch('./api/refresh-pdf?force=1', {
            method: 'POST', cache: 'no-cache'
          }).catch(() => null);
          if (pdfAntwort?.ok) { ok = true; namen.push('Vertretungs-PDF (heute/morgen)'); versuchMerken('pdf', true); aktivitaet('Vertretungs-PDF geladen/geprüft (heute/morgen, wenn Werktag).'); }
          else { versuchMerken('pdf', false); aktivitaet('Vertretungs-PDF konnte nicht geladen werden.'); }
        }
        if (ok) {
          aktivitaet(`Fertig. Neu geladen: ${namen.join(', ')}.`);
          await loadData(true);
          toast('Ausgewählte Datenquellen neu eingelesen.');
          return;
        }
        aktivitaet(`Fehlgeschlagen: ${gewaehlte.join(', ')} konnten nicht geladen werden.`);
        await loadData(true);
        toast('Keine der ausgewählten Quellen konnte lokal aktualisiert werden.');
        return;
      }

      // GitHub Pages: der Remote-Lauf aktualisiert immer den kompletten Stand.
      // (Einzelquellen ließen sich nur mit erweitertem Apps-Script/Workflow steuern.)
      let ziel = syncZiel();
      if (!ziel) {
        button.textContent = beschriftung;
        button.disabled = false;
        ziel = await syncAbfrage(true);
        if (!ziel) {
          toast('Kein Abgleich gestartet – keine Adresse hinterlegt.');
          return;
        }
        button.disabled = true;
        button.textContent = 'Aktualisiere …';
      }

      const letzterStart = Number(localStorage.getItem(SYNC_START_KEY) || 0);
      const rest = SYNC_SPERRE_MS - (Date.now() - letzterStart);
      if (rest > 0) {
        await loadData(true);
        const minuten = Math.max(1, Math.ceil(rest / 60000));
        toast(`Abgleich läuft bereits – nächster Start in ${minuten} Min.`);
        return;
      }

      const vorher = await veroeffentlichterStand();
      button.textContent = 'Starte Abgleich …';
      const nurTeil = !(auswahl.kalender && auswahl.mnspro && auswahl.pdf);
      aktivitaet(`Abgleich wird gestartet${nurTeil ? ` (angefordert: ${gewaehlte.join(', ')})` : ''}: remote werden Kalender, MNSpro und Vertretungs-PDF komplett geprüft.`);
      if (!(await syncStarten(ziel))) {
        toast('Abgleich konnte nicht gestartet werden – Adresse prüfen.');
        if (auswahl.kalender) versuchMerken('kalender', false);
        if (auswahl.mnspro) versuchMerken('mnspro', false);
        if (auswahl.pdf) versuchMerken('pdf', false);
        render();
        return;
      }
      localStorage.setItem(SYNC_START_KEY, String(Date.now()));
      if (auswahl.kalender) versuchMerken('kalender', true);
      if (auswahl.mnspro) versuchMerken('mnspro', true);
      if (auswahl.pdf) versuchMerken('pdf', true);
      render();
      button.disabled = true;
      miniRefreshButtons(true);
      button.textContent = 'Warte auf Daten …';
      aktivitaet('Abgleich läuft – warte auf neue veröffentlichte Daten (Kalender/MNSpro/Vertretungs-PDF) …');
      if (await aufNeuenStandWarten(vorher, button, beschriftung)) {
        aktivitaet('Neue Daten erkannt – lade Ansicht neu …');
        await loadData(true);
        toast('Neue Daten geladen.');
      } else {
        aktivitaet('Abgleich gestartet (noch keine neuen Daten erkannt).');
        await loadData(true);
        toast('Abgleich gestartet – neue Daten erscheinen in etwa 1–2 Minuten. Ansicht wurde neu geladen.');
      }
    } catch (error) {
      aktivitaet('Aktualisierung fehlgeschlagen.');
      toast('Aktualisierung nicht möglich.');
    } finally {
      button.disabled = false;
      button.textContent = beschriftung;
      miniRefreshButtons(false);
    }
  }

  async function hintergrundAktualisierung() {
    if (statischeSeite()) return;
    // Erst Kalender, dann MNSpro, dann PDF – nacheinander, damit nicht zwei Läufe
    // gleichzeitig die verschlüsselte Datei schreiben. Die Skripte beachten ihre Mindestpausen.
    aktivitaet('Hintergrund: prüfe Kalender …');
    await fetch('./api/refresh-kalender', { method: 'POST', cache: 'no-cache' }).catch(() => null);
    aktivitaet('Hintergrund: prüfe MNSpro …');
    await fetch('./api/refresh-mnspro', { method: 'POST', cache: 'no-cache' }).catch(() => null);
    aktivitaet('Hintergrund: prüfe Vertretungs-PDF …');
    await fetch('./api/refresh-pdf', { method: 'POST', cache: 'no-cache' }).catch(() => null);
    if (state.dateien) await loadData(true);
  }

  function start() {
    const now = new Date();
    state.todayKey = dateKey(now);
    elements.dateLine.textContent = formatLongDate(now);
    alteAnsichtAufraeumen();
    // Der Parameter diente nur beim Start der Verknüpfung; danach zählt die Tab-Wahl.
    if (viewAusUrl()) history.replaceState(null, '', location.pathname + location.hash);
    loadZoom();
    bindEvents();
    tabBeschriften();
    syncEinstellungenAnpassen();
    if (location.hash === '#abgleich') {
      history.replaceState(null, '', location.pathname + location.search);
      syncAbfrage();
    }
    registerServiceWorker();
    loadData();
    hintergrundAktualisierung();

    // Jede Minute: beendete Termine ausgrauen und die Jetzt-Linie weiterrücken.
    // Bei einem neuen Tag wird die Ansicht zusätzlich neu aufgebaut.
    setInterval(() => {
      const key = dateKey(new Date());
      if (key !== state.todayKey) {
        state.todayKey = key;
        elements.dateLine.textContent = formatLongDate(new Date());
        tabBeschriften();
        render();
      } else {
        jetztAktualisieren();
      }
      erinnerungenPruefen();
    }, 60000);
    // Erinnerung auch nach dem Laden einmal prüfen (z. B. App kurz nach Start geöffnet).
    setTimeout(erinnerungenPruefen, 4000);
  }

  start();
})();
