#!/usr/bin/env python3
"""MNSpro-Stundenplan und Vertretungen für das Dashboard importieren.

Der Zugriff läuft über einen persönlichen Bearer-Token aus `.env.local`; dieser
geheime Wert wird nie in eine JSON-Datei oder ins Repository geschrieben.
Aus der API-Antwort werden konkrete Termine erzeugt, damit sie mit dem
wöchentlichen Stundenplan aus `data/timetables.json` zusammengeführt werden.
Bei Fehlern bleiben die bisherigen Einträge erhalten und eine Warnung steht
in `meta.warnungen`.
"""

from __future__ import annotations

import argparse
import base64
import datetime as dt
import json
import namen
import os
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from contextlib import contextmanager
from pathlib import Path
from zoneinfo import ZoneInfo

try:  # Linux/macOS
    import fcntl
except ImportError:  # Windows
    fcntl = None
try:
    import msvcrt
except ImportError:
    msvcrt = None

from kalender import dotenv_werte

BERLIN = ZoneInfo('Europe/Berlin')
ROOT = Path(__file__).resolve().parents[1]
AUSGABE_STANDARD = ROOT / 'data' / 'mnspro.json'
AUSGABE = AUSGABE_STANDARD
API_BASIS = 'https://api.mnspro.cloud'
CLIENT_ID = '2d546d47-77af-46ff-8762-66073b81771f'
APP_URL = 'https://my.mnspro.cloud'
PERSON = namen.person_fuer('mnspro')

FACH_NAmen = {
    'Eng': 'Englisch',
    'De': 'Deutsch',
    'Ma': 'Mathe',
    'Ma/Fö': 'Mathe Fö',
    'De/Fö': 'Deutsch Fö',
    'Sp': 'Sport 🎒',
    'Mu': 'Musik',
    'Schw': 'Schwimm. 🏊',
    'Su': 'Sachunt.',
    'SU': 'Sachunt.',
    'Sach': 'Sachunt.',
    'Leb': 'Lebenswelt',
    'Ku': 'Kunst',
    'Rel': 'Religion',
}


def env_werte() -> dict[str, str]:
    werte = dotenv_werte(ROOT / '.env.local')
    for schluessel, wert in dotenv_werte(ROOT / '.env').items():
        werte.setdefault(schluessel, wert)
    for schluessel in ('MNSPRO_ACCESS_TOKEN', 'MNSPRO_REFRESH_TOKEN', 'MNSPRO_TENANT_ID',
                       'MNSPRO_ORGANIZATION_ID', 'MNSPRO_USER_ID', 'MNSPRO_SCHULJAHR',
                       'MNSPRO_BENUTZER', 'MNSPRO_PASSWORT'):
        if os.environ.get(schluessel):
            werte[schluessel] = os.environ[schluessel]
    return werte


def token_payload(token: str) -> dict:
    """Nur die unsignierten Nutzdaten lesen – die API prüft die Signatur selbst."""
    teile = token.split('.')
    if len(teile) != 3:
        raise ValueError('Der MNSpro-Token hat nicht drei JWT-Teile.')
    fuellung = '=' * (-len(teile[1]) % 4)
    return json.loads(base64.urlsafe_b64decode(teile[1] + fuellung))


def ablauf_iso(payload: dict) -> str:
    exp = payload.get('exp')
    if not isinstance(exp, (int, float)):
        return ''
    return dt.datetime.fromtimestamp(exp, dt.timezone.utc).replace(microsecond=0).isoformat()


def refresh_token_speichern(token: str) -> None:
    """Rotierte Refresh-Tokens zurück in .env.local schreiben (MSAL dreht sie ggf.)."""
    pfad = ROOT / '.env.local'
    if not pfad.exists():
        return
    zeilen = pfad.read_text(encoding='utf-8').splitlines()
    gefunden = False
    for index, zeile in enumerate(zeilen):
        if zeile.startswith('MNSPRO_REFRESH_TOKEN='):
            zeilen[index] = 'MNSPRO_REFRESH_TOKEN=' + token
            gefunden = True
    if gefunden:
        pfad.write_text('\n'.join(zeilen) + '\n', encoding='utf-8')
        pfad.chmod(0o600)


