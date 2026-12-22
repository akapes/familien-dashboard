#!/usr/bin/env python3
"""Schulischen Vertretungsplan laden und aufbereiten.

Die Auswertungen werden in data/vertretungen.json gesammelt: Ein neu geladenes
PDF ergänzt die vorhandenen Einträge, statt sie zu überschreiben. PDFs und
Einträge bleiben sieben Tage erhalten. Mit --auto sucht das Skript nur nach
noch fehlenden Plänen unter der Woche. Mit --abend (ab 18 Uhr) wird am
Freitagabend nichts und am Sonntagabend der Plan für Montag geholt.
"""

from __future__ import annotations

import argparse
import datetime as dt
import html as htmlmod
import json
import namen
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path

SEITE = namen.quellen_wert('vertretungen', 'seite')
KLASSE = namen.quellen_wert('vertretungen', 'klasse')
PERSON = namen.person_fuer('vertretungen')
AUFBEWAHRUNG_TAGE = 7
ABRUF_PAUSE_MINUTEN = 30

WOCHENTAGE = ['montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag', 'sonntag']

STUNDENZEITEN = {
    1: ('08:00', '08:45'),
    2: ('08:50', '09:35'),
    3: ('09:55', '10:40'),
    4: ('10:45', '11:30'),
    5: ('11:55', '12:40'),
    6: ('12:45', '13:30'),
    7: ('13:35', '14:20'),
    8: ('14:25', '15:10'),
    9: ('15:15', '16:00'),
    10: ('16:10', '16:55'),
}

FACHNAMEN = {
    'BI': 'Biologie',
    'CH': 'Chemie',
    'DE': 'Deutsch',
    'E': 'Englisch',
    'EN': 'Englisch',
    'ETHI': 'Ethik',
    'GE': 'Geschichte',
    'GEO': 'Geographie',
    'GEWI': 'GeWi',
    'ITG': 'Informatik',
    'KLARA': 'KlaRa',
    'MA': 'Mathe',
    'MA_F': 'Mathe Förderung',
    'MU': 'Musik',
    'NAWI_BI': 'NaWi Biologie',
    'PH': 'Physik',
    'PHI': 'Philosophie',
    'PRO1': 'Projekt',
    'PW_G5': 'Projektwoche',
    'SPO': 'Sport',
    'ST': 'Sachunterricht',
}


def hole_html(url: str) -> str:
    anfrage = urllib.request.Request(
        url,
        headers={'User-Agent': 'Mozilla/5.0 (Familien-Dashboard Vertretungsscan)'},
    )
    with urllib.request.urlopen(anfrage, timeout=30) as antwort:
        return antwort.read().decode('utf-8', 'replace')


def pdf_links(html_text: str, basis_url: str) -> list[str]:
    """Alle PDF-Adressen der Seite, in der Reihenfolge ihres Auftretens."""
    links: list[str] = []
    muster = re.compile(r'''href\s*=\s*["']([^"']+\.pdf(?:\?[^"']*)?)["']''', re.I)
    for treffer in muster.finditer(html_text):
        link = urllib.parse.urljoin(basis_url, htmlmod.unescape(treffer.group(1)))
        if link not in links:
            links.append(link)
    return links


def datum_aus_name(name: str, heute: dt.date | None = None) -> tuple[dt.date | None, str | None]:
    """Datum und optionalen Wochentag aus einem Dateinamen wie donnerstag_26.11.26.pdf lesen."""
    muster = re.compile(
        r'(?:(?P<wochentag>montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)[_-])?'
        r'(?P<tag>\d{1,2})\.(?P<monat>\d{1,2})(?:\.(?P<jahr>\d{2}|\d{4}))?',
        re.I,
    )
    treffer = muster.search(name)
    if not treffer:
        return None, None

    tag = int(treffer.group('tag'))
    monat = int(treffer.group('monat'))
    jahr_text = treffer.group('jahr')
    wochentag = treffer.group('wochentag').lower() if treffer.group('wochentag') else None

    if jahr_text:
        jahr = int(jahr_text)
        if jahr < 100:
            jahr += 2000
        kandidaten = [jahr]
    else:
        basis = (heute or dt.date.today()).year
        kandidaten = [basis - 1, basis, basis + 1]

    for jahr in kandidaten:
        try:
            datum = dt.date(jahr, monat, tag)
        except ValueError:
            continue
        if jahr_text:
            return datum, wochentag
        # Ohne Jahr: nur plausible Kandidaten nahe "heute" akzeptieren.
        referenz = heute or dt.date.today()
        if abs((datum - referenz).days) <= 366:
            if wochentag and wochentag_name(datum) != wochentag:
                continue
            return datum, wochentag

    # Fallback ohne Jahr: nächster Kandidat zum Referenzdatum.
    if not jahr_text:
        referenz = heute or dt.date.today()
        treffer_datum = None
        for jahr in kandidaten:
            try:
                datum = dt.date(jahr, monat, tag)
            except ValueError:
                continue
            if treffer_datum is None or abs((datum - referenz).days) < abs((treffer_datum - referenz).days):
                treffer_datum = datum
        return treffer_datum, wochentag

    return None, wochentag


