#!/usr/bin/env node
/* Fallback-Verschlüsselung ohne zusätzliche Python-Pakete.
   Erzeugt dieselbe data/verschluesselt.json wie scripts/verschluesseln.py. */

const fs = require('fs');
const path = require('path');
const { webcrypto } = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const DATEIEN = [
  'dashboard.json', 'timetables.json', 'kalender.json', 'schulkalender.json',
  'kalender1.json', 'arbeit.json', 'mnspro.json', 'vertretungen.json'
];
const ITERATIONEN = 1_000_000;
const FORMAT = 'familien-dashboard-v1';

function werteAusEnv(datei) {
  const werte = {};
  const pfad = path.join(ROOT, datei);
  if (!fs.existsSync(pfad)) return werte;
  for (const zeile of fs.readFileSync(pfad, 'utf8').split(/\r?\n/)) {
    if (!zeile.includes('=') || zeile.trim().startsWith('#')) continue;
    const index = zeile.indexOf('=');
    werte[zeile.slice(0, index).trim()] = zeile.slice(index + 1).trim().replace(/^["']|["']$/g, '');
  }
  return werte;
}

function jsonLesen(pfad, ersatz = null) {
  try {
    return JSON.parse(fs.readFileSync(pfad, 'utf8'));
  } catch (error) {
    return ersatz;
  }
}

async function main() {
  const umgebung = { ...werteAusEnv('.env'), ...werteAusEnv('.env.local') };
  const passwort = (process.env.DASHBOARD_PASSWORT || umgebung.DASHBOARD_PASSWORT || '').trim();
  if (!passwort) {
    console.error('DASHBOARD_PASSWORT fehlt – Verschlüsselung abgebrochen.');
    process.exit(2);
  }

  const dateien = {};
  for (const name of DATEIEN) dateien[name] = jsonLesen(path.join(ROOT, 'data', name));

  const personenRoh = jsonLesen(path.join(ROOT, 'konfiguration', 'personen.json'), {});
  const personen = Array.isArray(personenRoh.personen) ? personenRoh.personen : [];
  const quellen = {};
  const quellenOrdner = path.join(ROOT, 'konfiguration', 'quellen');
  if (fs.existsSync(quellenOrdner)) {
    for (const datei of fs.readdirSync(quellenOrdner).filter((name) => name.endsWith('.json')).sort()) {
      quellen[path.basename(datei, '.json')] = jsonLesen(path.join(quellenOrdner, datei), {});
    }
  }

  const zuhauseRoh = personenRoh.zuhause && typeof personenRoh.zuhause === 'object'
    ? personenRoh.zuhause : {};
  const zuhauseAdresse = String(zuhauseRoh.adresse || '').trim();
  const zuhause = zuhauseAdresse ? { adresse: zuhauseAdresse } : {};
  const wege = {};
  if (personenRoh.wege && typeof personenRoh.wege === 'object') {
    for (const [ziel, minuten] of Object.entries(personenRoh.wege)) {
      const wert = Number(minuten);
      if (Number.isFinite(wert)) wege[ziel] = Math.max(1, Math.min(120, Math.round(wert)));
    }
  }

  const nutzlast = { personen, quellen, zuhause, wege, dateien };
  const klartext = Buffer.from(JSON.stringify(nutzlast), 'utf8');
  const salt = webcrypto.getRandomValues(new Uint8Array(16));
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const material = await webcrypto.subtle.importKey(
    'raw', Buffer.from(passwort, 'utf8'), 'PBKDF2', false, ['deriveKey']
  );
  const schluessel = await webcrypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: ITERATIONEN, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );
  const geheimtext = new Uint8Array(await webcrypto.subtle.encrypt(
    { name: 'AES-GCM', iv }, schluessel, klartext
  ));

  const paket = {
    format: FORMAT,
    iterationen: ITERATIONEN,
    salt: Buffer.from(salt).toString('base64'),
    iv: Buffer.from(iv).toString('base64'),
    daten: Buffer.from(geheimtext).toString('base64')
  };
  const ziel = path.join(ROOT, 'data', 'verschluesselt.json');
  fs.writeFileSync(ziel, JSON.stringify(paket) + '\n', { mode: 0o600 });
  console.log(`data/verschluesselt.json geschrieben (${geheimtext.length} Bytes verschlüsselt).`);
}

main().catch((fehler) => {
  console.error(fehler);
  process.exit(1);
});