def access_token_aus_refresh(refresh_token: str, tenant: str) -> tuple[str, str]:
    """Access-Token über den MSAL-Refresh-Token-Flow holen – ohne Client-Secret."""
    url = f'https://login.microsoftonline.com/{tenant or "common"}/oauth2/v2.0/token'
    daten = urllib.parse.urlencode({
        'client_id': CLIENT_ID,
        'grant_type': 'refresh_token',
        'refresh_token': refresh_token,
        'scope': f'{CLIENT_ID}/.default openid profile offline_access',
    }).encode('utf-8')
    # SPA-Refresh-Tokens dürfen laut Microsoft nur mit passendem Origin eingelöst werden.
    anfrage = urllib.request.Request(
        url,
        data=daten,
        headers={
            'Content-Type': 'application/x-www-form-urlencoded',
            'Origin': APP_URL,
            'Referer': APP_URL + '/',
        },
    )
    try:
        with urllib.request.urlopen(anfrage, timeout=40) as antwort:
            antwortdaten = json.loads(antwort.read().decode('utf-8'))
    except urllib.error.HTTPError as fehler:
        text = fehler.read().decode(errors='replace')
        codes: list[str] = []
        try:
            antwort = json.loads(text)
            text = antwort.get('error_description', text)
            codes = [str(code) for code in (antwort.get('error_codes') or [])]
        except ValueError:
            pass
        print(f'MNSpro Refresh-Details: {text}', file=sys.stderr)
        if '700084' in codes:
            raise ValueError('Refresh-Token abgelaufen') from fehler
        raise ValueError('Refresh-Token abgelehnt') from fehler
    token = antwortdaten.get('access_token')
    if not token:
        raise ValueError('Refresh-Antwort enthält kein Access-Token.')
    return token, antwortdaten.get('refresh_token') or refresh_token


def access_token_aus_passwort(benutzer: str, passwort: str, tenant: str) -> tuple[str, str]:
    """Neuen Token über die Schulanmeldung holen, wenn der SPA-Token abgelaufen ist."""
    url = f'https://login.microsoftonline.com/{tenant or "common"}/oauth2/v2.0/token'
    daten = urllib.parse.urlencode({
        'client_id': CLIENT_ID,
        'grant_type': 'password',
        'username': benutzer,
        'password': passwort,
        'scope': f'{CLIENT_ID}/.default openid profile offline_access',
    }).encode('utf-8')
    anfrage = urllib.request.Request(
        url,
        data=daten,
        headers={'Content-Type': 'application/x-www-form-urlencoded'},
    )
    try:
        with urllib.request.urlopen(anfrage, timeout=40) as antwort:
            antwortdaten = json.loads(antwort.read().decode('utf-8'))
    except urllib.error.HTTPError as fehler:
        text = fehler.read().decode(errors='replace')
        codes: list[str] = []
        try:
            antwort = json.loads(text)
            text = antwort.get('error_description', text)
            codes = [str(code) for code in (antwort.get('error_codes') or [])]
        except ValueError:
            pass
        print(f'MNSpro Anmeldedetails: {text}', file=sys.stderr)
        if set(codes) & {'50076', '50079', '50133', '50072', '50074'}:
            raise ValueError('Schulkonto braucht zweistufige Bestätigung') from fehler
        if set(codes) & {'50126', '50034'}:
            raise ValueError('Schulkonto oder Passwort stimmt nicht') from fehler
        raise ValueError('Anmeldung am Schulkonto fehlgeschlagen') from fehler
    token = antwortdaten.get('access_token')
    if not token:
        raise ValueError('Antwort der Schulanmeldung enthält kein Access-Token.')
    return token, antwortdaten.get('refresh_token') or ''


def token_gueltig(token: str) -> bool:
    """Nur Tokens mit mindestens 60 Sekunden Restlaufzeit verwenden."""
    if not token:
        return False
    try:
        exp = token_payload(token).get('exp')
    except (ValueError, KeyError):
        return False
    return isinstance(exp, (int, float)) and exp >= dt.datetime.now().timestamp() + 60