def wochentag_name(datum: dt.date) -> str:
    return WOCHENTAGE[datum.weekday()]


def pdf_auswaehlen(links: list[str], heute: dt.date) -> tuple[dict, list[str]]:
    """Das passende PDF auswählen und jede Mehrdeutigkeit als Warnung melden."""
    if not links:
        raise ValueError('Auf der Vertretungsplan-Seite wurde kein PDF gefunden.')

    warnungen: list[str] = []
    namen = [Path(urllib.parse.urlparse(link).path).name for link in links]
    if len(links) > 1:
        warnungen.append(
            f'Mehrere PDFs auf der Vertretungsplan-Seite gefunden ({len(links)}): '
            + ', '.join(namen)
            + '. Verarbeitet wird das unten genannte PDF.'
        )

    kandidaten: list[dict] = []
    for link, name in zip(links, namen):
        datum, datei_wochentag = datum_aus_name(name, heute)
        if datum:
            kandidaten.append({
                'url': link,
                'name': name,
                'datum': datum,
                'datei_wochentag': datei_wochentag,
            })

    if not kandidaten:
        raise ValueError('Kein PDF mit Wochentag und Datum gefunden: ' + ', '.join(namen))

    kandidaten.sort(key=lambda eintrag: (eintrag['datum'], eintrag['name']), reverse=True)
    morgen = heute + dt.timedelta(days=1)
    auswahl = (
        next((k for k in kandidaten if k['datum'] == morgen), None)
        or next((k for k in kandidaten if k['datum'] == heute), None)
        or kandidaten[0]
    )

    gleiche = [k for k in kandidaten if k['datum'] == auswahl['datum']]
    if len(gleiche) > 1:
        warnungen.append(
            f'Mehrere Vertretungspläne für den {auswahl["datum"].strftime("%d.%m.%Y")} gefunden: '
            + ', '.join(k['name'] for k in gleiche)
            + f'. Verarbeitet wird {auswahl["name"]}.'
        )
    if auswahl['datum'] < heute:
        warnungen.append(
            f'Das neueste PDF ist vom {auswahl["datum"].strftime("%d.%m.%Y")} und liegt in der Vergangenheit.'
        )
    if auswahl['datei_wochentag'] and auswahl['datei_wochentag'] != wochentag_name(auswahl['datum']):
        warnungen.append(
            f'Wochentag im Dateiname „{auswahl["datei_wochentag"]}“ passt nicht zum '
            f'{auswahl["datum"].strftime("%d.%m.%Y")}.'
        )

    return auswahl, warnungen


def pdf_fuer_datum(links: list[str], ziel: dt.date) -> dict | None:
    """Genau den Plan für ein bestimmtes Datum finden – ohne Rückfall auf andere Tage."""
    for link in links:
        name = Path(urllib.parse.urlparse(link).path).name
        datum, wochentag = datum_aus_name(name, ziel)
        if datum == ziel:
            return {'url': link, 'name': name, 'datum': datum, 'datei_wochentag': wochentag}
    return None


def relevante_daten(heute: dt.date, abend: bool = False) -> list[dt.date]:
    """Alle noch kommenden Schultage dieser Woche prüfen.

    So meldet die Wochenansicht einen Plan für Donnerstag oder Freitag nicht
    vorschnell als fehlend, nur weil bisher nur heute und morgen geprüft wurden.
    Am Freitagabend wird nichts mehr gesucht, am Sonntag (oder Sonntagabend) der Montag.
    Morgen wird immer mit geprüft, wenn es ein Werktag ist.
    """
    wochentag = heute.weekday()
    if wochentag == 5:  # Samstag
        tage = []
    elif wochentag == 6:  # Sonntag – morgen ist Montag (Werktag)
        tage = [heute + dt.timedelta(days=1)]
    elif wochentag == 4:  # Freitag
        tage = [] if abend else [heute]
    else:
        tage = [heute]
        tag = heute + dt.timedelta(days=1)
        while tag.weekday() < 5:
            tage.append(tag)
            tag += dt.timedelta(days=1)

    morgen = heute + dt.timedelta(days=1)
    if morgen.weekday() < 5 and morgen not in tage:
        tage.append(morgen)
    tage.sort()
    return tage


