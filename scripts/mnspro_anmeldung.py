"""MNSpro-Token über die Browser-Anmeldung der offiziellen Web-App holen.

Microsoft erlaubt die Passwort-Anmeldung für die öffentliche SPA-Registrierung
weder über den v1- noch über den v2-Token-Endpunkt (AADSTS7000218). Der hier
verwendete Weg füllt das normale Anmeldeformular der Web-App aus und übernimmt
die Token-Antwort, die MSAL dabei ohnehin erhält.
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APP_URL = 'https://my.mnspro.cloud/'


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


def token_in_env_datei(schluessel: str, wert: str) -> None:
    """Einzelnen Token-Eintrag in .env.local ersetzen, ohne andere Werte zu ändern."""
    pfad = ROOT / '.env.local'
    zeilen = pfad.read_text(encoding='utf-8').splitlines() if pfad.exists() else []
    gefunden = False
    for index, zeile in enumerate(zeilen):
        if zeile.startswith(schluessel + '='):
            zeilen[index] = schluessel + '=' + wert
            gefunden = True
    if not gefunden:
        zeilen.append(schluessel + '=' + wert)
    pfad.write_text('\n'.join(zeilen) + '\n', encoding='utf-8')
    pfad.chmod(0o600)


def anmelden() -> dict:
    werte = dotenv_werte(ROOT / '.env.local')
    benutzer = werte.get('MNSPRO_BENUTZER', '').strip()
    passwort = werte.get('MNSPRO_PASSWORT', '').strip()
    if not benutzer or not passwort:
        raise RuntimeError('Schulkonto-Secrets fehlen')

    try:
        from playwright.sync_api import sync_playwright
    except ImportError as fehler:
        raise RuntimeError('Playwright ist nicht installiert') from fehler

    antworten: list[dict] = []

    def antwort_speichern(antwort) -> None:
        if '/oauth2/v2.0/token' not in antwort.url:
            return
        try:
            daten = antwort.json()
        except Exception:
            return
        if isinstance(daten, dict) and daten.get('refresh_token'):
            antworten.append(daten)

    with sync_playwright() as spieler:
        browser = spieler.chromium.launch(headless=True, args=['--no-sandbox'])
        try:
            seite = browser.new_page()
            seite.on('response', antwort_speichern)
            seite.goto(APP_URL, wait_until='domcontentloaded', timeout=60000)

            try:
                seite.get_by_text('Sign in with Microsoft', exact=False).first.click(
                    timeout=15000
                )
            except Exception:
                pass

            def sichtbar(auswahl: str) -> bool:
                try:
                    return seite.locator(auswahl).first.is_visible(timeout=1000)
                except Exception:
                    return False

            frist = time.time() + 90
            while time.time() < frist and not antworten:
                try:
                    benutzerfeld = sichtbar('input[name="loginfmt"]')
                    passwortfeld = sichtbar('input[name="passwd"]')
                    if benutzerfeld or passwortfeld:
                        if benutzerfeld:
                            seite.locator('input[name="loginfmt"]').first.fill(
                                benutzer, timeout=5000
                            )
                        if passwortfeld:
                            seite.locator('input[name="passwd"]').first.fill(
                                passwort, timeout=5000
                            )
                        seite.locator('#idSIButton9').first.click(timeout=5000)
                    elif sichtbar('#idSIButton9'):
                        seite.locator('#idSIButton9').first.click(timeout=5000)
                except Exception:
                    pass
                seite.wait_for_timeout(3000)

            if not antworten:
                # MSAL legt die Tokens im Browser-Cache ab, falls die Token-Antwort
                # nicht als Netzwerkantwort erfasst wurde.
                try:
                    eintraege = seite.evaluate(
                        '() => Object.values(localStorage).concat(Object.values(sessionStorage))'
                    )
                    for eintrag in eintraege:
                        try:
                            daten = json.loads(eintrag)
                        except Exception:
                            continue
                        if isinstance(daten, dict) and (
                            daten.get('refreshToken') or daten.get('refresh_token')
                        ):
                            antworten.append({
                                'refresh_token': daten.get('refreshToken')
                                or daten.get('refresh_token'),
                                'access_token': daten.get('accessToken')
                                or daten.get('access_token', ''),
                            })
                except Exception:
                    pass
        finally:
            browser.close()

    if not antworten:
        raise RuntimeError(
            'Browser-Anmeldung lieferte keinen Token – '
            'möglicherweise ist eine zweistufige Bestätigung nötig'
        )
    return antworten[-1]


def main() -> None:
    daten = anmelden()
    refresh = daten.get('refresh_token', '')
    if not refresh:
        raise RuntimeError('Antwort der Browser-Anmeldung enthält kein Refresh-Token')
    token_in_env_datei('MNSPRO_REFRESH_TOKEN', refresh)
    # Der Access-Token aus der Browser-Anmeldung gilt für Microsoft Graph.
    # Erst der Refresh-Flow mit der MNSpro-Scope liefert den passenden API-Token.
    print('Browser-Anmeldung erfolgreich; neuer MNSpro-Refresh-Token gespeichert.')


if __name__ == '__main__':
    try:
        main()
    except Exception as fehler:
        print(f'MNSpro Browser-Anmeldung fehlgeschlagen: {fehler}', file=sys.stderr)
        raise SystemExit(1)