def token_ablauf_von(token: str) -> str:
    try:
        return ablauf_iso(token_payload(token))
    except (ValueError, KeyError):
        return ''


def schuljahr(datum: dt.date) -> str:
    if datum.month >= 8:
        return f'{datum.year}-{datum.year + 1}'
    return f'{datum.year - 1}-{datum.year}'


def api_json(pfad: str, token: str) -> dict | list:
    anfrage = urllib.request.Request(
        API_BASIS + pfad,
        headers={'Authorization': 'Bearer ' + token, 'Accept': 'application/json'},
    )
    with urllib.request.urlopen(anfrage, timeout=40) as antwort:
        return json.loads(antwort.read().decode('utf-8') or 'null')


def api_laden(token: str, organisation: str, benutzer: str, datum: dt.date,
              tage: int, schuljahr_wert: str) -> dict:
    if not organisation or not benutzer:
        profil = api_json('/api/v2/users/me/profile', token)
        organisation = organisation or profil.get('organizationId', '')
        benutzer = benutzer or profil.get('id', '')
    if not organisation or not benutzer:
        raise ValueError('MNSpro-Organisation oder Benutzer-ID fehlt.')
    pfad = (f'/api/V2/{organisation}/TimeTable/{datum.isoformat()}/next/{tage}/days/of/user/{benutzer}'
            f'?timePeriod={schuljahr_wert}')
    daten = api_json(pfad, token)
    if not isinstance(daten, dict) or not isinstance(daten.get('timeTableData'), list):
        raise ValueError('MNSpro hat keinen verwertbaren Stundenplan geliefert.')
    return daten


def antworten_zusammenfuehren(erste: dict, zweite: dict) -> dict:
    """Zwei API-Fenster (aktuelle Woche + Vorausschau) ohne Dopplungen vereinen."""
    ergebnis = dict(erste)
    tage = list(erste.get('timeTableData') or [])
    gesehene_tage = {
        (tag.get('day'), tuple((x.get('from'), x.get('title')) for x in tag.get('data', [])))
        for tag in tage
    }
    for tag in zweite.get('timeTableData') or []:
        schluessel = (tag.get('day'), tuple((x.get('from'), x.get('title')) for x in tag.get('data', [])))
        if schluessel not in gesehene_tage:
            gesehene_tage.add(schluessel)
            tage.append(tag)

    vertretungen = list(erste.get('substitutions') or [])
    gesehene_vertretungen = {
        (str((s.get('originLesson') or {}).get('from') or ''),
         str((s.get('originLesson') or {}).get('title') or ''),
         tuple(s.get('motive') or []))
        for s in vertretungen
    }
    for sub in zweite.get('substitutions') or []:
        schluessel = (str((sub.get('originLesson') or {}).get('from') or ''),
                      str((sub.get('originLesson') or {}).get('title') or ''),
                      tuple(sub.get('motive') or []))
        if schluessel not in gesehene_vertretungen:
            gesehene_vertretungen.add(schluessel)
            vertretungen.append(sub)

    ergebnis['timeTableData'] = tage
    ergebnis['substitutions'] = vertretungen
    return ergebnis


def ortszeit(iso: str) -> dt.datetime:
    return dt.datetime.fromisoformat(iso.replace('Z', '+00:00')).astimezone(BERLIN)


def fach_titel(titel: str) -> str:
    """MNSpro-Kürzel und AG-Namen in lesbare deutsche Titel übersetzen."""
    text = str(titel or 'Ohne Titel').strip()
    if text.startswith('AG_'):
        woerter = text.replace('_', ' ').replace(' AG', ' ').split()
        while woerter and len(woerter) > 1 and (
            woerter[-1].isdigit() or ('-' in woerter[-1] and len(woerter[-1]) <= 4)
        ):
            woerter.pop()
        return 'AG ' + ' '.join(woerter[1:]).strip()
    kuerzel = text.split(' ', 1)[0]
    if kuerzel in FACH_NAmen:
        return FACH_NAmen[kuerzel]
    return text