def pdf_herunterladen(url: str) -> bytes:
    anfrage = urllib.request.Request(
        url,
        headers={'User-Agent': 'Mozilla/5.0 (Familien-Dashboard Vertretungsscan)'},
    )
    with urllib.request.urlopen(anfrage, timeout=30) as antwort:
        return antwort.read()


def _pdf_leser(pfad: Path):
    try:
        from pypdf import PdfReader
    except ImportError as fehler:
        raise ValueError(
            'Zum Lesen des PDFs wird pypdf benötigt: python3 -m pip install --break-system-packages pypdf'
        ) from fehler
    return PdfReader(str(pfad))


def pdf_text(pfad: Path) -> str:
    leser = _pdf_leser(pfad)
    return '\n'.join((seite.extract_text() or '') for seite in leser.pages)


def text_broecken(pfad: Path) -> list[dict]:
    """Textstücke mit Position, damit Durchstreichungen zugeordnet werden können."""
    leser = _pdf_leser(pfad)
    broecken: list[dict] = []

    def besucher(text, cm, tm, font, groesse):
        if not text.strip():
            return
        broecken.append({
            'text': text,
            'x': cm[0] * tm[4] + cm[2] * tm[5] + cm[4],
            'y': cm[1] * tm[4] + cm[3] * tm[5] + cm[5],
        })

    for seitennummer, seite in enumerate(leser.pages):
        vorher = len(broecken)
        seite.extract_text(visitor_text=besucher)
        for broecke in broecken[vorher:]:
            broecke['seite'] = seitennummer
    return broecken


def horizontale_striche(pfad: Path) -> list[dict]:
    """Gezeichnete horizontale Linien – dazu gehören auch Durchstreichungen."""
    from pypdf.generic import ContentStream

    leser = _pdf_leser(pfad)
    striche: list[dict] = []

    for seitennummer, seite in enumerate(leser.pages):
        inhalt = seite.get_contents()
        if inhalt is None:
            continue
        ablaeufe = ContentStream(inhalt, leser)
        cm = [1, 0, 0, 1, 0, 0]
        stapel: list[list[float]] = []
        pfad: list[tuple[tuple[float, float], tuple[float, float]]] = []
        aktuell = None

        def transformieren(punkt):
            x, y = punkt
            return (cm[0] * x + cm[2] * y + cm[4], cm[1] * x + cm[3] * y + cm[5])

        for operand, operator in ablaeufe.operations:
            name = operator.decode('latin-1')
            if name == 'q':
                stapel.append(cm[:])
            elif name == 'Q':
                cm = stapel.pop() if stapel else cm
            elif name == 'cm':
                cm = [float(wert) for wert in operand]
            elif name == 'm':
                aktuell = transformieren([float(wert) for wert in operand])
            elif name == 'l':
                naechster = transformieren([float(wert) for wert in operand])
                if aktuell is not None:
                    pfad.append((aktuell, naechster))
                aktuell = naechster
            elif name == 'h':
                if aktuell is not None and pfad:
                    pfad.append((aktuell, pfad[0][0]))
                aktuell = None
            elif name == 'S':
                for (x1, y1), (x2, y2) in pfad:
                    if abs(y1 - y2) < 0.8 and abs(x2 - x1) >= 3:
                        striche.append({
                            'seite': seitennummer,
                            'x1': min(x1, x2),
                            'x2': max(x1, x2),
                            'y': (y1 + y2) / 2,
                        })
                pfad = []
                aktuell = None
            elif name in ('f', 'f*', 'B', 'B*', 'b', 'b*', 'n'):
                pfad = []
                aktuell = None

    return striche


