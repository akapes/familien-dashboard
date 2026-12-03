#!/usr/bin/env python3
"""Lokale Konfiguration für Personen und Quell-Zuordnungen lesen.

Diese Dateien liegen unter konfiguration/ und werden nicht ins Repository
hochgeladen. GitHub Actions erzeugt sie aus den Repository-Secrets.
"""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
KONFIGURATION = ROOT / 'konfiguration'


def _laden(pfad: Path) -> dict:
    try:
        daten = json.loads(pfad.read_text(encoding='utf-8'))
        return daten if isinstance(daten, dict) else {}
    except (OSError, ValueError):
        return {}


def personen() -> list[dict]:
    """Personen mit Namen und Farbe in der Anzeigereihenfolge."""
    daten = _laden(KONFIGURATION / 'personen.json')
    eintraege = daten.get('personen', [])
    if not isinstance(eintraege, list):
        return []
    ergebnis = []
    for index, eintrag in enumerate(eintraege):
        if not isinstance(eintrag, dict) or not str(eintrag.get('name', '')).strip():
            continue
        rollen = eintrag.get('rollen', [])
        ergebnis.append({
            'name': str(eintrag['name']).strip(),
            'farbe': str(eintrag.get('farbe') or '#cbd5e1').strip(),
            'rollen': [str(rolle).strip().lower() for rolle in rollen] if isinstance(rollen, list) else []
        })
    return ergebnis


def namen() -> list[str]:
    return [eintrag['name'] for eintrag in personen()]


def zuhause() -> dict:
    """Gemeinsame Heimatadresse aller Personen aus personen.json lesen."""
    daten = _laden(KONFIGURATION / 'personen.json')
    eintrag = daten.get('zuhause')
    if not isinstance(eintrag, dict):
        return {}
    adresse = str(eintrag.get('adresse', '')).strip()
    return {'adresse': adresse} if adresse else {}


def wege() -> dict[str, int]:
    """Fahrradminuten je öffentlichem Schulziel (schule, mnspro)."""
    daten = _laden(KONFIGURATION / 'personen.json')
    eintraege = daten.get('wege', {})
    if not isinstance(eintraege, dict):
        return {}
    ergebnis: dict[str, int] = {}
    for ziel, minuten in eintraege.items():
        try:
            wert = int(minuten)
        except (TypeError, ValueError):
            continue
        ergebnis[str(ziel).strip()] = max(1, min(120, wert))
    return ergebnis


def aliases() -> dict[str, str]:
    """Rollen und Spitznamen aus der Personenliste als Namenszuordnung."""
    ergebnis: dict[str, str] = {}
    for eintrag in personen():
        for rolle in eintrag['rollen']:
            if rolle:
                ergebnis[rolle] = eintrag['name']
    return ergebnis


def quellen_wert(quelle: str, schluessel: str, ersatz: str = '') -> str:
    daten = _laden(KONFIGURATION / 'quellen' / f'{quelle}.json')
    wert = str(daten.get(schluessel, '')).strip()
    return wert or ersatz


def person_fuer(quelle: str, ersatz: str = 'Alle') -> str:
    """Die einer Datenquelle zugeordnete Person aus konfiguration/quellen/ lesen."""
    return quellen_wert(quelle, 'person', ersatz)


def quellen() -> dict:
    """Alle Quell-Zuordnungen für die verschlüsselte Nutzlast."""
    basis = KONFIGURATION / 'quellen'
    ergebnis: dict = {}
    if not basis.is_dir():
        return ergebnis
    for pfad in sorted(basis.glob('*.json')):
        ergebnis[pfad.stem] = _laden(pfad)
    return ergebnis