def ist_ag(eintrag: dict) -> bool:
    """AGs am Nachmittag gehören nicht zu Toms Stundenplan."""
    titel = str(eintrag.get('title', '')).strip().upper()
    return titel == 'AG' or titel.startswith('AG ') or titel.startswith('ARBEITSGEMEINSCHAFT')


def daten_speichern(entries: list[dict], meta: dict) -> None:
    AUSGABE.parent.mkdir(parents=True, exist_ok=True)
    AUSGABE.write_text(
        json.dumps({'meta': meta, 'entries': entries}, ensure_ascii=False, indent=2) + '\n',
        encoding='utf-8',
    )


def bisherige_eintraege() -> list[dict]:
    try:
        alt = json.loads(AUSGABE.read_text(encoding='utf-8'))
        return alt.get('entries', []) if isinstance(alt, dict) else []
    except (OSError, ValueError):
        return []


def fehler_speichern(meldung: str, token_ablauf: str = '') -> None:
    daten_speichern(bisherige_eintraege(), {
        'quelle': 'MNSpro',
        'person': PERSON,
        'letzterAbruf': dt.datetime.now().astimezone().replace(microsecond=0).isoformat(),
        'tokenAblauf': token_ablauf,
        'hinweis': 'MNSpro braucht einen gültigen Token; mit Refresh-Token holt das Skript ihn automatisch neu.',
        'warnungen': [meldung],
    })


def basis_eintrag(lesson: dict, eintrag_id: str, details: list[str],
                  changes: list[dict] | None = None, hinweis: str = '') -> dict:
    von = ortszeit(lesson['from'])
    bis = ortszeit(lesson['to'])
    alle_details = [teil for teil in details if teil]
    if hinweis:
        alle_details.append('Hinweis: ' + hinweis)
    return {
        'id': eintrag_id,
        'person': PERSON,
        'source': 'substitution' if changes is not None or hinweis else 'timetable',
        'date': von.date().isoformat(),
        'startTime': von.strftime('%H:%M'),
        'endTime': bis.strftime('%H:%M'),
        'title': fach_titel(lesson.get('title', '')),
        'details': ' · '.join(alle_details),
        'isSubstitution': changes is not None or bool(hinweis),
        'changes': changes or [],
    }


def raum_und_lehrkraft(lesson: dict, mit_lehrkraft: bool = True) -> list[str]:
    details: list[str] = []
    if lesson.get('room'):
        details.append('Raum ' + str(lesson['room']))
    if mit_lehrkraft and lesson.get('teacher') and lesson.get('teacher') != 'Unknown User':
        details.append('Lehrkraft ' + str(lesson['teacher']))
    return details