def durchgestrichene_zeilen(pfad: Path, klasse: str, zeilen: list[dict]) -> set[int]:
    """1-basierte Nummern der Klassen-Zeilen, deren Fach/dessen neuer Teil durchgestrichen ist."""
    broecken = text_broecken(pfad)
    striche = horizontale_striche(pfad)

    gruppen: list[dict] = []
    for broecke in sorted(broecken, key=lambda b: (b['seite'], -b['y'], b['x'])):
        for gruppe in gruppen:
            if gruppe['seite'] == broecke['seite'] and abs(gruppe['y'] - broecke['y']) <= 2.0:
                gruppe['broecken'].append(broecke)
                break
        else:
            gruppen.append({
                'seite': broecke['seite'],
                'y': broecke['y'],
                'broecken': [broecke],
            })

    klassen_gruppen = []
    for gruppe in gruppen:
        sortiert = sorted(gruppe['broecken'], key=lambda b: b['x'])
        inhalt = ''.join(b['text'] for b in sortiert).replace('\u00a0', ' ').replace(' ', '')
        treffer = re.match(r'^(?P<klasse>[^\s\d]+)\d', inhalt, re.I)
        if treffer and klasse_passt(treffer.group('klasse'), klasse):
            gruppe['broecken'] = sortiert
            klassen_gruppen.append(gruppe)

    markiert: set[int] = set()
    for nummer, zeile in enumerate(zeilen, 1):
        if nummer > len(klassen_gruppen):
            break
        chunks = klassen_gruppen[nummer - 1]['broecken']
        ziel = zeile['fach'].replace(' ', '').replace('\u00a0', '')
        fach_broecken = []
        for anfang in range(len(chunks)):
            for ende in range(anfang + 1, len(chunks) + 1):
                kandidat = ''.join(b['text'] for b in chunks[anfang:ende]).replace(' ', '').replace('\u00a0', '')
                if kandidat == ziel:
                    fach_broecken = chunks[anfang:ende]
                    break
            if fach_broecken:
                break
        if not fach_broecken:
            continue

        if '→' in zeile['fach']:
            pfeil = next((b for b in fach_broecken if '→' in b['text']), fach_broecken[0])
            start = pfeil['x']
        else:
            start = fach_broecken[0]['x']
        nachfolger = next((b for b in chunks if b['x'] > fach_broecken[-1]['x'] + 1), None)
        ende = nachfolger['x'] if nachfolger else start + 60
        basic = fach_broecken[0]['y']

        for strich in striche:
            mitte = (strich['x1'] + strich['x2']) / 2
            if (strich['seite'] == klassen_gruppen[nummer - 1]['seite']
                    and basic + 0.5 <= strich['y'] <= basic + 5
                    and start + 1 <= mitte <= ende + 2):
                markiert.add(nummer)
                break

    return markiert


def datum_aus_text(text: str, jahr: int) -> tuple[dt.date | None, str | None]:
    treffer = re.search(
        r'Stundenplanänderungen\s+(\d{1,2})\.(\d{1,2})\.\s*/?\s*([A-Za-zÄÖÜäöüß]+)',
        text,
        re.I,
    )
    if not treffer:
        return None, None
    wochentag = treffer.group(3).lower()
    if wochentag not in WOCHENTAGE:
        return None, wochentag
    try:
        return dt.date(jahr, int(treffer.group(2)), int(treffer.group(1))), wochentag
    except ValueError:
        return None, wochentag


def klasse_passt(gefundene_klasse: str, gesuchte_klasse: str) -> bool:
    """Prüft, ob eine PDF-Klassenbezeichnung zur gesuchten Klasse gehört.

    Akzeptiert exakte Treffer sowie kombinierte Klassen wie "5ab", "5a/b"
    oder "5a,5b", wenn die gesuchte Klasse darin enthalten ist.
    """
    gefunden = gefundene_klasse.strip().lower()
    gesucht = gesuchte_klasse.strip().lower()
    if not gefunden or not gesucht:
        return False
    if gefunden == gesucht:
        return True
    teile = [teil.strip() for teil in re.split(r'[/,;+&\s]+', gefunden) if teil.strip()]
    if len(teile) > 1:
        m_num = re.match(r'^(\d+)\s*', gefunden)
        prefix = m_num.group(1) if m_num else ''
        norm = []
        for teil in teile:
            if re.fullmatch(r'[a-zäöüß]+', teil) and prefix:
                norm.append(prefix + teil)
            else:
                norm.append(teil)
        if gesucht in norm:
            return True
        return any(klasse_passt(teil, gesucht) for teil in norm if teil != gefunden)
    m_gesucht = re.match(r'^(\d+)\s*([a-zäöüß]+)$', gesucht)
    m_gefunden = re.match(r'^(\d+)\s*([a-zäöüß]+)$', gefunden)
    if m_gesucht and m_gefunden and m_gesucht.group(1) == m_gefunden.group(1):
        return set(m_gesucht.group(2)).issubset(set(m_gefunden.group(2)))
    return False


