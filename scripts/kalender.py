#!/usr/bin/env python3
"""Google-Kalender als ICS laden und für das Dashboard aufbereiten.

Die geheime ICS-Adresse kommt nicht ins Repository, sondern in eine lokale
.env-Datei (siehe .env.example). Der Import schreibt data/kalender.json neu.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import namen
import os
import re
import sys
import urllib.request
from pathlib import Path
from zoneinfo import ZoneInfo

BERLIN = ZoneInfo('Europe/Berlin')
PERSONEN = namen.namen() + ['Alle']
STATUS_ANFAENGE = (
    'fällt aus', 'fallen aus', 'entfällt', 'abgesagt', 'doch nicht',
    'verschoben', 'nicht statt', 'nicht',
)
ENTFALL_WORTER = (
    'entfällt', 'fällt aus', 'fallen aus', 'abgesagt', 'ausgefallen',
    'doch nicht', 'nicht statt',
)
STANDARD_ALIASE = {
    **namen.aliases(),
    'alle kinder': 'Alle', 'die kinder': 'Alle',
}
WOCHENTAGE = {'MO': 0, 'DI': 1, 'MI': 2, 'DO': 3, 'FR': 4, 'SA': 5, 'SO': 6}
MAX_WIEDERHOLUNGEN = 2000

QUELLEN = {
    'familie': {
        'env': 'KALENDER_ICS_URL',
        'ausgabe': 'data/kalender.json',
        'label': 'Familienkalender',
        'detailsQuelle': 'Google Kalender',
    },
    'schule': {
        'env': 'SCHULKALENDER_ICS_URL',
        'ausgabe': 'data/schulkalender.json',
        'label': 'Schulkalender',
        'detailsQuelle': 'itslearning',
        'person': namen.person_fuer('schule'),
        # itslearning schreibt den Klassennamen vor jeden Termin – das ist auf der Karte nur Rauschen.
        'titelPrefix': r'^Klassenkalender[^:]*:\s*',
    },
    'p1': {
        'env': 'PERSON1_KALENDER_ICS_URL',
        'ausgabe': 'data/kalender1.json',
        'label': 'Persönlicher Kalender 1',
        'detailsQuelle': 'Google Kalender',
        'person': namen.person_fuer('kalender1'),
    },
    'arbeit': {
        'env': 'ARBEIT_KALENDER_ICS_URL',
        'ausgabe': 'data/arbeit.json',
        'label': 'Arbeitskalender',
        'detailsQuelle': 'Outlook Kalender',
        'person': namen.person_fuer('kalender1'),
    },
}


def dotenv_werte(pfad: Path) -> dict[str, str]:
    """Einfache KEY=VALUE-Datei ohne zusätzliche Abhängigkeit einlesen."""
    werte: dict[str, str] = {}
    if not pfad.exists():
        return werte
    for zeile in pfad.read_text(encoding='utf-8').splitlines():
        zeile = zeile.strip()
        if not zeile or zeile.startswith('#') or '=' not in zeile:
            continue
        schluessel, wert = zeile.split('=', 1)
        werte[schluessel.strip()] = wert.strip().strip('"').strip("'")
    return werte


def zeilen_entfalten(text: str) -> list[str]:
    """ICS-Fortsetzungszeilen (beginnend mit Leerzeichen/Tab) zusammenfügen."""
    ergebnis: list[str] = []
    for zeile in text.replace('\r\n', '\n').replace('\r', '\n').split('\n'):
        if zeile.startswith((' ', '\t')) and ergebnis:
            ergebnis[-1] += zeile[1:]
        elif zeile:
            ergebnis.append(zeile)
    return ergebnis


def property_lesen(zeile: str) -> tuple[str, dict[str, str], str]:
    kopf, trenner, wert = zeile.partition(':')
    if not trenner:
        return '', {}, ''
    teile = kopf.split(';')
    name = teile[0].strip().upper()
    parameter: dict[str, str] = {}
    for teil in teile[1:]:
        if '=' in teil:
            schluessel, parameterwert = teil.split('=', 1)
            parameter[schluessel.strip().upper()] = parameterwert.strip().strip('"')
    return name, parameter, wert


def text_dekodieren(wert: str) -> str:
    return re.sub(
        r'\\([nN,;\\])',
        lambda treffer: '\n' if treffer.group(1).lower() == 'n' else treffer.group(1),
        wert,
    )


def zeitpunkt_lesen(wert: str, parameter: dict[str, str] | None = None) -> dt.datetime:
    wert = wert.strip()
    parameter = parameter or {}
    if parameter.get('VALUE', '').upper() == 'DATE' or re.fullmatch(r'\d{8}', wert):
        return dt.datetime.strptime(wert, '%Y%m%d').replace(tzinfo=BERLIN)

    zulu = wert.endswith('Z')
    if zulu:
        wert = wert[:-1]
    format_pair = next((fmt for fmt in ('%Y%m%dT%H%M%S', '%Y%m%dT%H%M') if _passt(wert, fmt)), None)
    if not format_pair:
        raise ValueError(f'Unbekanntes Datumsformat: {wert}')
    zeit = dt.datetime.strptime(wert, format_pair)
    if zulu:
        zeit = zeit.replace(tzinfo=dt.timezone.utc)
    else:
        zone = parameter.get('TZID')
        try:
            zeit = zeit.replace(tzinfo=ZoneInfo(zone) if zone else BERLIN)
        except Exception:
            zeit = zeit.replace(tzinfo=BERLIN)
    return zeit.astimezone(BERLIN)


def _passt(wert: str, format_muster: str) -> bool:
    try:
        dt.datetime.strptime(wert, format_muster)
        return True
    except ValueError:
        return False


def regel_lesen(wert: str) -> dict[str, str]:
    regel: dict[str, str] = {}
    for paar in wert.split(';'):
        if '=' in paar:
            schluessel, regelwert = paar.split('=', 1)
            schluessel = schluessel.strip().upper()
            regel[schluessel] = regelwert.strip().upper() if schluessel in ('FREQ', 'BYDAY') else regelwert.strip()
    if regel.get('UNTIL'):
        try:
            regel['_BIS'] = zeitpunkt_lesen(regel['UNTIL']).date().isoformat()
        except ValueError:
            regel.pop('_BIS', None)
    return regel


def wochentage_aus_regel(regel: dict[str, str]) -> list[int]:
    tage: list[int] = []
    for eintrag in regel.get('BYDAY', '').split(','):
        if len(eintrag) >= 2 and eintrag[-2:] in WOCHENTAGE:
            tag = WOCHENTAGE[eintrag[-2:]]
            if tag not in tage:
                tage.append(tag)
    return tage


def ganze_zahlen(wert: str) -> list[int]:
    ergebnis: list[int] = []
    for teil in wert.split(','):
        try:
            ergebnis.append(int(teil))
        except ValueError:
            pass
    return ergebnis


def serie_daten(
    start: dt.datetime,
    regel: dict[str, str],
    exdates: set[dt.date],
    rdates: set[dt.date],
    von: dt.date,
    bis: dt.date,
) -> list[dt.date]:
    """Termine einer RRULE im gewünschten Zeitfenster aufzählen."""
    anfang = start.date()
    if not regel:
        daten = [anfang]
    else:
        freq = regel.get('FREQ', 'DAILY')
        intervall = max(1, int(regel.get('INTERVAL', '1') or 1))
        anzahl = int(regel['COUNT']) if regel.get('COUNT', '').isdigit() else None
        bis_regel = dt.date.fromisoformat(regel['_BIS']) if regel.get('_BIS') else None
        wochentage = wochentage_aus_regel(regel)
        monate = ganze_zahlen(regel.get('BYMONTH', ''))
        monatstage = ganze_zahlen(regel.get('BYMONTHDAY', ''))
        daten = []

        def annehmen(tag: dt.date) -> bool:
            # COUNT zählt ab DTSTART, auch wenn die ersten Termine außerhalb
            # des Anzeigefensters liegen. Das Fenster wird erst am Ende geprüft.
            if tag < anfang:
                return False
            if bis_regel and tag > bis_regel:
                return False
            if monate and tag.month not in monate:
                return False
            if wochentage and tag.weekday() not in wochentage:
                return False
            return True

        if freq == 'DAILY':
            schritt = dt.timedelta(days=intervall)
            tag = anfang
            for _ in range(MAX_WIEDERHOLUNGEN):
                if bis_regel and tag > bis_regel:
                    break
                if tag > bis and anzahl is None:
                    break
                if annehmen(tag):
                    daten.append(tag)
                    if anzahl and len(daten) >= anzahl:
                        break
                tag += schritt
        elif freq == 'WEEKLY':
            tage = wochentage or [anfang.weekday()]
            montag = anfang - dt.timedelta(days=anfang.weekday())
            for index in range(MAX_WIEDERHOLUNGEN):
                basis = montag + dt.timedelta(weeks=index * intervall)
                if bis_regel and basis > bis_regel:
                    break
                if basis > bis and anzahl is None:
                    break
                for wochentag in sorted(tage):
                    tag = basis + dt.timedelta(days=wochentag)
                    if annehmen(tag):
                        daten.append(tag)
                        if anzahl and len(daten) >= anzahl:
                            break
                if anzahl and len(daten) >= anzahl:
                    break
        elif freq == 'MONTHLY':
            for index in range(MAX_WIEDERHOLUNGEN):
                monat = anfang.month - 1 + index * intervall
                jahr = anfang.year + monat // 12
                monat = monat % 12 + 1
                if bis_regel and dt.date(jahr, monat, 1) > bis_regel:
                    break
                if dt.date(jahr, monat, 1) > bis and anzahl is None:
                    break
                for tag_nummer in (monatstage or [anfang.day]):
                    try:
                        tag = dt.date(jahr, monat, tag_nummer)
                    except ValueError:
                        continue
                    if annehmen(tag):
                        daten.append(tag)
                        if anzahl and len(daten) >= anzahl:
                            break
                if anzahl and len(daten) >= anzahl:
                    break
        elif freq == 'YEARLY':
            for index in range(MAX_WIEDERHOLUNGEN):
                jahr = anfang.year + index * intervall
                if bis_regel and dt.date(jahr, 1, 1) > bis_regel:
                    break
                if jahr > bis.year and anzahl is None:
                    break
                for monat in (monate or [anfang.month]):
                    for tag_nummer in (monatstage or [anfang.day]):
                        try:
                            tag = dt.date(jahr, monat, tag_nummer)
                        except ValueError:
                            continue
                        if annehmen(tag):
                            daten.append(tag)
                            if anzahl and len(daten) >= anzahl:
                                break
                    if anzahl and len(daten) >= anzahl:
                        break
                if anzahl and len(daten) >= anzahl:
                    break
        else:
            daten = [anfang]

    daten.extend(tag for tag in rdates if anfang <= tag <= bis)
    return sorted(tag for tag in set(daten) - exdates if von <= tag <= bis)


def ist_status(teil: str) -> bool:
    """Erkennt Vorwörter wie „Fällt aus“, ohne sie als Person zu lesen."""
    normal = teil.lower().strip().strip(' ?!*-_()[]')
    return any(normal.startswith(wort) for wort in STATUS_ANFAENGE)


def ist_entfall(text: str) -> bool:
    """Erkennt Formulierungen, die einen Termin als ausgefallen markieren."""
    normal = text.lower()
    return any(wort in normal for wort in ENTFALL_WORTER)


def klammern_entfernen(teil: str) -> tuple[str, list[str]]:
    marken: list[str] = []

    def ersetzen(treffer: re.Match) -> str:
        inhalt = treffer.group(1).strip()
        if inhalt:
            marken.append(inhalt)
        return ' '

    return re.sub(r'\[([^\]]*)\]', ersetzen, teil).strip(), marken


def personen_aus_teil(teil: str, aliases: dict[str, str]) -> list[str]:
    """Einen Abschnitt auf bekannte Personen prüfen (mehrere Namen möglich)."""
    bereinigt = teil.strip().strip(' ?!*-_()[]')
    if not bereinigt:
        return []
    teile = [
        name.strip().strip(' ?!*-_()[]')
        for name in re.split(
            r'\s*(?:\+|,|;|/|&|\bu\.?\b|\bund\b|\boder\b)\s*',
            bereinigt,
            flags=re.I,
        )
        if name.strip()
    ]
    erkannt: list[str] = []
    for name in teile:
        zugeordnet = aliases.get(name.lower()) or next(
            (person for person in PERSONEN if person.lower() == name.lower()), None
        )
        if zugeordnet and zugeordnet not in erkannt:
            erkannt.append(zugeordnet)
    erkannt.sort(key=lambda person: PERSONEN.index(person))
    return erkannt


def namen_aus_titel(
    titel: str, aliases: dict[str, str], standard_person: str | None = None
) -> tuple[list[str], str, str, bool]:
    """Personen vor dem Doppelpunkt lesen und Ausfälle erkennen.

    Statuswörter kommen in den Hinweis, nicht in den Titel:
      'Person A: Zahnarzt'               -> Person A, 'Zahnarzt', '', nein
      'Person A + Person B: Treffen'     -> beide, 'Treffen', '', nein
      '[entfällt] Kind 1: Chor'          -> Kind 1, 'Chor', 'entfällt', ja
      'Fällt aus: Kind 2: Schwimmen'     -> Kind 2, 'Schwimmen', 'Fällt aus', ja
      'Ohne Namen: Bäcker'               -> Alle, ganzer Titel, '', nein
    Mit standard_person landen namenlose Termine bei dieser Person (Schulkalender).
    """
    ganz = titel.strip() or 'Ohne Titel'
    teile = [teil.strip() for teil in ganz.split(':')]
    status: list[str] = []
    personen: list[str] = []
    rest_text = ''
    verbraucht = 0

    for index, teil in enumerate(teile):
        bereinigt, marken = klammern_entfernen(teil)
        status.extend(marken)
        if ist_status(bereinigt):
            status.append(bereinigt.strip())
            verbraucht = index + 1
            continue
        personen = personen_aus_teil(bereinigt, aliases)
        if personen:
            # Resttext unverändert übernehmen – Doppelpunkte in Uhrzeiten bleiben erhalten.
            rest_teile = ganz.split(':', index + 1)
            rest_text = rest_teile[index + 1].strip() if len(rest_teile) > index + 1 else ''
            break
        break

    hinweis = ': '.join(teil for teil in status if teil)
    entfallen = ist_entfall(ganz)

    if not personen:
        if standard_person:
            zugeordnet = next((p for p in PERSONEN if p.lower() == standard_person.lower()), None)
            if zugeordnet:
                if status:
                    rest_teile = ganz.split(':', verbraucht)
                    rest_text = rest_teile[verbraucht].strip() if len(rest_teile) > verbraucht else ''
                    return [zugeordnet], rest_text or ganz, hinweis, entfallen
                return [zugeordnet], ganz, '', entfallen
        if status:
            rest_teile = ganz.split(':', verbraucht)
            rest_text = rest_teile[verbraucht].strip() if len(rest_teile) > verbraucht else ''
            return ['Alle'], rest_text or ganz, hinweis, entfallen
        return ['Alle'], ganz, '', entfallen

    return personen, rest_text or ganz, hinweis, entfallen


def tagesbereiche(
    start: dt.datetime, ende: dt.datetime
) -> list[tuple[dt.date, str, str]]:
    """Mehrtägige Termine in einzelne Tageskarten zerlegen (DTEND ist exklusiv)."""
    if ende <= start:
        ende = start + dt.timedelta(hours=1)
    letzter = ende.date()
    if ende.time() == dt.time(0, 0) and letzter > start.date():
        letzter -= dt.timedelta(days=1)
    if letzter < start.date():
        letzter = start.date()

    bereiche: list[tuple[dt.date, str, str]] = []
    tag = start.date()
    while tag <= letzter:
        von = start.strftime('%H:%M') if tag == start.date() else '00:00'
        bis = ende.strftime('%H:%M') if tag == letzter else '23:59'
        if bis <= von:
            bis = '23:59'
        bereiche.append((tag, von, bis))
        tag += dt.timedelta(days=1)
    return bereiche


def ereignisse_lesen(
    text: str,
    von: dt.date,
    bis: dt.date,
    aliases: dict[str, str],
    standard_person: str | None = None,
    details_quelle: str = 'Google Kalender',
    titel_prefix: str | None = None,
) -> tuple[list[dict], list[str]]:
    eintraege: list[dict] = []
    warnungen: list[str] = []
    unbekannte: set[str] = set()
    vergebene_ids: set[str] = set()
    vergebene_schluessel: set[tuple] = set()
    zeilen = zeilen_entfalten(text)

    # 1. Durchlauf: Ausnahme-Termine (RECURRENCE-ID) je UID sammeln.
    # Google markiert eine abgesagte/verschobene Einzelinstanz oft als eigenes
    # VEVENT mit RECURRENCE-ID (Originaldatum) statt als EXDATE in der Serie.
    # Ohne diese Sammlung würde die Master-Serie die alte Instanz trotzdem erzeugen.
    ausnahme_daten: dict[str, set[dt.date]] = {}
    block: list[str] = []
    im_ereignis = False
    for zeile in zeilen + ['END:VCALENDAR']:
        if zeile.upper() == 'BEGIN:VEVENT':
            block = []
            im_ereignis = True
        elif zeile.upper() == 'END:VEVENT':
            if im_ereignis:
                uid, rid = '', None
                for b in block:
                    name, parameter, wert = property_lesen(b)
                    if name == 'UID':
                        uid = wert.strip()
                    elif name == 'RECURRENCE-ID':
                        try:
                            rid = zeitpunkt_lesen(wert, parameter).date()
                        except ValueError:
                            rid = None
                if uid and rid:
                    ausnahme_daten.setdefault(uid, set()).add(rid)
            im_ereignis = False
        elif im_ereignis:
            block.append(zeile)

    # 2. Durchlauf: Einträge erzeugen.
    block = []
    im_ereignis = False
    for zeile in zeilen + ['END:VCALENDAR']:
        if zeile.upper() == 'BEGIN:VEVENT':
            block = []
            im_ereignis = True
        elif zeile.upper() == 'END:VEVENT':
            if im_ereignis:
                eintraege.extend(
                    ereignis_umwandeln(
                        block, von, bis, aliases, vergebene_ids, vergebene_schluessel, unbekannte,
                        standard_person, details_quelle, titel_prefix, ausnahme_daten
                    )
                )
            im_ereignis = False
        elif im_ereignis:
            block.append(zeile)

    for name in sorted(unbekannte):
        warnungen.append(
            f'„{name}“ ist keine bekannte Person – Termin wurde für „Alle“ übernommen.'
        )
    return sortiert(eintraege), warnungen[:10]


def ereignis_umwandeln(
    block: list[str],
    von: dt.date,
    bis: dt.date,
    aliases: dict[str, str],
    vergebene_ids: set[str],
    vergebene_schluessel: set[tuple],
    unbekannte: set[str],
    standard_person: str | None = None,
    details_quelle: str = 'Google Kalender',
    titel_prefix: str | None = None,
    ausnahme_daten: dict[str, set[dt.date]] | None = None,
) -> list[dict]:
    props: list[tuple[str, dict[str, str], str]] = []
    for zeile in block:
        name, parameter, wert = property_lesen(zeile)
        if name:
            props.append((name, parameter, wert))

    def erste(name: str) -> str:
        return next((wert for n, _, wert in props if n == name), '')

    status = erste('STATUS').upper()
    if not erste('DTSTART'):
        return []
    # CANCELLED-Instanzen: keine Karte erzeugen, aber bei Ausnahmen (RECURRENCE-ID)
    # den Originaltermin der Master-Serie blockieren.
    if status == 'CANCELLED':
        return []

    start_parameter = next((p for n, p, _ in props if n == 'DTSTART'), {})
    start = zeitpunkt_lesen(erste('DTSTART'), start_parameter)
    if erste('DTEND'):
        ende_parameter = next((p for n, p, _ in props if n == 'DTEND'), {})
        ende = zeitpunkt_lesen(erste('DTEND'), ende_parameter)
    elif erste('DURATION'):
        ende = start + dauer_lesen(erste('DURATION'))
    else:
        ende = start + dt.timedelta(days=1) if start.hour == 0 and start.minute == 0 else start + dt.timedelta(hours=1)

    regel = regel_lesen(erste('RRULE')) if erste('RRULE') else {}
    exdates: set[dt.date] = set()
    rdates: set[dt.date] = set()
    for name, parameter, wert in props:
        ziel = exdates if name == 'EXDATE' else rdates if name == 'RDATE' else None
        if ziel is None:
            continue
        for einzelwert in wert.split(','):
            try:
                ziel.add(zeitpunkt_lesen(einzelwert, parameter).date())
            except ValueError:
                pass

    uid = erste('UID') or f'{start:%Y%m%d%H%M%S}-{re.sub(r"[^a-z0-9]", "", erste("SUMMARY").lower())[:20]}'
    # Ausnahme-Instanzen (RECURRENCE-ID) ersetzen den Serien-Termin an diesem Datum.
    # Nur beim Master (keine RECURRENCE-ID) anwenden – die Ausnahme selbst
    # muss ggf. am gleichen Tag angezeigt werden.
    hat_recurrence_id = any(n == 'RECURRENCE-ID' for n, _, _ in props)
    if ausnahme_daten and uid in ausnahme_daten and not hat_recurrence_id:
        exdates = set(exdates) | set(ausnahme_daten[uid])

    summare = text_dekodieren(erste('SUMMARY')) or 'Ohne Titel'
    if titel_prefix:
        summare = re.sub(titel_prefix, '', summare, count=1, flags=re.I).strip() or summare
    personen, titel, hinweis, entfallen = namen_aus_titel(summare, aliases, standard_person)
    beschreibung = text_dekodieren(erste('DESCRIPTION')).replace('\n', ' · ').strip()
    ort = text_dekodieren(erste('LOCATION')).strip()
    detailteile = [details_quelle]
    if ort:
        detailteile.append(ort)
    if beschreibung:
        detailteile.append(beschreibung[:240])
    details = ' · '.join(detailteile)

    uid = erste('UID') or f'{start:%Y%m%d%H%M%S}-{re.sub(r"[^a-z0-9]", "", titel.lower())[:20]}'
    basis_id = re.sub(r'[^A-Za-z0-9_-]', '-', uid)[:60]

    ergebnis: list[dict] = []
    dauer_tage = len(tagesbereiche(start, ende))
    for tag in serie_daten(start, regel, exdates, rdates, von, bis):
        for offset in range(dauer_tage):
            aktuell = tag + dt.timedelta(days=offset)
            if aktuell < von or aktuell > bis:
                continue
            uhrzeit_von = start.strftime('%H:%M') if offset == 0 else '00:00'
            uhrzeit_bis = ende.strftime('%H:%M') if offset == dauer_tage - 1 else '23:59'
            if uhrzeit_bis <= uhrzeit_von:
                uhrzeit_bis = '23:59'
            eintrag_id = f'kal-{basis_id}-{aktuell:%Y%m%d}'
            schluessel = (
                aktuell.isoformat(), uhrzeit_von, uhrzeit_bis, titel, tuple(personen)
            )
            if eintrag_id in vergebene_ids or schluessel in vergebene_schluessel:
                continue
            vergebene_ids.add(eintrag_id)
            vergebene_schluessel.add(schluessel)
            ergebnis.append({
                'id': eintrag_id,
                'person': personen[0],
                'personen': personen,
                'source': 'calendar',
                'date': aktuell.isoformat(),
                'startTime': uhrzeit_von,
                'endTime': uhrzeit_bis,
                'title': titel,
                'details': details,
                'hinweis': hinweis,
                'isSubstitution': False,
                'istEntfallen': entfallen,
            })
    return ergebnis


def dauer_lesen(wert: str) -> dt.timedelta:
    treffer = re.fullmatch(r'([+-])?P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?', wert.upper())
    if not treffer:
        return dt.timedelta(hours=1)
    vorzeichen = -1 if treffer.group(1) == '-' else 1
    return vorzeichen * dt.timedelta(
        days=int(treffer.group(2) or 0),
        hours=int(treffer.group(3) or 0),
        minutes=int(treffer.group(4) or 0),
        seconds=int(treffer.group(5) or 0),
    )


def sortiert(eintraege: list[dict]) -> list[dict]:
    return sorted(eintraege, key=lambda eintrag: (
        eintrag['date'], eintrag['startTime'], eintrag['endTime'], eintrag['title']
    ))


def laden(url: str) -> str:
    if url.startswith('webcal://'):
        url = 'https://' + url[len('webcal://'):]
    anfrage = urllib.request.Request(url, headers={'User-Agent': 'Familien-Dashboard/1.0'})
    with urllib.request.urlopen(anfrage, timeout=30) as antwort:
        return antwort.read().decode('utf-8', errors='replace')


def fehler_speichern(ausgabe: Path, label: str, meldung: str) -> None:
    """Fehlgeschlagenen Import sichtbar machen – alte Termine bleiben erhalten."""
    eintraege: list[dict] = []
    if ausgabe.exists():
        try:
            alt = json.loads(ausgabe.read_text(encoding='utf-8'))
            eintraege = alt.get('entries', []) if isinstance(alt, dict) else []
        except (OSError, ValueError):
            pass
    datensatz = {
        'meta': {
            'quelle': label,
            'importiert': dt.datetime.now(BERLIN).replace(microsecond=0).isoformat(),
            'warnungen': [meldung],
        },
        'entries': eintraege,
    }
    ausgabe.parent.mkdir(parents=True, exist_ok=True)
    ausgabe.write_text(json.dumps(datensatz, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def main() -> int:
    parser = argparse.ArgumentParser(description='Google-Kalender (ICS) für das Dashboard importieren')
    parser.add_argument('--kalender', choices=QUELLEN, default='familie',
                        help='familie, schule, p1 oder arbeit')
    parser.add_argument('--url', help='ICS-Adresse überschreiben (sonst aus .env/.env.local)')
    parser.add_argument('--datei', type=Path, help='Lokale ICS-Datei statt URL (zum Testen)')
    parser.add_argument('--alias', action='append', default=[], metavar='NAME=PERSON',
                        help='Namenszuordnung, z. B. Rolle=Person (mehrfach möglich)')
    parser.add_argument('--person', help='Person für Termine ohne Namen (aus konfiguration/quellen/)')
    parser.add_argument('--zurueck', type=int, default=7, help='Tage vor heute (Standard: 7)')
    parser.add_argument('--voraus', type=int, default=90, help='Tage nach heute (Standard: 90)')
    parser.add_argument('--ausgabe', type=Path, help='Ziel-JSON überschreiben')
    args = parser.parse_args()

    quelle = QUELLEN[args.kalender]
    grundverzeichnis = Path(__file__).resolve().parent.parent
    ausgabe = args.ausgabe or (grundverzeichnis / quelle['ausgabe'])
    umgebung = dotenv_werte(grundverzeichnis / '.env.local')
    for schluessel, wert in dotenv_werte(grundverzeichnis / '.env').items():
        umgebung.setdefault(schluessel, wert)
    url = args.url or os.environ.get(quelle['env']) or umgebung.get(quelle['env'], '')

    if not args.datei and not url:
        print(
            f'Keine ICS-Adresse gefunden. Bitte in {grundverzeichnis}/.env.local eintragen:\n'
            f'{quelle["env"]}=https://…/private/basic.ics',
            file=sys.stderr,
        )
        return 2

    aliases = dict(STANDARD_ALIASE)
    alias_aus_env = umgebung.get('KALENDER_ALIASE') or os.environ.get('KALENDER_ALIASE', '')
    args.alias.extend(
        teil.strip() for teil in alias_aus_env.split(',') if teil.strip()
    )
    for eintrag in args.alias:
        if '=' not in eintrag:
            print(f'Ungültiger Alias: {eintrag} (erwartet NAME=PERSON)', file=sys.stderr)
            return 2
        name, person = eintrag.split('=', 1)
        person = next((p for p in PERSONEN if p.lower() == person.strip().lower()), None)
        if not person:
            print(f'Unbekannte Person im Alias: {person}', file=sys.stderr)
            return 2
        aliases[name.strip().lower()] = person

    try:
        text = args.datei.read_text(encoding='utf-8') if args.datei else laden(url)
    except Exception as fehler:
        meldung = f'Kalender konnte nicht geladen werden: {fehler}'
        fehler_speichern(ausgabe, quelle['label'], meldung)
        print(meldung, file=sys.stderr)
        return 1

    heute = dt.datetime.now(BERLIN).date()
    von = heute - dt.timedelta(days=args.zurueck)
    bis = heute + dt.timedelta(days=args.voraus)
    standard_person = args.person or quelle.get('person')
    eintraege, warnungen = ereignisse_lesen(
        text, von, bis, aliases,
        standard_person=standard_person,
        details_quelle=quelle['detailsQuelle'],
        titel_prefix=quelle.get('titelPrefix'),
    )

    datensatz = {
        'meta': {
            'quelle': quelle['label'],
            'importiert': dt.datetime.now(BERLIN).replace(microsecond=0).isoformat(),
            'fensterVon': von.isoformat(),
            'fensterBis': bis.isoformat(),
            'anzahl': len(eintraege),
            'warnungen': warnungen,
        },
        'entries': eintraege,
    }
    ausgabe.parent.mkdir(parents=True, exist_ok=True)
    ausgabe.write_text(json.dumps(datensatz, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

    try:
        ziel = ausgabe.relative_to(grundverzeichnis)
    except ValueError:
        ziel = ausgabe
    print(f'{len(eintraege)} Termine aus {quelle["label"]} nach {ziel} geschrieben.')
    for warnung in warnungen:
        print(f'  Hinweis: {warnung}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