def substitution_eintrag(sub: dict, erzwungener_ausfall: bool = False,
                         hinweis_text: str = '') -> dict:
    original = sub.get('originLesson') or {}
    neu = sub.get('substitutionLesson') or original
    if not original.get('from') or not original.get('to'):
        raise ValueError('Vertretung ohne Zeitangabe')
    motive = [str(m) for m in (sub.get('motive') or [])]
    hinweis = hinweis_text or str(sub.get('remark') or '').strip()
    ist_ausfall = erzwungener_ausfall or (
        'Cancellation' in motive and 'StandIn' not in motive and 'NoLesson' not in motive
    )
    changes: list[dict] = []

    if ist_ausfall:
        changes.append({
            'feld': 'Fach',
            'alt': fach_titel(original.get('title', '')),
            'neu': '',
            'entfaellt': True,
        })
        if original.get('room'):
            changes.append({
                'feld': 'Raum',
                'alt': str(original['room']),
                'neu': '',
                'entfaellt': True,
            })
    else:
        if fach_titel(original.get('title', '')) != fach_titel(neu.get('title', '')):
            changes.append({
                'feld': 'Fach',
                'alt': fach_titel(original.get('title', '')),
                'neu': fach_titel(neu.get('title', '')),
                'entfaellt': False,
            })
        if (original.get('room') or '') != (neu.get('room') or ''):
            changes.append({
                'feld': 'Raum',
                'alt': str(original.get('room') or ''),
                'neu': str(neu.get('room') or ''),
                # Ein fehlender Raum ist kein Fachausfall; ENTFÄLLT bleibt echten Ausfällen vorbehalten.
                'entfaellt': False,
            })

    details: list[str] = []
    alter_lehrer = str(original.get('teacher') or '')
    neuer_lehrer = str(neu.get('teacher') or '')
    if alter_lehrer and neuer_lehrer and alter_lehrer != neuer_lehrer:
        details.append(f'Lehrkraft: {alter_lehrer} → {neuer_lehrer}')
    elif alter_lehrer and not neuer_lehrer and 'NoLesson' not in motive:
        details.append(f'Lehrkraft: {alter_lehrer} → entfällt')
    if 'NoLesson' in motive and not hinweis:
        hinweis = 'Kein regulärer Unterricht'
    if ist_ausfall:
        hinweis = hinweis or 'Unterricht fällt aus'

    eintrag = basis_eintrag(
        neu,
        'mnspro-' + str(original.get('lessonId') or original.get('id') or len(changes)),
        details,
        changes=changes,
        hinweis=hinweis,
    )
    return eintrag


def eintraege_bauen(daten: dict, beginn: dt.date, tage: int) -> tuple[list[dict], list[str]]:
    substitutionen = daten.get('substitutions') or []
    if not isinstance(substitutionen, list):
        substitutionen = []
    ersetzte_ids = {
        str((sub.get('originLesson') or {}).get('lessonId') or (sub.get('originLesson') or {}).get('id') or '')
        for sub in substitutionen
    }
    ersetzte_ids.discard('')

    # Ein Ausflug (NoLesson) ersetzt die Unterrichte in seinem Zeitraum.
    ausfluege: list[dict] = []
    for sub in substitutionen:
        if 'NoLesson' not in (sub.get('motive') or []):
            continue
        original = sub.get('originLesson') or {}
        try:
            von, bis = ortszeit(original['from']), ortszeit(original['to'])
        except (KeyError, ValueError):
            continue
        ausfluege.append({
            'datum': von.date(), 'von': von.time(), 'bis': bis.time(),
            'titel': fach_titel(original.get('title', '')),
        })

    def ausflug_fuer(datum: str, start: str) -> dict | None:
        tag = dt.date.fromisoformat(datum)
        uhrzeit = dt.time.fromisoformat(start)
        return next((a for a in ausfluege
                     if a['datum'] == tag and a['von'] <= uhrzeit < a['bis']), None)

    eintraege: list[dict] = []
    gesehen: set[tuple] = set()
    hinweise: list[str] = []
    ende = beginn + dt.timedelta(days=tage)

    def hinzufuegen(eintrag: dict) -> None:
        if ist_ag(eintrag):
            return
        datum = dt.date.fromisoformat(eintrag['date'])
        if not (beginn <= datum < ende):
            return
        schluessel = (eintrag['date'], eintrag['startTime'], eintrag['title'])
        if schluessel not in gesehen:
            gesehen.add(schluessel)
            eintraege.append(eintrag)

    for sub in substitutionen:
        ist_ausflug = 'NoLesson' in (sub.get('motive') or [])
        if ist_ausflug:
            try:
                eintrag = substitution_eintrag(sub)
            except (KeyError, ValueError) as fehler:
                hinweise.append(f'Vertretung konnte nicht gelesen werden: {fehler}')
                continue
            # Der Unterricht zur selben Startzeit steht durchgestrichen im Titel:
            # „~~Sport~~ → Ausflug Theater Morgenstern“.
            gleiche = []
            for andere in substitutionen:
                if andere is sub or 'NoLesson' in (andere.get('motive') or []):
                    continue
                original = andere.get('originLesson') or {}
                try:
                    von = ortszeit(original['from'])
                except (KeyError, ValueError):
                    continue
                if (von.date().isoformat(), von.strftime('%H:%M')) == (
                        eintrag['date'], eintrag['startTime']):
                    gleiche.append(original)
            if gleiche:
                eintrag['changes'] = [{
                    'feld': 'Fach',
                    'alt': fach_titel(gleiche[0].get('title', '')),
                    'neu': eintrag['title'],
                    'entfaellt': False,
                }]
            hinzufuegen(eintrag)
            continue

        original = sub.get('originLesson') or {}
        try:
            von = ortszeit(original['from'])
        except (KeyError, ValueError):
            continue
        ausflug = ausflug_fuer(von.date().isoformat(), von.strftime('%H:%M'))
        if ausflug and ausflug['von'] == von.time():
            # Steht schon als durchgestrichener Alterswert im Ausflug-Eintrag.
            continue
        try:
            eintrag = substitution_eintrag(
                sub,
                erzwungener_ausfall=bool(ausflug),
                hinweis_text=ausflug['titel'] if ausflug else '',
            )
        except (KeyError, ValueError) as fehler:
            hinweise.append(f'Vertretung konnte nicht gelesen werden: {fehler}')
            continue
        hinzufuegen(eintrag)

    for tag in daten['timeTableData']:
        if tag.get('holidayName'):
            continue
        for lesson in tag.get('data', []):
            try:
                von = ortszeit(lesson['from'])
            except (KeyError, ValueError):
                continue
            if ausflug_fuer(von.date().isoformat(), von.strftime('%H:%M')):
                continue
            lesson_id = str(lesson.get('lessonId') or lesson.get('id') or '')
            if lesson_id and lesson_id in ersetzte_ids:
                continue
            eintrag = basis_eintrag(
                lesson,
                'mnspro-' + (lesson_id or von.strftime('%Y%m%d%H%M')),
                raum_und_lehrkraft(lesson),
            )
            hinzufuegen(eintrag)

    eintraege.sort(key=lambda x: (x['date'], x['startTime'], x['title']))
    return eintraege, hinweise