def zeilen_lesen(text: str, klasse: str) -> list[dict]:
    """Nur die Zeilen der gewünschten Klasse aus dem PDF-Text herausfiltern."""
    muster = re.compile(
        r'^(?P<klasse>\S+)\s+(?P<stunden>\d+(?:\s*[–-]\s*\d+)?)\s+'
        r'(?P<fach>\S+)\s+(?P<raum>\S+)(?:\s+(?P<text>.+))?$'
    )
    zeilen: list[dict] = []
    for roh in text.splitlines():
        treffer = muster.match(roh.strip())
        if treffer and klasse_passt(treffer.group('klasse'), klasse):
            zeilen.append(treffer.groupdict())
    return zeilen


def stunden_nummern(feld: str) -> list[int]:
    bereich = re.match(r'^(\d+)\s*[–-]\s*(\d+)$', feld.strip())
    if bereich:
        return list(range(int(bereich.group(1)), int(bereich.group(2)) + 1))
    if feld.strip().isdigit():
        return [int(feld.strip())]
    return []


def fachname(kuerzel: str) -> str:
    return FACHNAMEN.get(kuerzel.strip().upper(), kuerzel.strip())


def aenderungen_bauen(
    zeilen: list[dict],
    datum: dt.date,
    klasse: str,
    person: str,
    durchgestrichen: set[int] | None = None,
) -> list[dict]:
    eintraege: list[dict] = []
    markiert = durchgestrichen or set()
    for nummer, zeile in enumerate(zeilen, 1):
        stunden = stunden_nummern(zeile['stunden'])
        stunden = [stunde for stunde in stunden if stunde in STUNDENZEITEN]
        if not stunden:
            continue

        altes_fach, neues_fach = (
            (teil.strip() for teil in zeile['fach'].split('→', 1))
            if '→' in zeile['fach']
            else ('', zeile['fach'].strip())
        )
        alter_raum, neuer_raum = (
            (teil.strip() for teil in zeile['raum'].split('→', 1))
            if '→' in zeile['raum']
            else ('', zeile['raum'].strip())
        )

        text = re.sub(r'\s*,\s*', ', ', (zeile.get('text') or '').strip())
        text = re.sub(r'(\d+)\.Std\.?', r'\1. Stunde', text, flags=re.I)
        entfaellt = bool(re.search(r'entfällt|fällt aus', text, re.I)) or nummer in markiert
        if re.search(r'entfällt|fällt aus', text, re.I):
            text = re.sub(r'^entfällt\s*,?\s*', '', text, flags=re.I).strip()
        if nummer in markiert:
            text = f'{text} · durchgestrichen' if text else 'im PDF durchgestrichen'

        titel = fachname(neues_fach) + (' entfällt' if entfaellt else '')
        aenderungen: list[dict] = []
        if entfaellt:
            # Der alte Wert kommt aus dem Stundenplan und wird erst in der App ergänzt.
            aenderungen.append({'feld': 'Fach', 'alt': '', 'neu': '', 'entfaellt': True})
        else:
            if altes_fach:
                aenderungen.append({
                    'feld': 'Fach',
                    'alt': fachname(altes_fach),
                    'neu': fachname(neues_fach),
                })
            if alter_raum and neuer_raum != '---':
                aenderungen.append({'feld': 'Raum', 'alt': alter_raum, 'neu': neuer_raum})
            elif neuer_raum != '---' and not alter_raum:
                aenderungen.append({'feld': 'Raum', 'alt': '', 'neu': neuer_raum})

        # Bei Stundenbereichen (z. B. 5-6) pro Stunde einen eigenen Eintrag erzeugen,
        # damit jede Stundenplan-Stunde einzeln zugeordnet/ersetzt werden kann.
        for stunde in stunden:
            eintraege.append({
                'id': f'v-{datum.isoformat()}-{klasse}-{nummer}-{stunde}',
                'person': person,
                'source': 'substitution',
                'date': datum.isoformat(),
                'startTime': STUNDENZEITEN[stunde][0],
                'endTime': STUNDENZEITEN[stunde][1],
                'title': titel,
                'details': text,
                'hinweis': text,
                'changes': aenderungen,
                'isSubstitution': True,
                'stunde': stunde,
            })

    return eintraege


