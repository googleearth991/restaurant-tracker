// Admin-Werkzeug für den Restaurant Tracker (läuft auf dem PC, wird von Claude bedient).
// Meldet sich mit einer festen anonymen Admin-Identität an (admin/.token.json, nicht im Git).
// Die Regeln in firestore.rules erlauben dieser UID, alle Bibliotheken aufzulisten und zu löschen.
//
//   node admin/admin.mjs list                     alle Bibliotheken mit Code, Name, Anzahl
//   node admin/admin.mjs show <CODE>              Restaurants einer Bibliothek
//   node admin/admin.mjs rename <CODE> <Name>     Namen setzen (legt das Gruppen-Dokument an, falls es fehlt)
//   node admin/admin.mjs reset-ratings <CODE>     alle Bewertungen samt Kommentaren löschen, Notizen bleiben
//   node admin/admin.mjs all-wish <CODE>          alle Restaurants auf die Wunschliste setzen
//   node admin/admin.mjs delete <CODE>            Bibliothek für alle löschen

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const API_KEY = 'AIzaSyDIstLBUg8ouDh_S3epwc8fx5ZvOGBu1p8';
const PROJECT = 'restaurant-tracker-c0800';
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const here = dirname(fileURLToPath(import.meta.url));
const tok = JSON.parse(readFileSync(join(here, '.token.json'), 'utf8'));

async function idToken() {
  const r = await fetch(`https://securetoken.googleapis.com/v1/token?key=${API_KEY}`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(tok.refreshToken)}`,
  });
  const j = await r.json();
  if (!j.id_token) throw new Error('Anmeldung fehlgeschlagen: ' + JSON.stringify(j));
  return j.id_token;
}
const TOKEN = await idToken();
async function api(path, opts = {}) {
  const r = await fetch(path.startsWith('http') ? path : BASE + path, { ...opts, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', ...(opts.headers || {}) } });
  const text = await r.text();
  if (!r.ok) throw new Error(`${r.status} ${text}`);
  return text ? JSON.parse(text) : {};
}

// Firestore-Werte <-> JS
function fromV(v) {
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('mapValue' in v) return fromFields(v.mapValue.fields || {});
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromV);
  return undefined;
}
const fromFields = (f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, fromV(v)]));
function toV(x) {
  if (x === null || x === undefined) return { nullValue: null };
  if (typeof x === 'string') return { stringValue: x };
  if (typeof x === 'boolean') return { booleanValue: x };
  if (typeof x === 'number') return Number.isInteger(x) ? { integerValue: String(x) } : { doubleValue: x };
  if (Array.isArray(x)) return { arrayValue: { values: x.map(toV) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(x).map(([k, v]) => [k, toV(v)])) } };
}
const docPath = (name) => name.split('/documents/')[1];
const codeOf = (name) => docPath(name).split('/')[1];

async function listAll(path, extra = '') {
  const out = []; let page = '';
  do {
    const j = await api(`/${path}?pageSize=300${extra}${page ? `&pageToken=${page}` : ''}`);
    out.push(...(j.documents || []));
    page = j.nextPageToken || '';
  } while (page);
  return out;
}
async function commit(writes) {
  for (let i = 0; i < writes.length; i += 400) await api(':commit', { method: 'POST', body: JSON.stringify({ writes: writes.slice(i, i + 400) }) });
}
const restaurants = async (code) => (await listAll(`groups/${code}/restaurants`)).map((d) => ({ id: docPath(d.name).split('/').pop(), ...fromFields(d.fields || {}) }));

const [cmd, code, ...rest] = process.argv.slice(2);
const now = Date.now();

if (cmd === 'list') {
  const named = await listAll('groups');
  // Alte Bibliotheken (Version 1) haben kein Gruppen-Dokument: Codes über alle Restaurants finden
  const q = await api(':runQuery', { method: 'POST', body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'restaurants', allDescendants: true }], select: { fields: [{ fieldPath: '__name__' }] } } }) });
  const codes = new Set(named.map((d) => codeOf(d.name)));
  for (const row of q) if (row.document) codes.add(codeOf(row.document.name));
  const docs = [...codes].map((c) => named.find((d) => codeOf(d.name) === c) || { name: `x/documents/groups/${c}` });
  for (const d of docs) {
    const c = codeOf(d.name);
    const f = fromFields(d.fields || {});
    const list = await restaurants(c);
    const live = list.filter((r) => !r.deletedAt).length;
    let who = '';
    if (f.createdBy) { try { who = fromFields((await api(`/users/${f.createdBy}`)).fields || {}).name || ''; } catch { /* kein Name */ } }
    console.log(`${c}  ${d.fields ? JSON.stringify(f.name || '') : '(ohne Gruppen-Dokument, Version 1)'}  ${live} Restaurants${list.length - live ? ` (+${list.length - live} gelöscht)` : ''}${who ? `  erstellt von ${who}` : ''}`);
  }
} else if (cmd === 'show') {
  for (const r of await restaurants(code)) {
    const log = Object.values(r.log || {});
    console.log(`${r.deletedAt ? '[gelöscht] ' : ''}${r.status}  ${r.name}  |  ${log.filter((e) => typeof e.v === 'number').length} Bewertungen, ${log.filter((e) => typeof e.v !== 'number').length} Notizen${r.hints ? '  | Hinweis' : ''}`);
  }
} else if (cmd === 'rename') {
  const name = rest.join(' ').trim();
  if (!name) throw new Error('Name fehlt');
  let exists = true;
  try { await api(`/groups/${code}`); } catch { exists = false; }
  const fields = exists ? { name: toV(name) } : { name: toV(name), createdBy: toV(tok.uid), createdAt: toV(now) };
  await commit([{ update: { name: `projects/${PROJECT}/databases/(default)/documents/groups/${code}`, fields }, updateMask: { fieldPaths: Object.keys(fields) } }]);
  console.log(`Name gesetzt: ${name}${exists ? '' : ' (Gruppen-Dokument neu angelegt)'}`);
} else if (cmd === 'reset-ratings' || cmd === 'all-wish') {
  const writes = []; let n = 0;
  for (const r of await restaurants(code)) {
    const fields = { updatedAt: toV(now) }; const mask = ['updatedAt'];
    if (cmd === 'reset-ratings') {
      const keep = Object.fromEntries(Object.entries(r.log || {}).filter(([, e]) => typeof e.v !== 'number'));
      n += Object.keys(r.log || {}).length - Object.keys(keep).length;
      fields.log = toV(keep); mask.push('log');
    } else {
      if (r.status === 'wish') continue;
      fields.status = toV('wish'); fields.triedAt = toV(null); mask.push('status', 'triedAt'); n++;
    }
    writes.push({ update: { name: `projects/${PROJECT}/databases/(default)/documents/groups/${code}/restaurants/${r.id}`, fields }, updateMask: { fieldPaths: mask } });
  }
  await commit(writes);
  console.log(cmd === 'reset-ratings' ? `${n} Bewertungen gelöscht` : `${n} Restaurants auf die Wunschliste gesetzt`);
} else if (cmd === 'delete') {
  const docs = [...await listAll(`groups/${code}/restaurants`), ...await listAll(`groups/${code}/members`)];
  await commit(docs.map((d) => ({ delete: d.name })));
  await commit([{ delete: `projects/${PROJECT}/databases/(default)/documents/groups/${code}` }]);
  console.log(`Bibliothek ${code} gelöscht (${docs.length} Dokumente)`);
} else {
  console.log('Befehle: list | show <CODE> | rename <CODE> <Name> | reset-ratings <CODE> | all-wish <CODE> | delete <CODE>');
}