@contextmanager
def import_sperre():
    """Nur ein Lauf darf den rotierenden Refresh-Token gleichzeitig benutzen."""
    pfad = Path(tempfile.gettempdir()) / 'familien-dashboard-mnspro.lock'
    with pfad.open('a+') as datei:
        if fcntl:
            fcntl.flock(datei.fileno(), fcntl.LOCK_EX)
        elif msvcrt:
            datei.seek(0)
            if not datei.read(1):
                datei.write('0')
                datei.flush()
            datei.seek(0)
            msvcrt.locking(datei.fileno(), msvcrt.LK_LOCK, 1)
        try:
            yield
        finally:
            if fcntl:
                fcntl.flock(datei.fileno(), fcntl.LOCK_UN)
            elif msvcrt:
                datei.seek(0)
                msvcrt.locking(datei.fileno(), msvcrt.LK_UNLCK, 1)


def main_gesperrt() -> int:
    global AUSGABE
    parser = argparse.ArgumentParser(description='MNSpro-Stundenplan importieren')
    parser.add_argument('--input', type=Path, help='gespeicherte API-Antwort statt Netzwerk lesen')
    parser.add_argument('--ausgabe', type=Path, default=AUSGABE_STANDARD)
    parser.add_argument('--datum', help='Bezugsdatum (YYYY-MM-DD, Standard: Montag der laufenden Woche)')
    parser.add_argument('--tage', type=int, default=14, help='Zeitraum ab Bezugsdatum in Tagen')
    argumente = parser.parse_args()
    AUSGABE = argumente.ausgabe

    heute = dt.date.today()
    beginn = dt.date.fromisoformat(argumente.datum) if argumente.datum else heute - dt.timedelta(days=heute.weekday())
    umgebung = env_werte()
    token_ablauf = ''
    hinweise: list[str] = []

    try:
        if argumente.input:
            daten = json.loads(argumente.input.read_text(encoding='utf-8'))
            if not isinstance(daten, dict):
                raise ValueError('Die Eingabedatei enthält keine API-Antwort.')
            org = benutzer = ''
        else:
            refresh = umgebung.get('MNSPRO_REFRESH_TOKEN', '').strip()
            token = umgebung.get('MNSPRO_ACCESS_TOKEN', '').strip()
            tenant = umgebung.get('MNSPRO_TENANT_ID', '').strip()
            if not tenant and token:
                try:
                    tenant = str(token_payload(token).get('tid') or '')
                except (ValueError, KeyError):
                    tenant = ''
            gueltig = token_gueltig(token)
            token_ablauf = token_ablauf_von(token)

            # Der SPA-Refresh-Token hält nur eine Stunde. Wenn er abgelehnt wird,
            # holt die Schulanmeldung mit Benutzername/Passwort einen neuen Token.
            fehler_refresh = ''
            if refresh and not gueltig:
                try:
                    token, neuer_refresh = access_token_aus_refresh(refresh, tenant)
                    if neuer_refresh and neuer_refresh != refresh:
                        refresh_token_speichern(neuer_refresh)
                    token_ablauf = token_ablauf_von(token)
                    gueltig = True
                except ValueError as fehler:
                    fehler_refresh = str(fehler)

            konto = umgebung.get('MNSPRO_BENUTZER', '').strip()
            passwort = umgebung.get('MNSPRO_PASSWORT', '').strip()
            if not gueltig and konto and passwort:
                try:
                    token, neuer_refresh = access_token_aus_passwort(konto, passwort, tenant)
                    if neuer_refresh:
                        refresh_token_speichern(neuer_refresh)
                    token_ablauf = token_ablauf_von(token)
                    gueltig = True
                except ValueError as fehler:
                    if fehler_refresh:
                        raise ValueError(f'{fehler_refresh}; Schulanmeldung: {fehler}') from fehler
                    raise

            if not gueltig:
                if fehler_refresh:
                    raise ValueError(
                        f'{fehler_refresh} – bitte MNSPRO_BENUTZER und MNSPRO_PASSWORT als Secrets setzen.'
                    )
                raise ValueError('Kein gültiger MNSpro-Token und keine Schulanmeldung konfiguriert.')
            payload = token_payload(token)
            org = umgebung.get('MNSPRO_ORGANIZATION_ID', '').strip()
            benutzer = umgebung.get('MNSPRO_USER_ID', '').strip() or str(payload.get('oid') or '')
            jahr = umgebung.get('MNSPRO_SCHULJAHR', '').strip() or schuljahr(heute)
            daten = api_laden(token, org, benutzer, beginn, argumente.tage, jahr)
            if beginn != heute:
                # Der erste Abruf deckt die laufende Woche (auch schon vergangene Tage) ab,
                # der zweite die kommenden zwei Wochen mit dem vollständigen Stundenplan.
                daten = antworten_zusammenfuehren(
                    daten, api_laden(token, org, benutzer, heute, argumente.tage, jahr)
                )

        eintraege, hinweise = eintraege_bauen(daten, beginn, argumente.tage)
        daten_speichern(eintraege, {
            'quelle': 'MNSpro',
            'person': PERSON,
            'letzterAbruf': dt.datetime.now().astimezone().replace(microsecond=0).isoformat(),
            'tokenAblauf': token_ablauf,
            'zeitraumVon': beginn.isoformat(),
            'zeitraumBis': (beginn + dt.timedelta(days=argumente.tage)).isoformat(),
            'hinweis': 'Konkrete Unterrichtstage aus MNSpro, ergänzend zum Wochenstundenplan.',
            'warnungen': hinweise,
        })
        print(f'MNSpro: {len(eintraege)} Einträge für {PERSON} gespeichert.')
        return 0
    except (urllib.error.URLError, urllib.error.HTTPError, OSError, ValueError, KeyError) as fehler:
        meldung = f'MNSpro-Import fehlgeschlagen: {fehler}'
        fehler_speichern(meldung, token_ablauf)
        print(meldung, file=sys.stderr)
        return 1


def main() -> int:
    with import_sperre():
        return main_gesperrt()


if __name__ == '__main__':
    raise SystemExit(main())