def zeitpunkt_lesen(wert: str | None) -> dt.datetime | None:
    if not wert:
        return None
    try:
        zeit = dt.datetime.fromisoformat(wert)
    except (TypeError, ValueError):
        return None
    return zeit if zeit.tzinfo else zeit.astimezone()


def pdf_relativer_pfad(datum: str, name: str, args=None) -> str:
    """Webpfad zur gespeicherten PDF-Datei (relativ zum Projektordner)."""
    ordner = Path(getattr(args, 'pdf_ordner', 'downloads'))
    grund = Path(__file__).resolve().parent.parent
    if args is not None:
        try:
            ordner = ordner.resolve().relative_to(grund.resolve())
        except (ValueError, OSError):
            ordner = Path('downloads')
    return (ordner / f'{datum}_{name}').as_posix()


def daten_laden(ziel: Path) -> dict:
    """Vorhandene Auswertung lesen und auf das Sammel-Format umstellen."""
    daten: dict = {'entries': [], 'meta': {}}
    if ziel.exists():
        try:
            gelesen = json.loads(ziel.read_text(encoding='utf-8'))
            if isinstance(gelesen, dict):
                daten = gelesen
        except (OSError, ValueError):
            pass
    if not isinstance(daten.get('entries'), list):
        daten['entries'] = []
    meta = daten.setdefault('meta', {})
    if not isinstance(meta.get('pdfs'), dict):
        pdfs: dict = {}
        datum = meta.get('datum')
        if datum:
            pdfs[datum] = {
                schluessel: meta.get(schluessel)
                for schluessel in ('pdf', 'url', 'heruntergeladen', 'warnungen')
                if meta.get(schluessel) is not None
            }
        meta['pdfs'] = pdfs
    for datum, info in meta.get('pdfs', {}).items():
        if isinstance(info, dict) and info.get('pdf') and not info.get('datei'):
            info['datei'] = pdf_relativer_pfad(datum, info['pdf'])
    if 'überschrieben' in str(meta.get('hinweis', '')):
        meta['hinweis'] = 'Vertretungen aus den geladenen PDFs; Einträge werden ergänzt und sieben Tage behalten.'
    if not isinstance(meta.get('versuche'), dict):
        meta['versuche'] = {}
    return daten


def daten_speichern(ziel: Path, daten: dict) -> None:
    daten['entries'].sort(key=lambda eintrag: (
        eintrag.get('date', ''), eintrag.get('startTime', ''), eintrag.get('id', '')
    ))
    ziel.parent.mkdir(parents=True, exist_ok=True)
    ziel.write_text(json.dumps(daten, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def pdf_verarbeiten(auswahl: dict, args) -> tuple[list[dict], list[str], Path]:
    """Ein gefundenes PDF speichern und für die Klasse auswerten."""
    pdfordner = Path(args.pdf_ordner)
    pdfordner.mkdir(parents=True, exist_ok=True)
    dateiname = f'{auswahl["datum"].isoformat()}_{auswahl["name"]}'
    pdfpfad = pdfordner / dateiname
    pdfpfad.write_bytes(pdf_herunterladen(auswahl['url']))

    warnungen: list[str] = []
    text = pdf_text(pdfpfad)
    text_datum, text_wochentag = datum_aus_text(text, auswahl['datum'].year)
    if text_datum and text_datum != auswahl['datum']:
        warnungen.append(
            f'Datum im PDF ({text_datum.strftime("%d.%m.%Y")}) weicht vom Dateinamen '
            f'({auswahl["datum"].strftime("%d.%m.%Y")}) ab.'
        )
    if text_wochentag and text_wochentag != wochentag_name(auswahl['datum']):
        warnungen.append(
            f'Wochentag im PDF („{text_wochentag}“) passt nicht zum '
            f'{auswahl["datum"].strftime("%d.%m.%Y")}.'
        )

    zeilen = zeilen_lesen(text, args.klasse)
    markiert = durchgestrichene_zeilen(pdfpfad, args.klasse, zeilen)
    eintraege = aenderungen_bauen(zeilen, auswahl['datum'], args.klasse, args.person, markiert)
    return eintraege, warnungen, pdfpfad


def ergaenzen(daten: dict, auswahl: dict, eintraege: list[dict], warnungen: list[str], args, heute: dt.date) -> None:
    """Ein ausgewertetes PDF in die Sammeldatei übernehmen."""
    meta = daten.setdefault('meta', {})
    meta.update({
        'klasse': args.klasse,
        'person': args.person,
        'seite': args.seite,
        'hinweis': 'Vertretungen aus den geladenen PDFs; Einträge werden ergänzt und sieben Tage behalten.',
    })
    pdfs = meta.setdefault('pdfs', {})
    datum = auswahl['datum'].isoformat()
    pdfs[datum] = {
        'pdf': auswahl['name'],
        'datei': pdf_relativer_pfad(datum, auswahl['name'], args),
        'url': auswahl['url'],
        'heruntergeladen': dt.datetime.now().astimezone().replace(microsecond=0).isoformat(),
        'warnungen': warnungen,
        'eintraege': len(eintraege),
    }
    meta.setdefault('versuche', {}).pop(datum, None)

    daten['entries'] = [
        eintrag for eintrag in daten.get('entries', []) if eintrag.get('date') != datum
    ] + eintraege

    grenze = (heute - dt.timedelta(days=AUFBEWAHRUNG_TAGE)).isoformat()
    daten['entries'] = [
        eintrag for eintrag in daten.get('entries', []) if eintrag.get('date', '') >= grenze
    ]
    for alt in [tag for tag in pdfs if tag < grenze]:
        del pdfs[alt]
    for alt in [tag for tag in meta['versuche'] if tag < grenze]:
        del meta['versuche'][alt]

    meta['datum'] = max(pdfs) if pdfs else ''
    meta['warnungen'] = [
        f'{tag}: {warnung}' for tag in sorted(pdfs) for warnung in pdfs[tag].get('warnungen', [])
    ]


def pdfs_aufraeumen(pdfordner: Path, heute: dt.date) -> None:
    """Alte PDFs löschen – die letzten sieben Tage bleiben liegen."""
    grenze = heute - dt.timedelta(days=AUFBEWAHRUNG_TAGE)
    if not pdfordner.exists():
        return
    for pfad in pdfordner.glob('*.pdf'):
        datum, _ = datum_aus_name(pfad.name, heute)
        if datum and datum < grenze:
            pfad.unlink()


def auto_main(args) -> int:
    """Fehlende Pläne der relevanten Tage suchen und den heutigen Plan aktuell halten."""
    heute = dt.date.fromisoformat(args.datum) if args.datum else dt.date.today()
    ziel = Path(args.ausgabe)
    daten = daten_laden(ziel)
    # Normalisierung (Dateipfad, Hinweis) auch dann dauerhaft machen, wenn nichts geladen wird.
    daten_speichern(ziel, daten)
    meta = daten['meta']
    pdfs = meta.setdefault('pdfs', {})

    abend = bool(getattr(args, 'abend', False))
    tage = relevante_daten(heute, abend)
    if not tage:
        print('Keine PDF-Suche nötig – Wochenende bzw. Freitagabend.')
        return 0

    jetzt = dt.datetime.now().astimezone()
    versuche = meta.setdefault('versuche', {})
    erzwingen = bool(getattr(args, 'force', False))
    pause = ABRUF_PAUSE_MINUTEN * 60
    pruefen: list[dt.date] = []
    for tag in tage:
        schluessel = tag.isoformat()
        info = pdfs.get(schluessel)
        if info:
            # Schon geladene Pläne werden nur am selben Tag erneut gelesen
            # (der Plan kann sich im Laufe des Tages ändern) oder wenn der
            # Aktualisieren-Knopf es ausdrücklich erzwingt.
            if not erzwingen and tag != heute:
                continue
            letzter = zeitpunkt_lesen(info.get('heruntergeladen'))
            if not erzwingen and letzter is not None and (jetzt - letzter).total_seconds() < pause:
                continue
            pruefen.append(tag)
        else:
            letzter = zeitpunkt_lesen(versuche.get(schluessel))
            if not erzwingen and letzter is not None and (jetzt - letzter).total_seconds() < pause:
                continue
            pruefen.append(tag)

    if not pruefen:
        print(f'PDFs für {", ".join(tag.strftime("%d.%m.%Y") for tag in tage)} sind aktuell.')
        return 0

    print(f'Prüfe Vertretungs-PDFs für: {", ".join(tag.strftime("%d.%m.%Y") for tag in pruefen)}.')

    try:
        links = pdf_links(hole_html(args.seite), args.seite)
    except Exception as fehler:
        print(f'Vertretungsplan-Seite nicht erreichbar: {fehler}', file=sys.stderr)
        return 1

    for tag in pruefen:
        auswahl = pdf_fuer_datum(links, tag)
        if not auswahl:
            if tag.isoformat() in pdfs:
                print(f'PDF für {tag.strftime("%d.%m.%Y")} ist auf der Seite nicht mehr verlinkt – bisheriger Stand bleibt.')
            else:
                versuche[tag.isoformat()] = jetzt.isoformat()
                print(f'Noch kein Vertretungs-PDF für {tag.strftime("%d.%m.%Y")} gefunden.')
            continue
        eintraege, warnungen, pdfpfad = pdf_verarbeiten(auswahl, args)
        ergaenzen(daten, auswahl, eintraege, warnungen, args, heute)
        print(f'PDF für {tag.strftime("%d.%m.%Y")} geladen: {auswahl["name"]} → {pdfpfad}')
        print(f'{args.klasse}-Einträge: {len(eintraege)} (gesammelt: {len(daten["entries"])})')

    daten_speichern(ziel, daten)
    pdfs_aufraeumen(Path(args.pdf_ordner), heute)
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description='Vertretungsplan für das Familien-Dashboard aktualisieren')
    parser.add_argument('--seite', default=SEITE, help='URL der Vertretungsplan-Seite')
    parser.add_argument('--datum', help='Stichtag im Format JJJJ-MM-DD (standardmäßig heute)')
    parser.add_argument('--ausgabe', default='data/vertretungen.json', help='Zieldatei mit den Vertretungen')
    parser.add_argument('--pdf-ordner', default='downloads', help='Ordner für die heruntergeladenen PDFs')
    parser.add_argument('--klasse', default=KLASSE, help='Klasse, deren Zeilen übernommen werden')
    parser.add_argument('--person', default=PERSON, help='Person, der die Klasse zugeordnet ist')
    parser.add_argument('--auto', action='store_true', help='Nur fehlende Pläne der relevanten Tage suchen')
    parser.add_argument('--abend', action='store_true',
                        help='Abendprüfung: Freitag auslassen, stattdessen sonntags den Montag holen')
    parser.add_argument('--force', action='store_true', help='Auch nach einem kürzlichen Fehlversuch erneut suchen')
    args = parser.parse_args()

    if not args.seite or not args.klasse:
        print('Vertretungsplan-Konfiguration fehlt: Adresse und Klasse aus konfiguration/quellen/vertretungen.json lesen.', file=sys.stderr)
        return 2

    if args.auto:
        return auto_main(args)

    heute = dt.date.fromisoformat(args.datum) if args.datum else dt.date.today()
    html_text = hole_html(args.seite)
    links = pdf_links(html_text, args.seite)
    auswahl, warnungen = pdf_auswaehlen(links, heute)
    eintraege, text_warnungen, pdfpfad = pdf_verarbeiten(auswahl, args)
    warnungen.extend(text_warnungen)

    ziel = Path(args.ausgabe)
    daten = daten_laden(ziel)
    ergaenzen(daten, auswahl, eintraege, warnungen, args, heute)
    daten_speichern(ziel, daten)
    pdfs_aufraeumen(Path(args.pdf_ordner), heute)

    print(f'Vertretungsplan verarbeitet: {auswahl["name"]}')
    print(f'Datum: {auswahl["datum"].strftime("%d.%m.%Y")} ({wochentag_name(auswahl["datum"]).capitalize()})')
    print(f'PDF gespeichert: {pdfpfad}')
    print(f'{args.klasse}-Einträge: {len(eintraege)} → {ziel} (gesammelt: {len(daten["entries"])})')
    print(f'Davon durchgestrichen erkannt: '
          f'{sum(1 for eintrag in eintraege if "durchgestrichen" in eintrag.get("details", ""))}')
    for eintrag in eintraege:
        diff = ', '.join(
            f'{a["feld"]}: {a["alt"]} → {a["neu"]}' if a['neu']
            else f'{a["feld"]}: {a["alt"]} entfällt' if a['alt']
            else f'{a["feld"]} entfällt'
            for a in eintrag['changes']
        )
        zusatz = ' · '.join(teil for teil in (diff, eintrag['hinweis']) if teil)
        print(f'  {eintrag["startTime"]}–{eintrag["endTime"]} {eintrag["title"]} · {zusatz}')
    if warnungen:
        print('WARNUNGEN:')
        for warnung in warnungen:
            print(f'  ⚠ {warnung}')
    elif not eintraege:
        print('Keine Einträge für die Klasse – der Stundenplan bleibt unverändert.')

    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as fehler:
        print(f'Fehler beim Vertretungsscan: {fehler}', file=sys.stderr)
        sys.exit(1)
