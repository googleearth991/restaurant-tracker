// Restaurant Tracker – App-Logik (Version 2)
//
// Firestore-Aufbau:
//   users/<uid>                       { name, updatedAt }                 Anzeigename je Gerät
//   groups/<code>                     { name, createdBy, createdAt }      eine Bibliothek
//   groups/<code>/members/<uid>       { joinedAt }
//   groups/<code>/restaurants/<id>    { name, cuisine, group, address, mapsUrl, geo{lat,lng}, geoTry,
//                                       price 0–4, hints, status 'wish'|'tried',
//                                       log { <id>: { v?: 1–10, t?: Text, at: ms, by: uid|null } },
//                                       createdAt, updatedAt, triedAt, deletedAt, movedTo?, copiedFrom? }
// Geändert werden immer nur einzelne Felder (z. B. "log.ab12"), damit sich Geräte nicht überschreiben.

import { FIREBASE_CONFIG, RESOLVER_URL } from './firebase-config.js';

const APP_VERSION = '2.1.0';
const SDK = 'https://www.gstatic.com/firebasejs/13.5.0/';
const TRASH_DAYS = 30;
const DAY = 86400000;
const DEL = Symbol('delete');
const EUSKIRCHEN = { lat: 50.6604, lng: 6.7873, label: 'Euskirchen' };
const UNDO_MS = 10 * 60 * 1000;
const GEO_V = 2; // erhöhen, wenn sich die Standortsuche verbessert: dann wird für alle ohne Standort neu gesucht

// ---------- Hilfen ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const now = () => Date.now();
const uid = (n = 16) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
const fmtNum = (n) => n.toLocaleString('de-DE', { maximumFractionDigits: 1 });
const fmtDate = (ms) => new Date(ms).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
const dayKey = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss');
const collator = new Intl.Collator('de', { sensitivity: 'base', numeric: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function gearPath() {
  const pts = [];
  const teeth = 8, ro = 10.5, ri = 8.2;
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * Math.PI * 2, w = Math.PI / teeth * 0.55, g = Math.PI / teeth;
    pts.push([ri, a - g + w * 0.2], [ro, a - w], [ro, a + w], [ri, a + g - w * 0.2]);
  }
  return 'M' + pts.map(([r, a]) => `${(12 + r * Math.cos(a)).toFixed(2)} ${(12 + r * Math.sin(a)).toFixed(2)}`).join('L') + 'Z';
}
const I = {
  wish: '<path d="M6 3.5h12v17l-6-4.2-6 4.2z"/>',
  tried: '<path d="M7 3v8M4.5 3v5.5a2.5 2.5 0 0 0 5 0V3M7 11v10"/><path d="M17.5 21V3c-2.2 1.3-3.5 4.2-3.5 7.5 0 2.3 1.2 3.5 3.5 3.5"/>',
  hub: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.8"/><circle cx="17" cy="17" r="3.6"/>',
  gear: `<path d="${gearPath()}"/><circle cx="12" cy="12" r="3.2"/>`,
  nav: '<path d="M3.5 10.8 20.5 3.5l-7.3 17-2.1-8.1z"/>',
  share: '<path d="M12 3.5v11M7.5 7.5 12 3l4.5 4.5M5 12v6.5A2 2 0 0 0 7 20.5h10a2 2 0 0 0 2-2V12"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  trash: '<path d="M4 7h16M9.5 7V4.5h5V7M6 7l1 13h10l1-13"/>',
  restore: '<path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5"/><path d="M4 4v4.5h4.5"/>',
  star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z"/>',
  note: '<path d="M4 20h4.2L19.5 8.7 15.3 4.5 4 15.8z"/><path d="M13 7l4 4"/>',
  chev: '<path d="M9 6l6 6-6 6"/>',
  back: '<path d="M15 6l-6 6 6 6"/>',
  stats: '<path d="M5 20V11M12 20V4M19 20v-6"/>',
  legend: '<path d="M4 5h6a2 2 0 0 1 2 2v13a2 2 0 0 0-2-2H4zM20 5h-6a2 2 0 0 0-2 2v13a2 2 0 0 1 2-2h6z"/>',
  history: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  backup: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M4.5 15v3.5a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V15"/>',
  upload: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M4.5 15v3.5a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V15"/>',
  dup: '<rect x="3.5" y="7.5" width="12" height="12" rx="2"/><path d="M8.5 7.5V5.5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-3"/>',
  settings: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  pin: '<path d="M12 21s-6.5-6.2-6.5-11.2a6.5 6.5 0 0 1 13 0C18.5 14.8 12 21 12 21z"/><circle cx="12" cy="9.8" r="2.3"/>',
  filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  library: '<path d="M5 4v16M10 4v16M14.5 4.5l4.5 15"/>',
  transfer: '<path d="M4 8h13l-3.5-3.5M20 16H7l3.5 3.5"/>',
  user: '<circle cx="12" cy="8.5" r="4"/><path d="M4.5 20.5c1.2-3.6 4.1-5.5 7.5-5.5s6.3 1.9 7.5 5.5"/>',
  shield: '<path d="M12 3.5l7 3v5.5c0 4.3-3 7.4-7 8.5-4-1.1-7-4.2-7-8.5V6.5z"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="3.5"/><circle cx="8.6" cy="8.6" r="1.1" fill="currentColor"/><circle cx="15.4" cy="15.4" r="1.1" fill="currentColor"/><circle cx="12" cy="12" r="1.1" fill="currentColor"/><circle cx="15.4" cy="8.6" r="1.1" fill="currentColor"/><circle cx="8.6" cy="15.4" r="1.1" fill="currentColor"/>',
  locate: '<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
};
const icon = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${I[n]}</svg>`;

// ---------- Küchen und Oberkategorien ----------
const GROUPS = {
  'Asiatisch': ['Japanisch', 'Chinesisch', 'Thailändisch', 'Vietnamesisch', 'Koreanisch', 'Malaysisch', 'Indonesisch', 'Philippinisch', 'Indisch', 'Pakistanisch', 'Nepalesisch', 'Sri-lankisch', 'Tibetisch', 'Asiatisch'],
  'Orientalisch': ['Libanesisch', 'Türkisch', 'Syrisch', 'Persisch', 'Israelisch', 'Arabisch', 'Marokkanisch', 'Ägyptisch', 'Afghanisch', 'Kurdisch', 'Orientalisch'],
  'Europäisch': ['Deutsch', 'Italienisch', 'Griechisch', 'Spanisch', 'Französisch', 'Portugiesisch', 'Österreichisch', 'Schweizerisch', 'Kroatisch', 'Balkan', 'Polnisch', 'Ukrainisch', 'Russisch', 'Georgisch', 'Skandinavisch', 'Britisch', 'Irisch', 'Niederländisch', 'Ungarisch', 'Europäisch'],
  'Amerikanisch': ['Amerikanisch', 'Burger', 'BBQ', 'Hawaiianisch'],
  'Lateinamerikanisch': ['Mexikanisch', 'Peruanisch', 'Brasilianisch', 'Argentinisch', 'Kolumbianisch', 'Kubanisch', 'Karibisch', 'Südamerikanisch'],
  'Afrikanisch': ['Äthiopisch', 'Eritreisch', 'Westafrikanisch', 'Afrikanisch'],
};
const OTHER = 'Sonstige';
const CUISINE_INDEX = [];
for (const [g, list] of Object.entries(GROUPS)) for (const c of list) CUISINE_INDEX.push([norm(c), c, g]);
const EXTRA_CUISINES = ['Vegetarisch', 'Vegan', 'Fusion', 'Steakhouse', 'Fisch', 'Café', 'Bar'];
const COMMON_CUISINES = ['Italienisch', 'Japanisch', 'Deutsch', 'Griechisch', 'Türkisch', 'Chinesisch', 'Vietnamesisch', 'Thailändisch', 'Indisch', 'Libanesisch', 'Mexikanisch', 'Spanisch', 'Amerikanisch'];
const KEYWORDS = [
  [/sushi|ramen|izakaya|udon|yakitori|teppan/, 'Japanisch'], [/pho|banh|saigon|hanoi|viet/, 'Vietnamesisch'],
  [/thai|bangkok/, 'Thailändisch'], [/dim ?sum|wok|dumpling|peking|szechuan|sichuan|canton/, 'Chinesisch'],
  [/korea|bibimbap|kimchi|seoul/, 'Koreanisch'], [/curry|masala|tandoor|india|delhi|bombay|mumbai|punjab/, 'Indisch'],
  [/pizza|pizzeria|trattoria|osteria|ristorante|pasta|italia/, 'Italienisch'], [/taverna|taverne|gyros|souvlaki|hellas|athen|olymp|akropolis/, 'Griechisch'],
  [/doner|kebap|kebab|lahmacun|istanbul|anatolia/, 'Türkisch'], [/falafel|shawarma|schawarma|beirut|levant|leban/, 'Libanesisch'],
  [/burger|diner|smash/, 'Amerikanisch'], [/bbq|barbecue|smokehouse/, 'BBQ'], [/taco|mexic|burrito|cantina/, 'Mexikanisch'],
  [/tapas|bodega|espana/, 'Spanisch'], [/brasserie|bistro|crepe|paris/, 'Französisch'],
  [/brauhaus|wirtshaus|gasthaus|gasthof|biergarten|schnitzel|stube/, 'Deutsch'], [/persia|teheran|tehran/, 'Persisch'],
  [/steak/, 'Steakhouse'], [/vegan/, 'Vegan'], [/bao|noodle|nudel/, 'Asiatisch'], [/malay|penang|kuala/, 'Malaysisch'],
  [/peru|ceviche/, 'Peruanisch'], [/ethiop|athiop|habesha/, 'Äthiopisch'],
];
function groupOf(r) {
  if (r.group) return r.group;
  const c = norm(r.cuisine).trim();
  if (!c) return OTHER;
  const exact = CUISINE_INDEX.find(([n]) => n === c);
  if (exact) return exact[2];
  const part = CUISINE_INDEX.find(([n]) => n.length > 3 && c.includes(n.slice(0, -2)));
  return part ? part[2] : OTHER;
}
function guessCuisine(name) {
  const n = norm(name);
  for (const [re, c] of KEYWORDS) if (re.test(n)) return c;
  return '';
}

const PRICE = ['', '€', '€€', '€€€', '€€€+'];
const PRICE_TEXT = ['', 'bis 10 €', 'bis 20 €', 'bis 30 €', 'über 30 €'];

const isRating = (e) => typeof e.v === 'number';
function stats(r) {
  const vals = Object.values(r.log || {}).filter(isRating).map((e) => e.v);
  if (!vals.length) return { n: 0, avg: null };
  return { n: vals.length, avg: vals.reduce((a, b) => a + b, 0) / vals.length };
}
const logList = (r) => Object.entries(r.log || {}).map(([id, e]) => ({ id, ...e })).sort((a, b) => b.at - a.at);

// ---------- Entfernung ----------
function distKm(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function refPoint() {
  const loc = S.settings.loc;
  if (loc.mode === 'gps') return S.gps || S.settings.lastGps || null;
  return loc.fixed || EUSKIRCHEN;
}
function refLabel() { return S.settings.loc.mode === 'gps' ? 'deinem Standort' : (S.settings.loc.fixed?.label || 'Euskirchen'); }
function distanceOf(r) {
  const ref = refPoint();
  if (!ref || !r.geo || typeof r.geo.lat !== 'number') return null;
  return distKm(ref, r.geo);
}
function refreshGps() {
  if (S.settings.loc.mode !== 'gps' || !navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition((p) => {
    S.gps = { lat: p.coords.latitude, lng: p.coords.longitude };
    S.settings.lastGps = S.gps; saveSettings();
    S.gpsError = null; render();
  }, (e) => { S.gpsError = e.code === 1 ? 'Kein Zugriff auf den Standort erlaubt' : 'Standort nicht verfügbar'; render(); },
  { maximumAge: 10 * 60 * 1000, timeout: 15000 });
}

// ---------- Geocoding (OpenStreetMap) und Link-Auflösung ----------
let geoChain = Promise.resolve();
function nominatim(path) {
  // höchstens eine Anfrage pro Sekunde (Nutzungsregeln von OpenStreetMap)
  const p = geoChain.then(async () => {
    const r = await fetch(`https://nominatim.openstreetmap.org/${path}&format=jsonv2&accept-language=de`);
    if (!r.ok) throw new Error('Geocoding ' + r.status);
    return r.json();
  });
  geoChain = p.catch(() => {}).then(() => sleep(1100));
  return p;
}
async function geocode(q) {
  const j = await nominatim(`search?limit=1&q=${encodeURIComponent(q)}`);
  return j[0] ? { lat: Number(j[0].lat), lng: Number(j[0].lon) } : null;
}
async function reverseGeocode(geo) {
  const j = await nominatim(`reverse?lat=${geo.lat}&lon=${geo.lng}&zoom=18`);
  const a = j.address || {};
  const street = [a.road || a.pedestrian || a.square, a.house_number].filter(Boolean).join(' ');
  const city = [a.postcode, a.city || a.town || a.village || a.municipality].filter(Boolean).join(' ');
  return [street, city].filter(Boolean).join(', ');
}
// Kurzlinks ohne eigene Daten: Google (maps.app.goo.gl) und Apple (maps.apple/p/…) – werden über Cloudflare aufgelöst
const isShortGoogle = (u) => /maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs|maps\.apple\/|apple\.co\//.test(u || '');
async function resolveShortLink(url) {
  if (!RESOLVER_URL) return null;
  const r = await fetch(`${RESOLVER_URL}?url=${encodeURIComponent(url)}`);
  if (!r.ok) return null;
  const j = await r.json();
  return j.url || null;
}
function parseMapsUrl(u) {
  const out = { name: '', address: '', geo: null };
  let url; try { url = new URL(u); } catch { return out; }
  const p = url.searchParams;
  const pair = (s) => { const m = String(s || '').match(/(-?\d{1,3}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/); return m ? { lat: Number(m[1]), lng: Number(m[2]) } : null; };
  const splitNameAddr = (s) => {
    const parts = s.split(',').map((x) => x.trim()).filter(Boolean);
    if (parts.length > 1 && /\d/.test(parts.slice(1).join(' '))) return [parts[0], parts.slice(1).join(', ')];
    return [s.trim(), ''];
  };
  if (/(^|\.)apple\.com$|^maps\.apple$/.test(url.hostname)) {
    out.geo = pair(p.get('coordinate')) || pair(p.get('ll')) || pair(p.get('sll')) || pair(p.get('center'));
    out.address = p.get('address') || '';
    const nm = p.get('name') || p.get('q') || '';
    if (nm && !pair(nm)) out.name = nm;
    return out;
  }
  const d = u.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
  if (d) out.geo = { lat: Number(d[1]), lng: Number(d[2]) };
  if (!out.geo) { const at = url.pathname.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/); if (at) out.geo = { lat: Number(at[1]), lng: Number(at[2]) }; }
  const place = url.pathname.match(/\/maps\/(?:place|search)\/([^/@]+)/);
  if (place) {
    try { const [n, a] = splitNameAddr(decodeURIComponent(place[1].replace(/\+/g, ' '))); out.name = n; out.address = a; } catch { /* ignorieren */ }
  }
  const q = p.get('q') || p.get('query') || p.get('daddr');
  if (q) {
    if (pair(q) && !out.geo) out.geo = pair(q);
    else if (!out.name && !pair(q)) { const [n, a] = splitNameAddr(q); out.name = n; out.address = out.address || a; }
  }
  if (out.name && pair(out.name)) out.name = '';
  return out;
}
function parsePaste(text) {
  const out = { name: '', address: '', mapsUrl: '', geo: null };
  const urls = text.match(/https?:\/\/\S+/g) || [];
  const mapUrl = urls.find((u) => /google\.[a-z.]+\/maps|maps\.app\.goo\.gl|goo\.gl\/maps|maps\.google\.|maps\.apple\.com|maps\.apple\/|apple\.co\/|g\.co\/kgs/.test(u));
  if (mapUrl) {
    out.mapsUrl = mapUrl.replace(/[),.]+$/, '');
    Object.assign(out, Object.fromEntries(Object.entries(parseMapsUrl(out.mapsUrl)).filter(([, v]) => v)));
  }
  const lines = text.replace(/https?:\/\/\S+/g, '').replace(/\s+[·•|]\s+/g, ', ').split(/\n+/).map((l) => l.trim()).filter(Boolean);
  if (lines.length) {
    if (lines.length >= 2) {
      if (!out.name) out.name = lines[0];
      if (!out.address) out.address = lines.slice(1).join(', ');
    } else {
      const parts = lines[0].split(',').map((p) => p.trim()).filter(Boolean);
      const looksAddr = (p) => /\d/.test(p);
      if (parts.length >= 2 && !looksAddr(parts[0])) {
        if (!out.name) out.name = parts[0];
        if (!out.address) out.address = parts.slice(1).join(', ');
      } else if (looksAddr(lines[0])) {
        if (!out.address) out.address = lines[0];
      } else if (!out.name) out.name = lines[0];
    }
  }
  if (out.name && out.address.startsWith(out.name)) out.address = out.address.slice(out.name.length).replace(/^[,\s]+/, '');
  return out;
}

// ---------- Dubletten ----------
const STOP = /\b(restaurant|ristorante|bistro|cafe|imbiss|bar|grill|haus|the|das|der|die|zum|zur|im|am)\b/g;
const nameKey = (s) => norm(s).replace(STOP, ' ').replace(/[^a-z0-9]+/g, '');
function lev(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i), cur = new Array(n + 1);
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    [prev, cur] = [cur, prev];
  }
  return prev[n];
}
function similar(a, b) {
  const ka = nameKey(a.name), kb = nameKey(b.name);
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  if (Math.min(ka.length, kb.length) >= 5 && (ka.includes(kb) || kb.includes(ka))) return true;
  const ratio = 1 - lev(ka, kb) / Math.max(ka.length, kb.length);
  if (ratio >= 0.8) return true;
  const aa = nameKey(a.address), ab = nameKey(b.address);
  return aa.length > 8 && aa === ab && ratio >= 0.5;
}

// ---------- Zustand und Einstellungen ----------
const SETTINGS_KEY = 'rt.settings';
const S = {
  list: [], tab: 'wish', zView: 'main', filter: 'Alle', query: '', searchOpen: false, expanded: new Set(),
  radius: null, sync: { pending: 0, fromCache: false, error: null }, loaded: false, purged: new Set(),
  lib: null, me: null, names: {}, isAdmin: false, gps: null, gpsError: null, lastTransfer: null,
  settings: null,
};
function loadSettings() {
  const s = Object.assign({ libs: [], active: '', maps: 'google', name: '', loc: { mode: 'fixed', fixed: EUSKIRCHEN } },
    JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'));
  if (s.group && !s.libs.length) { s.libs = [{ code: s.group, name: '' }]; s.active = s.group; }
  delete s.group;
  if (!s.loc || !s.loc.mode) s.loc = { mode: 'fixed', fixed: EUSKIRCHEN };
  if (!s.libs.find((l) => l.code === s.active)) s.active = s.libs[0]?.code || '';
  S.names = JSON.parse(localStorage.getItem('rt.names') || '{}');
  return s;
}
S.settings = loadSettings();
const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(S.settings));
const saveNames = () => localStorage.setItem('rt.names', JSON.stringify(S.names));
const activeLib = () => S.settings.libs.find((l) => l.code === S.settings.active);
const libName = (code) => S.settings.libs.find((l) => l.code === code)?.name || 'Bibliothek';
const nameOf = (u) => (u ? (u === S.me ? (S.settings.name || S.names[u] || 'Du') : (S.names[u] || 'Unbekannt')) : 'Anonym');

// ---------- Firebase ----------
const F = {};
async function initFirebase() {
  const [app, auth, fs] = await Promise.all([
    import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js'), import(SDK + 'firebase-firestore.js'),
  ]);
  F.fs = fs;
  F.app = app.initializeApp(FIREBASE_CONFIG);
  F.auth = auth.getAuth(F.app);
  await new Promise((res) => { const un = auth.onAuthStateChanged(F.auth, () => { un(); res(); }); });
  if (!F.auth.currentUser) await auth.signInAnonymously(F.auth);
  S.me = F.auth.currentUser.uid;
  F.db = fs.initializeFirestore(F.app, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) });
}
const rcol = (code) => F.fs.collection(F.db, 'groups', code, 'restaurants');
const rdoc = (code, id) => F.fs.doc(F.db, 'groups', code, 'restaurants', id);
const gdoc = (code) => F.fs.doc(F.db, 'groups', code);
const mdoc = (code, u) => F.fs.doc(F.db, 'groups', code, 'members', u);
const udoc = (u) => F.fs.doc(F.db, 'users', u);
const fire = (p) => Promise.resolve(p).catch((e) => { console.error(e); toast('Speichern fehlgeschlagen: ' + (e.code || e.message)); });
function toFs(patch) {
  const p = {};
  for (const [k, v] of Object.entries(patch)) p[k] = v === DEL ? F.fs.deleteField() : v;
  return p;
}
const byId = (id) => S.list.find((r) => r.id === id);
const db = {
  add(data, code = S.settings.active) {
    const id = uid(20), t = now();
    fire(F.fs.setDoc(rdoc(code, id), {
      name: '', cuisine: '', group: '', address: '', mapsUrl: '', geo: null, price: 0, hints: '', status: 'wish',
      log: {}, createdAt: t, updatedAt: t, triedAt: null, deletedAt: null, ...data,
    }));
    return id;
  },
  patch(id, patch, code = S.settings.active) { fire(F.fs.updateDoc(rdoc(code, id), toFs({ ...patch, updatedAt: now() }))); },
  hardDelete(id, code = S.settings.active) { fire(F.fs.deleteDoc(rdoc(code, id))); },
};

// ---------- Abos (aktive Bibliothek, Namen) ----------
const subs = { rest: null, group: null, members: null, users: new Map() };
function stopLibrarySubs() {
  for (const k of ['rest', 'group', 'members']) { if (subs[k]) subs[k](); subs[k] = null; }
}
function watchUser(u) {
  if (!u || subs.users.has(u)) return;
  subs.users.set(u, F.fs.onSnapshot(udoc(u), (snap) => {
    if (snap.exists() && snap.data().name && S.names[u] !== snap.data().name) { S.names[u] = snap.data().name; saveNames(); render(); }
  }, () => {}));
}
function openLibrary(code) {
  stopLibrarySubs();
  if (!code) { renderOnboarding(); return; }
  S.settings.active = code; saveSettings();
  S.list = []; S.loaded = false; S.lib = null; S.filter = 'Alle'; S.expanded.clear();
  render();
  subs.rest = F.fs.onSnapshot(rcol(code), { includeMetadataChanges: true }, (snap) => {
    S.list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    S.sync.pending = snap.docs.filter((d) => d.metadata.hasPendingWrites).length;
    S.sync.fromCache = snap.metadata.fromCache;
    S.sync.error = null;
    S.loaded = true;
    for (const r of S.list) for (const e of Object.values(r.log || {})) watchUser(e.by);
    if (!S.purged.has(code) && !snap.metadata.fromCache) { S.purged.add(code); purgeTrash(code); }
    render();
    scheduleGeoWork();
    handlePendingShare();
  }, (err) => { S.sync.error = err; renderSync(); });
  subs.group = F.fs.onSnapshot(gdoc(code), (snap) => {
    if (snap.exists()) {
      S.lib = snap.data();
      const l = S.settings.libs.find((x) => x.code === code);
      if (l && l.name !== S.lib.name) { l.name = S.lib.name; saveSettings(); }
      render();
    } else if (!snap.metadata.fromCache) {
      onLibraryMissing(code);
    }
  }, () => {});
  subs.members = F.fs.onSnapshot(F.fs.collection(F.db, 'groups', code, 'members'), (snap) => {
    snap.docs.forEach((d) => watchUser(d.id));
  }, () => {});
  const l = S.settings.libs.find((x) => x.code === code);
  if (l && !l.joined) { fire(F.fs.setDoc(mdoc(code, S.me), { joinedAt: now() }, { merge: true })); l.joined = true; saveSettings(); }
}
async function onLibraryMissing(code) {
  // Alte Gruppe aus Version 1 (ohne Namen) oder für alle gelöscht?
  if (code !== S.settings.active) return;
  await sleep(1500);
  if (code !== S.settings.active || S.lib) return;
  if (S.list.length) {
    promptText('Bibliothek benennen', 'Diese Bibliothek hat noch keinen Namen.', '', 'z. B. Gruppenfuttern', (name) => {
      fire(F.fs.setDoc(gdoc(code), { name, createdBy: S.me, createdAt: now() }));
    });
  } else {
    removeLibLocal(code);
    alertDialog('Bibliothek nicht mehr vorhanden', 'Diese Bibliothek wurde gelöscht und ist von deinem Handy entfernt.');
  }
}
function removeLibLocal(code) {
  S.settings.libs = S.settings.libs.filter((l) => l.code !== code);
  if (S.settings.active === code) S.settings.active = S.settings.libs[0]?.code || '';
  saveSettings();
  if (S.settings.active) openLibrary(S.settings.active); else { stopLibrarySubs(); renderOnboarding(); }
}

function purgeTrash(code) {
  const limit = now() - TRASH_DAYS * DAY;
  for (const r of S.list) if (r.deletedAt && r.deletedAt < limit) db.hardDelete(r.id, code);
}

async function checkAdmin() {
  if (!navigator.onLine) { S.isAdmin = Boolean(S.settings.isAdmin); return; }
  try {
    await F.fs.getDocsFromServer(F.fs.query(F.fs.collection(F.db, 'groups'), F.fs.limit(1)));
    S.isAdmin = true;
  } catch { S.isAdmin = false; }
  if (S.settings.isAdmin !== S.isAdmin) { S.settings.isAdmin = S.isAdmin; saveSettings(); }
  render();
}

function syncName() {
  if (!S.settings.name || S.settings.nameSynced === S.settings.name) return;
  fire(F.fs.setDoc(udoc(S.me), { name: S.settings.name, updatedAt: now() }).then(() => { S.settings.nameSynced = S.settings.name; saveSettings(); }));
  S.names[S.me] = S.settings.name; saveNames();
}

// ---------- Hintergrund: Standorte ermitteln ----------
let geoTimer = null, geoRunning = false;
function scheduleGeoWork() { clearTimeout(geoTimer); geoTimer = setTimeout(geoWork, 2500); }
async function geoWork() {
  if (geoRunning || !navigator.onLine) return;
  geoRunning = true;
  const code = S.settings.active;
  try {
    const todo = S.list.filter((r) => !r.deletedAt && !(r.geo && typeof r.geo.lat === 'number') && (r.address || r.mapsUrl)
      && (!r.geoTry || r.geoV !== GEO_V || now() - r.geoTry > 7 * DAY)).slice(0, 5);
    for (const r of todo) {
      if (code !== S.settings.active) break;
      let geo = null; const extra = {};
      try {
        let url = r.mapsUrl;
        if (url && isShortGoogle(url)) url = await resolveShortLink(url) || '';
        if (url) {
          const p = parseMapsUrl(url);
          geo = p.geo;
          if (!r.address && p.address) extra.address = p.address;
        }
        const addr = r.address || extra.address;
        if (!geo && addr) geo = await geocode(addr) || await geocode(`${r.name}, ${addr}`);
        if (geo && !r.address && !extra.address) extra.address = await reverseGeocode(geo).catch(() => '') || undefined;
      } catch (e) { console.warn('Geo', e); }
      if (extra.address === undefined) delete extra.address;
      db.patch(r.id, geo ? { geo, geoTry: now(), geoV: GEO_V, ...extra } : { geoTry: now(), geoV: GEO_V, ...extra }, code);
    }
  } finally { geoRunning = false; }
}

// ---------- Zurück-Taste: Pop-ups über den Verlauf schließen ----------
const Modal = { stack: [], skip: 0, pending: 0 };
function trackModal(onClose) {
  const entry = { onClose, done: false };
  Modal.stack.push(entry);
  if (Modal.skip) Modal.pending++; else history.pushState({ rtm: Modal.stack.length }, '');
  return (fromUi = true) => {
    if (entry.done) return;
    entry.done = true;
    const i = Modal.stack.indexOf(entry);
    if (i >= 0) { Modal.stack.splice(i, 1); if (fromUi) { Modal.skip++; history.back(); } }
    onClose();
  };
}
addEventListener('popstate', () => {
  if (Modal.skip) {
    Modal.skip--;
    if (!Modal.skip) while (Modal.pending) { Modal.pending--; history.pushState({ rtm: 1 }, ''); }
    return;
  }
  const entry = Modal.stack.pop();
  if (entry && !entry.done) { entry.done = true; entry.onClose(); }
});

// ---------- Start ----------
const appEl = $('#app');
const tabsEl = $('#tabs');
let pendingShare = null;

async function boot() {
  registerSW();
  const sp = new URLSearchParams(location.search);
  if (sp.has('share') || sp.has('text') || sp.has('url')) {
    pendingShare = [sp.get('title'), sp.get('text'), sp.get('url')].filter(Boolean).join('\n');
    history.replaceState(null, '', location.pathname);
  }
  appEl.innerHTML = '<div class="empty" style="padding-top:40vh">Lade …</div>';
  try {
    await initFirebase();
  } catch (e) {
    console.error(e);
    appEl.innerHTML = `<div class="onb"><h1>Keine Verbindung</h1><p>Beim allerersten Start braucht die App einmal Internet, danach geht alles auch offline.</p><p class="muted">${esc(e.code || e.message)}</p><button class="big-rate" id="retry">Erneut versuchen</button></div>`;
    $('#retry').onclick = () => location.reload();
    return;
  }
  addEventListener('online', () => { renderSync(); scheduleGeoWork(); checkAdmin(); });
  addEventListener('offline', renderSync);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshGps(); });
  if (!S.settings.name || !S.settings.libs.length) { renderOnboarding(); return; }
  startApp();
}

function startApp() {
  tabsEl.classList.remove('hidden');
  syncName();
  openLibrary(S.settings.active);
  checkAdmin();
  refreshGps();
}

function handlePendingShare() {
  if (!pendingShare || !S.loaded) return;
  const text = pendingShare; pendingShare = null;
  if (S.tab === 'hub') { S.tab = 'wish'; render(); }
  openEditor(null, text);
}

function registerSW() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
  let reloaded = false;
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded || Modal.stack.length) return;
    if (sessionStorage.getItem('rt.swReloaded')) return;
    reloaded = true;
    sessionStorage.setItem('rt.swReloaded', '1');
    location.reload();
  });
}

// ---------- Einrichtung: Name + erste Bibliothek ----------
function newGroupCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => chars[b % chars.length]).join('').match(/.{4}/g).join('-');
}
const cleanCode = (v) => {
  const c = String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.length === 12 ? c.match(/.{4}/g).join('-') : null;
};

function libraryFormHtml(mode) {
  return `
    <div class="seg" id="lf-mode"><button type="button" data-m="new" class="${mode === 'new' ? 'on' : ''}">Neue Bibliothek</button><button type="button" data-m="join" class="${mode === 'join' ? 'on' : ''}">Beitreten</button></div>
    <div class="field ${mode === 'new' ? '' : 'hidden'}" id="lf-new"><label for="lf-name">Name der Bibliothek</label><input id="lf-name" placeholder="z. B. Gruppenfuttern" autocomplete="off"></div>
    <div class="field ${mode === 'join' ? '' : 'hidden'}" id="lf-join"><label for="lf-code">Gruppencode</label><input id="lf-code" placeholder="XXXX-XXXX-XXXX" autocomplete="off" autocapitalize="characters" spellcheck="false" style="letter-spacing:2px;text-transform:uppercase"></div>
    <div class="warn hidden" id="lf-err"></div>`;
}
function bindLibraryForm(el, onDone) {
  let mode = $('#lf-mode .on', el).dataset.m;
  $('#lf-mode', el).addEventListener('click', (e) => {
    const b = e.target.closest('[data-m]'); if (!b) return;
    mode = b.dataset.m;
    $$('#lf-mode button', el).forEach((x) => x.classList.toggle('on', x === b));
    $('#lf-new', el).classList.toggle('hidden', mode !== 'new');
    $('#lf-join', el).classList.toggle('hidden', mode !== 'join');
  });
  const err = (t) => { const w = $('#lf-err', el); w.textContent = t; w.classList.toggle('hidden', !t); return false; };
  return async () => {
    err('');
    if (mode === 'new') {
      const name = $('#lf-name', el).value.trim();
      if (!name) return err('Bitte gib der Bibliothek einen Namen.');
      const code = newGroupCode();
      fire(F.fs.setDoc(gdoc(code), { name, createdBy: S.me, createdAt: now() }));
      return onDone(code, name, true);
    }
    const code = cleanCode($('#lf-code', el).value);
    if (!code) return err('Der Code hat 12 Zeichen, z. B. ABCD-EFGH-JKLM.');
    const known = S.settings.libs.find((l) => l.code === code);
    if (known) return onDone(code, known.name, false);
    if (!navigator.onLine) return err('Zum Beitreten brauchst du Internet.');
    try {
      const snap = await F.fs.getDocFromServer(gdoc(code));
      if (!snap.exists()) return err('Keine Bibliothek mit diesem Code gefunden.');
      return onDone(code, snap.data().name, false);
    } catch (e) { return err('Beitreten fehlgeschlagen: ' + (e.code || e.message)); }
  };
}
function addLibLocal(code, name) {
  if (!S.settings.libs.find((l) => l.code === code)) S.settings.libs.push({ code, name });
  if (!S.settings.active) S.settings.active = code;
  saveSettings();
}

function renderOnboarding() {
  tabsEl.classList.add('hidden');
  // Wer schon eine Bibliothek hat (z. B. aus Version 1), wird nur nach dem Namen gefragt
  const hasLib = S.settings.libs.length > 0;
  appEl.innerHTML = `
    <div class="onb">
      <img class="logo" src="icons/icon-192.png" alt="">
      <h1>${hasLib ? 'Wie heißt du?' : 'Restaurant Tracker'}</h1>
      <p>${hasLib ? 'Neu in dieser Version: Bei Bewertungen und Notizen steht jetzt, von wem sie sind. Deine Bibliothek bleibt, wie sie ist.' : 'Restaurants sammelt ihr in Bibliotheken. Wer eine anlegt, teilt den Gruppencode mit den anderen.'}</p>
      <div class="field"><label for="onb-name">Dein Name</label><input id="onb-name" value="${esc(S.settings.name)}" placeholder="z. B. Robin" autocomplete="nickname"></div>
      ${hasLib ? '<div class="warn hidden" id="lf-err"></div>' : libraryFormHtml('join')}
      <button class="big-rate" id="onb-go">${hasLib ? 'Weiter' : "Los geht's"}</button>
    </div>`;
  if (hasLib) {
    $('#onb-go').onclick = () => {
      const name = $('#onb-name').value.trim();
      if (!name) { const w = $('#lf-err'); w.textContent = 'Bitte gib deinen Namen ein, so sehen dich die anderen.'; w.classList.remove('hidden'); $('#onb-name').focus(); return; }
      S.settings.name = name; saveSettings();
      startApp();
    };
    return;
  }
  const submit = bindLibraryForm(appEl, (code, name, isNew) => {
    addLibLocal(code, name);
    S.settings.active = code; saveSettings();
    startApp();
    if (isNew) setTimeout(() => { S.tab = 'hub'; S.zView = 'main'; render(); openLibraryActions(code); }, 400);
    return true;
  });
  $('#onb-go').onclick = async () => {
    const name = $('#onb-name').value.trim();
    if (!name) { const w = $('#lf-err'); w.textContent = 'Bitte gib deinen Namen ein, so sehen dich die anderen.'; w.classList.remove('hidden'); $('#onb-name').focus(); return; }
    S.settings.name = name; saveSettings();
    $('#onb-go').disabled = true;
    await submit();
    $('#onb-go') && ($('#onb-go').disabled = false);
  };
}

// ---------- Darstellung ----------
const TAB_TITLES = { wish: 'Wunschliste', tried: 'Getestet', hub: 'Zentrale' };
function render() {
  if (!S.settings.active || !F.db) return;
  renderTabs();
  if (S.tab === 'hub') renderHub(); else renderList();
}
function renderTabs() {
  tabsEl.innerHTML = ['wish', 'tried', 'hub'].map((t) =>
    `<button data-tab="${t}" class="${S.tab === t ? 'on' : ''}" aria-label="${TAB_TITLES[t]}">${icon(t)}</button>`).join('');
}
tabsEl.addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]'); if (!b) return;
  if (S.zClose) S.zClose();
  if (S.tab === b.dataset.tab) { scrollTo({ top: 0, behavior: 'smooth' }); return; }
  S.tab = b.dataset.tab; S.filter = 'Alle';
  render(); scrollTo({ top: 0 });
});

function syncHtml() {
  let cls = 'ok', txt = 'Synchron';
  if (S.sync.error) { cls = 'err'; txt = 'Fehler'; }
  else if (!navigator.onLine) { cls = 'wait'; txt = S.sync.pending ? `Offline · ${S.sync.pending}` : 'Offline'; }
  else if (S.sync.pending) { cls = 'wait'; txt = `${S.sync.pending} ausstehend`; }
  return `<div class="sync ${cls}" id="sync"><span class="dot"></span>${txt}</div>`;
}
function renderSync() { const el = $('#sync'); if (el) el.outerHTML = syncHtml(); }
const libSwitchHtml = () => `<button class="lib-switch" data-act="libs" aria-label="Bibliothek wechseln"><span>${esc(S.lib?.name || activeLib()?.name || 'Bibliothek')}</span>${icon('chev')}</button>`;
const visible = () => S.list.filter((r) => !r.deletedAt);

function renderList() {
  const status = S.tab;
  const q = norm(S.query).trim();
  let items = visible().filter((r) => r.status === status);
  const groupsPresent = [...new Set(items.map(groupOf))].sort(groupSort);
  if (S.filter !== 'Alle' && !groupsPresent.includes(S.filter)) S.filter = 'Alle';
  if (q) items = items.filter((r) => norm(`${r.name} ${r.cuisine} ${r.address} ${r.hints}`).includes(q));
  if (S.filter !== 'Alle') items = items.filter((r) => groupOf(r) === S.filter);
  let unknown = [];
  if (S.radius) {
    unknown = items.filter((r) => distanceOf(r) === null);
    items = items.filter((r) => { const d = distanceOf(r); return d !== null && d <= S.radius; });
  }
  const byGroup = new Map();
  for (const r of items) { const g = groupOf(r); if (!byGroup.has(g)) byGroup.set(g, []); byGroup.get(g).push(r); }
  const groups = [...byGroup.keys()].sort(groupSort);
  const sorter = S.radius ? (a, b) => distanceOf(a) - distanceOf(b) : (a, b) => collator.compare(a.name, b.name);

  const focused = document.activeElement && document.activeElement.id === 'search';
  const chips = ['Alle', ...groupsPresent];
  appEl.innerHTML = `
    <header id="top">
      <div class="top-row">
        <div style="flex:1;min-width:0"><h1>${TAB_TITLES[status]}</h1>${libSwitchHtml()}</div>
        ${syncHtml()}
        <button class="icon-btn" data-act="search" aria-label="Suchen">${icon('search')}</button>
        <button class="icon-btn" data-act="add" aria-label="Restaurant hinzufügen">${icon('plus')}</button>
      </div>
      ${S.searchOpen ? `<input id="search" type="search" placeholder="Name, Küche, Adresse …" value="${esc(S.query)}" autocomplete="off">` : ''}
      <div class="chips-wrap">
        <div class="chips">
          ${S.radius ? `<button class="chip radius" data-act="clear-radius" aria-label="Entfernungsfilter entfernen">≤ ${S.radius} km ${icon('x')}</button>` : ''}
          ${chips.length > 1 ? chips.map((g) => `<button class="chip ${S.filter === g ? 'on' : ''}" data-filter="${esc(g)}">${esc(g)}</button>`).join('') : ''}
        </div>
        <button class="filter-btn ${S.radius ? 'on' : ''}" data-act="radius" aria-label="Entfernung filtern">${icon('filter')}</button>
      </div>
    </header>
    <main>
      ${!S.loaded ? '<div class="empty">Lade …</div>' : (items.length || unknown.length) ? groups.map((g) => `
        <div class="group-h"><h2>${esc(g)}</h2><span>${byGroup.get(g).length}</span></div>
        ${byGroup.get(g).sort(sorter).map(cardHtml).join('')}
      `).join('') + (unknown.length ? `<div class="group-h unknown"><h2>Entfernung unbekannt</h2><span>${unknown.length}</span></div>${unknown.sort((a, b) => collator.compare(a.name, b.name)).map(cardHtml).join('')}` : '')
      : emptyHtml(status, q)}
    </main>`;
  if (focused) { const s = $('#search'); s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
}
function groupSort(a, b) { if (a === OTHER) return 1; if (b === OTHER) return -1; return collator.compare(a, b); }

function emptyHtml(status, q) {
  if (q) return `<div class="empty"><b>Nichts gefunden</b>Kein Restaurant passt zu „${esc(S.query)}“.</div>`;
  if (S.radius) return `<div class="empty"><b>Nichts im Umkreis</b>Im Umkreis von ${S.radius} km um ${esc(refLabel())} liegt hier nichts.<br><button class="pill" data-act="clear-radius">Filter entfernen</button></div>`;
  if (status === 'wish') return `<div class="empty"><b>Noch nichts auf der Wunschliste</b>Restaurants, die ihr ausprobieren wollt, landen hier.<br><button class="pill solid" data-act="add">${icon('plus')} Restaurant hinzufügen</button></div>`;
  return `<div class="empty"><b>Noch nichts getestet</b>Tippe auf der Wunschliste auf den grünen Haken, wenn ihr dort wart.</div>`;
}

function distHtml(r) {
  const d = distanceOf(r);
  return `<span class="dist">${icon('pin')}${d === null ? 'unbekannt' : `${Math.max(1, Math.ceil(d))} km`}</span>`;
}

function cardHtml(r) {
  const st = stats(r);
  const open = S.expanded.has(r.id);
  const sub = [esc(r.cuisine || 'Küche offen'), r.price ? `<span class="price">${PRICE[r.price]}</span>` : '', distHtml(r)].filter(Boolean).join(' · ');
  const lastNote = logList(r).find((e) => e.t);
  const hintText = r.hints ? `<b>Hinweis:</b> ${esc(r.hints)}` : lastNote ? `<b>Zuletzt:</b> ${esc(lastNote.t)}` : '';
  const rating = st.n
    ? `<div class="rate-row">
        <div class="score">
          <div class="score-num">${fmtNum(st.avg)}<small>/10</small></div>
          <div class="bar"><i style="width:${(st.avg * 10).toFixed(0)}%"></i></div>
          <div class="score-meta">Ø aus ${st.n} ${st.n === 1 ? 'Bewertung' : 'Bewertungen'}</div>
        </div>
        <button class="pill" data-act="rate">${icon('star')} Bewerten</button>
      </div>`
    : `<button class="big-rate" data-act="rate">${icon('star')} Bewerten</button>`;
  return `
  <article class="card" data-id="${r.id}">
    <div class="card-head">
      <h3 class="card-name">${esc(r.name)}</h3>
      <button class="icon-btn card-gear" data-act="edit" aria-label="Bearbeiten">${icon('gear')}</button>
    </div>
    <div class="card-sub">${sub}</div>
    ${rating}
    ${hintText && !open ? `<div class="hint">${hintText}</div>` : ''}
    ${open ? detailsHtml(r) : ''}
    <div class="card-actions">
      <button class="pill" data-act="nav">${icon('nav')} Navigieren</button>
      <button class="round-btn" data-act="share" aria-label="Teilen">${icon('share')}</button>
      <span class="spacer"></span>
      ${r.status === 'wish' ? `<button class="done-btn" data-act="done" aria-label="Waren wir – nach Getestet verschieben">${icon('check')}</button>` : ''}
    </div>
  </article>`;
}

function detailsHtml(r) {
  const logs = logList(r);
  return `<div class="details">
    ${r.address ? `<h3>Adresse</h3><div class="det-text">${esc(r.address)}</div>` : ''}
    ${r.hints ? `<h3>Hinweise</h3><div class="det-text">${esc(r.hints)}</div>` : ''}
    <h3>Bewertungen und Notizen</h3>
    ${logs.length ? logs.map((e) => `
      <div class="log-item">
        <div class="log-v ${isRating(e) ? '' : 'note'}">${isRating(e) ? e.v : icon('note')}</div>
        <div class="log-body">${e.t ? `<div>${esc(e.t)}</div>` : ''}<div class="log-meta">${fmtDate(e.at)} · ${esc(nameOf(e.by))}</div></div>
        ${e.by && e.by === S.me ? `<button class="log-x" data-act="dellog" data-log="${e.id}" aria-label="Eigenen Eintrag löschen">${icon('x')}</button>` : ''}
      </div>`).join('') : '<div class="muted">Noch keine Einträge.</div>'}
    <button class="pill add-note" data-act="note">${icon('note')} Notiz hinzufügen</button>
  </div>`;
}

appEl.addEventListener('input', (e) => {
  if (e.target.id === 'search') { S.query = e.target.value; renderList(); }
  if (e.target.id === 'rnd-r') {
    R.radius = Number(e.target.value);
    e.target.style.setProperty('--p', `${((R.radius - 5) / 95) * 100}%`);
    $('#rnd-rv').textContent = R.radius;
    const n = randomPool().length;
    const b = $('[data-act="r-go"]'); if (b) { b.disabled = !n; b.textContent = randomBtnLabel(n); }
  }
});
appEl.addEventListener('click', (e) => {
  const chip = e.target.closest('[data-filter]');
  if (chip) { S.filter = chip.dataset.filter; renderList(); return; }
  const actEl = e.target.closest('[data-act]');
  const card = e.target.closest('.card');
  const r = card && byId(card.dataset.id);
  if (!actEl) {
    if (card && r) { S.expanded.has(r.id) ? S.expanded.delete(r.id) : S.expanded.add(r.id); render(); }
    return;
  }
  const act = actEl.dataset.act;
  switch (act) {
    case 'search': S.searchOpen = !S.searchOpen; if (!S.searchOpen) S.query = ''; renderList(); if (S.searchOpen) $('#search').focus(); break;
    case 'add': openEditor(null); break;
    case 'edit': openEditor(r); break;
    case 'rate': openRating(r); break;
    case 'nav': navigate(r); break;
    case 'share': openShare(r); break;
    case 'done': markTried(r); break;
    case 'note': openNote(r); break;
    case 'dellog': deleteLog(r, actEl.dataset.log); break;
    case 'libs': openLibrarySwitcher(); break;
    case 'radius': openRadius(); break;
    case 'clear-radius': S.radius = null; render(); break;
    default: hubAction(act, actEl);
  }
});

// ---------- Aktionen auf der Kachel ----------
function markTried(r) {
  db.patch(r.id, { status: 'tried', triedAt: now() });
  toast(`„${r.name}“ ist jetzt unter Getestet`, 'Rückgängig', () => db.patch(r.id, { status: 'wish', triedAt: null }));
}
function deleteLog(r, logId) {
  const entry = r.log?.[logId]; if (!entry || entry.by !== S.me) return;
  db.patch(r.id, { ['log.' + logId]: DEL });
  toast(isRating(entry) ? `Bewertung ${entry.v} gelöscht` : 'Notiz gelöscht', 'Rückgängig', () => db.patch(r.id, { ['log.' + logId]: entry }));
}
function navigate(r) {
  if (!r.address && !r.mapsUrl && !r.geo) { alertDialog('Keine Adresse hinterlegt', 'Über das Zahnrad kannst du eine Adresse oder einen Karten-Link eintragen.'); return; }
  const label = [r.name, r.address].filter(Boolean).join(', ');
  const q = encodeURIComponent(label);
  let url;
  if (S.settings.maps === 'apple') {
    url = r.geo ? `https://maps.apple.com/?ll=${r.geo.lat},${r.geo.lng}&q=${encodeURIComponent(r.name)}` : `https://maps.apple.com/?q=${q}`;
  } else if (r.mapsUrl && /google|goo\.gl/.test(r.mapsUrl)) {
    url = r.mapsUrl;
  } else if (r.geo && !r.address) {
    url = `https://www.google.com/maps/search/?api=1&query=${r.geo.lat},${r.geo.lng}`;
  } else {
    url = `https://www.google.com/maps/search/?api=1&query=${q}`;
  }
  window.open(url, '_blank', 'noopener');
}

// ---------- Bewerten ----------
function todaysRating(r) {
  const today = dayKey(now());
  return Object.entries(r.log || {}).find(([, e]) => isRating(e) && e.by === S.me && dayKey(e.at) === today);
}
function openRating(r) {
  const existing = todaysRating(r);
  if (existing) {
    const [lid, e] = existing;
    const d = openDialog(`<h2>Heute schon bewertet</h2><p>Du hast „${esc(r.name)}“ heute schon mit ${e.v} bewertet. Pro Tag zählt eine Bewertung. Wenn du dich vertan hast, lösche sie und bewerte neu.</p>
      <div class="dlg-btns"><button class="primary" data-redo>Löschen und neu bewerten</button><button class="ghost" data-close>Abbrechen</button></div>`);
    $('[data-redo]', d.el).onclick = () => { db.patch(r.id, { ['log.' + lid]: DEL }); d.close(); setTimeout(() => openRating({ ...r, log: { ...r.log, [lid]: undefined } }), 260); };
    return;
  }
  const dlg = openDialog(`
    <h2>${esc(r.name)}</h2>
    <p>Du bewertest als ${esc(S.settings.name)}. Tippe eine Zahl.</p>
    <input class="dlg-note" id="rate-note" placeholder="Was gab's? (optional)" autocomplete="off">
    <div class="keypad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `<button data-v="${n}" class="${n === 10 ? 'ten' : ''}">${n}</button>`).join('')}</div>
    <div class="dlg-btns"><button class="ghost" data-close>Abbrechen</button></div>`);
  let saved = false;
  dlg.el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-v]'); if (!b || saved) return;
    saved = true;
    b.classList.add('hit');
    const v = Number(b.dataset.v);
    const t = $('#rate-note', dlg.el).value.trim();
    const id = uid(10);
    db.patch(r.id, { ['log.' + id]: { v, at: now(), by: S.me, ...(t ? { t } : {}) } });
    setTimeout(() => dlg.close(), 140);
    toast(`${r.name}: ${v} gespeichert`, 'Rückgängig', () => db.patch(r.id, { ['log.' + id]: DEL }));
  });
}
function openNote(r) {
  const dlg = openDialog(`
    <h2>Notiz zu ${esc(r.name)}</h2>
    <p>Was habt ihr gegessen, was sollte man beachten?</p>
    <textarea class="dlg-note" id="note-t" rows="4" placeholder="z. B. Pad Thai sehr scharf, Tisch draußen reservieren"></textarea>
    <div class="dlg-btns"><button class="green" id="note-save">Speichern</button><button class="ghost" data-close>Abbrechen</button></div>`);
  $('#note-t', dlg.el).focus();
  $('#note-save', dlg.el).onclick = () => {
    const t = $('#note-t', dlg.el).value.trim();
    if (!t) { dlg.close(); return; }
    db.patch(r.id, { ['log.' + uid(10)]: { t, at: now(), by: S.me } });
    S.expanded.add(r.id);
    dlg.close();
    toast('Notiz gespeichert');
  };
}

// ---------- Entfernungsfilter ----------
function openRadius() {
  let val = S.radius || 25;
  const ref = refPoint();
  const dlg = openDialog(`
    <button class="dlg-x" data-close aria-label="Abbrechen">${icon('x')}</button>
    <h2>Umkreis</h2>
    <p>${ref ? `Gemessen ab ${esc(refLabel())}` : 'Dein Standort ist noch nicht bekannt. Erlaube den Standortzugriff oder stelle in den Einstellungen einen festen Ort ein.'}</p>
    <div class="range-val"><span id="rv">${val}</span><small> km</small></div>
    <input type="range" class="big" id="rr" min="5" max="100" step="5" value="${val}" aria-label="Umkreis in Kilometern">
    <div class="range-ends"><span>5 km</span><span>100 km</span></div>
    <div class="dlg-btns"><button class="green" id="rgo">Suchen</button>${S.radius ? '<button class="ghost" id="rclear">Filter entfernen</button>' : ''}</div>`);
  const rr = $('#rr', dlg.el);
  const upd = () => { val = Number(rr.value); $('#rv', dlg.el).textContent = val; rr.style.setProperty('--p', `${((val - 5) / 95) * 100}%`); };
  upd(); rr.addEventListener('input', upd);
  $('#rgo', dlg.el).onclick = () => { S.radius = val; dlg.close(); render(); scrollTo({ top: 0 }); };
  $('#rclear', dlg.el)?.addEventListener('click', () => { S.radius = null; dlg.close(); render(); });
}

// ---------- Teilen ----------
function shareText(r) {
  const st = stats(r);
  const lines = [`🍽️ ${r.name}`];
  const meta = [r.cuisine, r.price ? `${PRICE[r.price]} (${PRICE_TEXT[r.price]} p. P.)` : ''].filter(Boolean).join(' · ');
  if (meta) lines.push(meta);
  lines.push(st.n ? `⭐ ${fmtNum(st.avg)}/10 (Ø aus ${st.n} ${st.n === 1 ? 'Bewertung' : 'Bewertungen'})` : (r.status === 'wish' ? 'Steht auf unserer Wunschliste' : 'Noch nicht bewertet'));
  if (r.hints) lines.push(`💡 ${r.hints}`);
  if (r.address) lines.push(`📍 ${r.address}`);
  const link = mapsLinkOf(r);
  if (link) lines.push(link);
  return lines.join('\n');
}
function mapsLinkOf(r) {
  if (r.mapsUrl) return r.mapsUrl;
  if (r.address) return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([r.name, r.address].join(', '))}`;
  if (r.geo) return `https://www.google.com/maps/search/?api=1&query=${r.geo.lat},${r.geo.lng}`;
  return '';
}
function openShare(r) {
  const dlg = openDialog(`
    <h2>${esc(r.name)} teilen</h2>
    <p>Als Bild der Kachel oder als Text, z. B. für WhatsApp.</p>
    <div class="dlg-btns"><button class="primary" id="sh-img">Als Bild teilen</button><button class="green" id="sh-txt">Als Text teilen</button><button class="ghost" data-close>Abbrechen</button></div>`);
  $('#sh-img', dlg.el).onclick = async () => {
    const text = shareText(r);
    try {
      const file = renderShareImage(r);
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        dlg.close();
        // Begleittext mit Karten-Link: viele Apps (z. B. WhatsApp) übernehmen ihn als Bildunterschrift
        const link = mapsLinkOf(r);
        const withText = { files: [file], title: r.name, ...(link ? { text: `${r.name}\n${link}` } : {}) };
        await navigator.share(navigator.canShare(withText) ? withText : { files: [file], title: r.name });
        return;
      }
      downloadFile(file); dlg.close(); toast('Bild gespeichert');
    } catch (e) { if (e.name === 'AbortError') return; dlg.close(); await copyText(text); }
  };
  $('#sh-txt', dlg.el).onclick = async () => {
    const text = shareText(r);
    dlg.close();
    if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    await copyText(text);
  };
}
async function copyText(text, msg = 'Text in die Zwischenablage kopiert') {
  try { await navigator.clipboard.writeText(text); toast(msg); return true; }
  catch { alertDialog('Kopieren nicht möglich', text.length > 600 ? text.slice(0, 600) + ' …' : text); return false; }
}
function downloadFile(file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
function renderShareImage(r) {
  const W = 1080, H = 1080, P = 80;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const font = (w, s) => `${w} ${s}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif`;
  g.fillStyle = '#121212'; g.fillRect(0, 0, W, H);
  const grad = g.createLinearGradient(0, 0, 0, H * 0.6); grad.addColorStop(0, 'rgba(30,215,96,0.35)'); grad.addColorStop(1, 'rgba(18,18,18,0)');
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  g.fillStyle = '#181818'; roundRect(g, 50, 170, W - 100, H - 290, 36); g.fill();
  g.fillStyle = '#b3b3b3'; g.font = font(700, 34); g.fillText('RESTAURANT TRACKER', P, 110);
  let y = 280;
  g.fillStyle = '#fff'; g.font = font(800, 76);
  for (const line of wrap(g, r.name, W - 2 * P - 20).slice(0, 2)) { g.fillText(line, P + 10, y); y += 88; }
  g.fillStyle = '#b3b3b3'; g.font = font(500, 40);
  g.fillText([groupOf(r), r.cuisine].filter((v, i, a) => v && a.indexOf(v) === i).join(' · ') + (r.price ? '   ' + PRICE[r.price] : ''), P + 10, y + 10);
  y += 140;
  const st = stats(r);
  if (st.n) {
    g.fillStyle = '#fff'; g.font = font(800, 200); g.fillText(fmtNum(st.avg), P + 4, y + 130);
    const wNum = g.measureText(fmtNum(st.avg)).width;
    g.fillStyle = '#b3b3b3'; g.font = font(700, 60); g.fillText('/10', P + 20 + wNum, y + 130);
    y += 180;
    g.fillStyle = '#4d4d4d'; roundRect(g, P + 10, y, W - 2 * P - 20, 14, 7); g.fill();
    g.fillStyle = '#1ed760'; roundRect(g, P + 10, y, (W - 2 * P - 20) * st.avg / 10, 14, 7); g.fill();
    y += 60; g.fillStyle = '#b3b3b3'; g.font = font(500, 34); g.fillText(`Ø aus ${st.n} ${st.n === 1 ? 'Bewertung' : 'Bewertungen'}`, P + 10, y);
  } else {
    g.fillStyle = '#fff'; g.font = font(800, 64); g.fillText(r.status === 'wish' ? 'Auf der Wunschliste' : 'Noch nicht bewertet', P + 10, y + 70);
  }
  if (r.address) {
    g.fillStyle = '#fff'; g.font = font(500, 34);
    const lines = wrap(g, '📍 ' + r.address, W - 2 * P - 20).slice(0, 2);
    let ay = H - 160 - (lines.length - 1) * 44;
    for (const l of lines) { g.fillText(l, P + 10, ay); ay += 44; }
  }
  const bin = atob(c.toDataURL('image/png').split(',')[1]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const safe = r.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'restaurant';
  return new File([bytes], `${safe}.png`, { type: 'image/png' });
}
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function wrap(g, text, max) {
  const words = String(text).split(/\s+/); const out = []; let line = '';
  for (const w of words) { const t = line ? line + ' ' + w : w; if (g.measureText(t).width > max && line) { out.push(line); line = w; } else line = t; }
  if (line) out.push(line); return out;
}

// ---------- Anlegen / Bearbeiten ----------
function openEditor(r, pasteText = '') {
  const isNew = !r;
  const d = r ? { ...r } : { name: '', cuisine: '', group: '', address: '', mapsUrl: '', geo: null, price: 0, hints: '', status: S.tab === 'tried' ? 'tried' : 'wish' };
  const apple = S.settings.maps === 'apple';
  const groupOpts = ['', ...Object.keys(GROUPS), OTHER];
  const sh = openSheet(isNew ? 'Neues Restaurant' : 'Bearbeiten', `
    ${isNew ? `<div class="paste"><p>${apple ? 'In Apple Karten auf „Teilen“ → „Link kopieren“ tippen und hier einfügen.' : 'In Google Maps auf „Teilen“ → „Link kopieren“ tippen und hier einfügen.'} Name, Adresse und Standort werden übernommen.</p><textarea id="f-paste" placeholder="${apple ? 'Apple-Karten-Link einfügen' : 'Google-Maps-Link einfügen'}"></textarea><div class="paste-status hidden" id="f-pstat"></div></div>` : ''}
    <div class="field"><label for="f-name">Name</label><input id="f-name" value="${esc(d.name)}" autocomplete="off" placeholder="z. B. Donna Mia"><div id="f-dup"></div></div>
    <div class="field"><label for="f-cuisine">Küche</label><input id="f-cuisine" value="${esc(d.cuisine)}" autocomplete="off" placeholder="z. B. Italienisch"><div class="sugg" id="f-sugg"></div></div>
    <div class="field"><label for="f-group">Oberkategorie</label><select id="f-group">${groupOpts.map((g) => `<option value="${esc(g)}" ${d.group === g ? 'selected' : ''}>${g ? esc(g) : 'Automatisch'}</option>`).join('')}</select></div>
    <div class="field"><label for="f-address">Adresse oder Karten-Link</label><input id="f-address" value="${esc(d.address || d.mapsUrl)}" autocomplete="off" placeholder="Straße, Ort"></div>
    <div class="field"><label>Preis pro Person</label><div class="seg" id="f-price">${PRICE.map((p, i) => `<button type="button" data-p="${i}" class="${d.price === i ? 'on' : ''}">${i ? p : '–'}</button>`).join('')}</div></div>
    <div class="field"><label for="f-hints">Hinweise</label><textarea id="f-hints" placeholder="z. B. schnell ausgebucht, 3 Wochen vorher reservieren">${esc(d.hints)}</textarea></div>
    <div class="field"><label>Liste</label><div class="seg" id="f-status"><button type="button" data-s="wish" class="${d.status === 'wish' ? 'on' : ''}">Wunschliste</button><button type="button" data-s="tried" class="${d.status === 'tried' ? 'on' : ''}">Getestet</button></div></div>
    ${isNew ? '' : `<button class="del-btn" id="f-del">Restaurant löschen</button>`}
  `, isNew ? 'Hinzufügen' : 'Speichern');
  const el = sh.el;
  const nameIn = $('#f-name', el), cuisIn = $('#f-cuisine', el), addrIn = $('#f-address', el), groupSel = $('#f-group', el);
  let cuisineTouched = Boolean(d.cuisine);
  let geoFromLink = false;
  const origAddress = r ? (r.address || r.mapsUrl || '') : '';

  const updGroupLabel = () => { groupSel.options[0].textContent = `Automatisch (${groupOf({ cuisine: cuisIn.value })})`; };
  const renderSugg = () => {
    const q = norm(cuisIn.value).trim();
    const used = [...new Set(S.list.map((x) => x.cuisine).filter(Boolean))];
    const all = [...new Set([...used, ...CUISINE_INDEX.map((c) => c[1]), ...EXTRA_CUISINES])];
    const list = (q ? all.filter((c) => norm(c).includes(q)) : [...COMMON_CUISINES, ...used]).filter((v, i, a) => a.indexOf(v) === i).slice(0, q ? 8 : 16);
    $('#f-sugg', el).innerHTML = list.map((c) => `<button type="button" data-c="${esc(c)}" class="${norm(c) === q ? 'on' : ''}">${esc(c)}</button>`).join('');
    updGroupLabel();
  };
  const checkDup = () => {
    const name = nameIn.value.trim(), box = $('#f-dup', el);
    if (name.length < 3) { box.innerHTML = ''; return; }
    const hit = visible().find((x) => x.id !== r?.id && similar({ name, address: addrIn.value }, x));
    box.innerHTML = hit ? `<div class="warn">Ähnlich: <b>${esc(hit.name)}</b> (${hit.status === 'wish' ? 'Wunschliste' : 'Getestet'}). Doppelt?<button type="button" data-open="${hit.id}">Öffnen</button></div>` : '';
  };
  const autoCuisine = () => { if (cuisineTouched) return; cuisIn.value = guessCuisine(nameIn.value); renderSugg(); };
  const pstat = (txt, ok) => { const s = $('#f-pstat', el); if (!s) return; s.textContent = txt; s.classList.toggle('hidden', !txt); s.classList.toggle('ok', Boolean(ok)); };
  renderSugg(); checkDup();

  nameIn.addEventListener('input', () => { checkDup(); autoCuisine(); });
  addrIn.addEventListener('input', checkDup);
  cuisIn.addEventListener('input', () => { cuisineTouched = true; renderSugg(); });

  let pasteSeq = 0;
  const handlePaste = async (text) => {
    const seq = ++pasteSeq;
    const p = parsePaste(text);
    const apply = (x) => {
      if (x.name && !nameIn.value.trim()) nameIn.value = x.name;
      if (x.address) addrIn.value = x.address;
      if (x.geo) { d.geo = x.geo; geoFromLink = true; }
    };
    if (p.name) nameIn.value = p.name;
    apply({ address: p.address, geo: p.geo });
    d.mapsUrl = p.mapsUrl;
    if (!addrIn.value && p.mapsUrl) addrIn.value = '';
    autoCuisine(); checkDup();
    if (!p.mapsUrl && !p.name) { pstat(''); return; }
    if (p.mapsUrl && isShortGoogle(p.mapsUrl) && !(p.name && p.geo)) {
      if (!navigator.onLine) { pstat('Offline: Der Link wird ausgewertet, sobald du wieder Internet hast.'); return; }
      if (!RESOLVER_URL) { pstat('Google-Kurzlinks werden noch nicht ausgewertet. Bitte Name und Adresse eintippen.'); return; }
      pstat('Link wird ausgewertet …');
      try {
        const full = await resolveShortLink(p.mapsUrl);
        if (seq !== pasteSeq) return;
        if (full) { const x = parseMapsUrl(full); apply(x); autoCuisine(); checkDup(); }
      } catch (e) { console.warn(e); }
    }
    if (seq !== pasteSeq) return;
    if (d.geo && !addrIn.value.trim() && navigator.onLine) {
      pstat('Adresse wird gesucht …');
      try { const a = await reverseGeocode(d.geo); if (seq === pasteSeq && a && !addrIn.value.trim()) addrIn.value = a; } catch { /* egal */ }
    }
    if (seq !== pasteSeq) return;
    const got = [nameIn.value.trim() && 'Name', addrIn.value.trim() && 'Adresse', d.geo && 'Standort'].filter(Boolean);
    pstat(got.length ? `Übernommen: ${got.join(', ')}` : 'Aus dem Link ließ sich nichts lesen. Bitte Name und Adresse eintippen.', got.length > 0);
    $('#f-paste', el).closest('.paste').style.borderColor = got.length ? 'var(--accent)' : '';
  };
  $('#f-paste', el)?.addEventListener('input', (e) => handlePaste(e.target.value));
  el.addEventListener('click', (e) => {
    const c = e.target.closest('[data-c]'); if (c) { cuisIn.value = c.dataset.c; cuisineTouched = true; renderSugg(); return; }
    const p = e.target.closest('[data-p]'); if (p) { d.price = Number(p.dataset.p); $$('#f-price button', el).forEach((b) => b.classList.toggle('on', b === p)); return; }
    const s = e.target.closest('[data-s]'); if (s) { d.status = s.dataset.s; $$('#f-status button', el).forEach((b) => b.classList.toggle('on', b === s)); return; }
    const o = e.target.closest('[data-open]'); if (o) { const t = byId(o.dataset.open); sh.close(); S.tab = t.status; S.expanded.add(t.id); render(); setTimeout(() => document.querySelector(`[data-id="${t.id}"]`)?.scrollIntoView({ block: 'center' }), 50); }
  });
  $('#f-del', el)?.addEventListener('click', () => {
    confirmDialog(`„${r.name}“ löschen?`, `Es landet in der Zentrale unter Historie und lässt sich ${TRASH_DAYS} Tage lang wiederherstellen.`, 'Löschen', 'danger', () => {
      db.patch(r.id, { deletedAt: now() });
      sh.close();
      toast(`„${r.name}“ gelöscht`, 'Rückgängig', () => db.patch(r.id, { deletedAt: null }));
    });
  });

  sh.onSave = () => {
    const name = nameIn.value.trim();
    if (!name) { nameIn.focus(); nameIn.style.borderColor = 'var(--danger)'; return false; }
    let address = addrIn.value.trim();
    let mapsUrl = d.mapsUrl || '';
    if (/^https?:\/\//.test(address)) {
      if (address !== mapsUrl) { mapsUrl = address; const x = parseMapsUrl(address); if (x.geo) { d.geo = x.geo; geoFromLink = true; } }
      address = '';
    }
    const data = { name, cuisine: cuisIn.value.trim(), group: groupSel.value, address, mapsUrl, price: d.price || 0, hints: $('#f-hints', el).value.trim(), status: d.status };
    if (isNew) {
      data.geo = d.geo || null;
      if (data.status === 'tried') data.triedAt = now();
      db.add(data);
      S.tab = data.status; render();
      toast(`„${name}“ hinzugefügt`);
    } else {
      const patch = {};
      for (const [k, v] of Object.entries(data)) if ((r[k] ?? '') !== v) patch[k] = v;
      const addrChanged = (address || mapsUrl) !== origAddress && (r.address || '') !== address;
      if (geoFromLink) patch.geo = d.geo;
      else if (addrChanged) { patch.geo = null; patch.geoTry = null; }
      if (patch.status === 'tried' && !r.triedAt) patch.triedAt = now();
      if (Object.keys(patch).length) db.patch(r.id, patch);
    }
    scheduleGeoWork();
    return true;
  };
  if (isNew && pasteText) { $('#f-paste', el).value = pasteText; handlePaste(pasteText); }
  else if (isNew) setTimeout(() => $('#f-paste', el)?.focus(), 300);
}

// ---------- Bibliotheken ----------
function openLibrarySwitcher() {
  const libs = [...S.settings.libs].sort((a, b) => collator.compare(a.name || '', b.name || ''));
  const sh = openSheet('Bibliothek wechseln', `
    <div>${libs.map((l) => `<button class="lib-row" data-lib="${esc(l.code)}"><span class="t"><b>${esc(l.name || 'Ohne Namen')}</b><span>${esc(l.code)}</span></span>${l.code === S.settings.active ? `<span class="ok">${icon('check')}</span>` : ''}</button>`).join('')}</div>
    <button class="big-rate" data-addlib style="margin-top:18px">${icon('plus')} Bibliothek hinzufügen</button>
    <button class="pill" data-manage style="margin-top:12px;width:100%;justify-content:center">Bibliotheken verwalten</button>`, null);
  sh.el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-lib]');
    if (b) { sh.close(); if (b.dataset.lib !== S.settings.active) { openLibrary(b.dataset.lib); toast(`Bibliothek „${libName(b.dataset.lib)}“`); } return; }
    if (e.target.closest('[data-addlib]')) { sh.close(); setTimeout(openAddLibrary, 280); return; }
    if (e.target.closest('[data-manage]')) { sh.close(); S.tab = 'hub'; render(); setTimeout(() => goHub('settings'), 50); }
  });
}
function openAddLibrary() {
  const sh = openSheet('Bibliothek hinzufügen', `<p class="muted" style="margin-top:12px">Erstelle eine neue Bibliothek oder tritt mit einem Gruppencode einer bestehenden bei.</p>${libraryFormHtml('new')}`, 'Fertig');
  const submit = bindLibraryForm(sh.el, (code, name, isNew) => {
    addLibLocal(code, name);
    sh.close();
    openLibrary(code);
    toast(isNew ? `„${name}“ erstellt` : `„${name}“ beigetreten`);
    if (isNew) setTimeout(() => openLibraryActions(code), 400);
    return true;
  });
  sh.onSave = () => { submit(); return false; };
}
async function openLibraryActions(code) {
  const l = S.settings.libs.find((x) => x.code === code); if (!l) return;
  let creator = code === S.settings.active ? S.lib?.createdBy : null;
  if (!creator) { try { const s = await F.fs.getDoc(gdoc(code)); creator = s.exists() ? s.data().createdBy : null; } catch { /* offline */ } }
  const mine = creator === S.me;
  const d = openDialog(`
    <button class="dlg-x" data-close aria-label="Schließen">${icon('x')}</button>
    <h2>${esc(l.name || 'Bibliothek')}</h2>
    <p>Gruppencode zum Teilen</p>
    <div class="code-box">${esc(code)}</div>
    <div class="dlg-btns">
      <button class="green" data-a="share-code">Code teilen</button>
      <button class="primary" data-a="share">Bibliothek teilen</button>
      ${code !== S.settings.active ? '<button class="primary" data-a="open">Öffnen</button>' : ''}
      <button class="ghost" data-a="rename" style="color:#fff">Umbenennen</button>
      <button class="ghost" data-a="leave" style="color:var(--danger)">Verlassen</button>
      ${mine || S.isAdmin ? '<button class="ghost" data-a="delete" style="color:var(--danger)">Für alle löschen</button>' : ''}
    </div>`);
  d.el.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    if (a === 'share-code') {
      if (navigator.share) { try { await navigator.share({ text: code }); } catch { /* abgebrochen */ } } else copyText(code, 'Code kopiert');
    } else if (a === 'share') {
      const text = `Tritt meiner Restaurant-Bibliothek „${l.name}“ bei:\n1. App öffnen: ${location.origin}${location.pathname}\n2. Zum Startbildschirm hinzufügen und von dort starten\n3. „Beitreten“ wählen und Code eingeben: ${code}`;
      if (navigator.share) { try { await navigator.share({ text }); } catch { /* abgebrochen */ } } else copyText(text);
    } else if (a === 'open') { d.close(); openLibrary(code); S.tab = 'wish'; render(); }
    else if (a === 'rename') {
      d.close();
      setTimeout(() => promptText('Bibliothek umbenennen', 'Der neue Name gilt für alle Mitglieder.', l.name, 'Name', (name) => {
        fire(F.fs.updateDoc(gdoc(code), { name }));
        l.name = name; saveSettings(); render();
      }), 260);
    } else if (a === 'leave') {
      d.close();
      setTimeout(() => confirmDialog(`„${l.name}“ verlassen?`, 'Die Bibliothek verschwindet von deinem Handy. Für die anderen bleibt alles erhalten. Mit dem Code kannst du jederzeit wieder beitreten.', 'Verlassen', 'danger', () => {
        fire(F.fs.deleteDoc(mdoc(code, S.me)));
        removeLibLocal(code);
        toast(`„${l.name}“ verlassen`);
      }), 260);
    } else if (a === 'delete') {
      d.close();
      setTimeout(() => confirmDialog(`„${l.name}“ für alle löschen?`, 'Alle Restaurants, Bewertungen und Notizen dieser Bibliothek werden für alle Mitglieder gelöscht.', 'Weiter', 'danger', () => {
        setTimeout(() => confirmDialog('Wirklich endgültig löschen?', 'Das lässt sich nicht rückgängig machen.', 'Endgültig löschen', 'danger', () => deleteLibraryForAll(code, l.name)), 260);
      }), 260);
    }
  });
}
async function deleteLibraryForAll(code, name) {
  if (!navigator.onLine) { alertDialog('Keine Verbindung', 'Zum Löschen einer Bibliothek brauchst du Internet.'); return; }
  try {
    const [rest, mem] = await Promise.all([F.fs.getDocsFromServer(rcol(code)), F.fs.getDocsFromServer(F.fs.collection(F.db, 'groups', code, 'members'))]);
    const refs = [...rest.docs.map((x) => x.ref), ...mem.docs.map((x) => x.ref)];
    for (let i = 0; i < refs.length; i += 400) {
      const b = F.fs.writeBatch(F.db);
      refs.slice(i, i + 400).forEach((ref) => b.delete(ref));
      await b.commit();
    }
    await F.fs.deleteDoc(gdoc(code));
    if (S.settings.libs.find((l) => l.code === code)) removeLibLocal(code);
    toast(`„${name}“ gelöscht`);
    if (S.zView === 'admin') renderHub();
  } catch (e) { alertDialog('Löschen fehlgeschlagen', e.code || e.message); }
}

// ---------- Übertragen ----------
const T = { target: '', mode: 'copy', sel: new Set(), opt: { ratings: true, comments: true, notes: true, hints: true, names: true } };
function transferEntry(r) {
  const log = {};
  for (const e of Object.values(r.log || {})) {
    const by = T.opt.names ? (e.by || null) : null;
    if (isRating(e)) {
      if (T.opt.ratings) log[uid(10)] = { v: e.v, at: e.at, by, ...(T.opt.comments && e.t ? { t: e.t } : {}) };
      else if (T.opt.comments && e.t) log[uid(10)] = { t: e.t, at: e.at, by };
    } else if (T.opt.notes && e.t) log[uid(10)] = { t: e.t, at: e.at, by };
  }
  const t = now();
  return {
    name: r.name, cuisine: r.cuisine || '', group: r.group || '', address: r.address || '', mapsUrl: r.mapsUrl || '',
    geo: r.geo || null, price: r.price || 0, hints: T.opt.hints ? (r.hints || '') : '', status: r.status, log,
    createdAt: t, updatedAt: t, triedAt: r.triedAt || null, deletedAt: null, copiedFrom: { code: S.settings.active, id: r.id },
  };
}
function runTransfer() {
  const src = S.settings.active, target = T.target;
  const items = visible().filter((r) => T.sel.has(r.id));
  const created = items.map((r) => db.add(transferEntry(r), target));
  const moved = [];
  if (T.mode === 'move') for (const r of items) { db.patch(r.id, { deletedAt: now(), movedTo: target }, src); moved.push(r.id); }
  S.lastTransfer = { src, target, created, moved, mode: T.mode, at: now() };
  T.sel.clear();
  const verb = T.mode === 'move' ? 'verschoben' : 'kopiert';
  toast(`${items.length} nach „${libName(target)}“ ${verb}`, 'Rückgängig', undoTransfer);
  renderHub();
}
function undoTransfer() {
  const lt = S.lastTransfer; if (!lt) return;
  lt.created.forEach((id) => db.hardDelete(id, lt.target));
  lt.moved.forEach((id) => db.patch(id, { deletedAt: null, movedTo: DEL }, lt.src));
  S.lastTransfer = null;
  toast('Übertragung rückgängig gemacht');
  if (S.tab === 'hub') renderHub();
}
function hubTransfer() {
  const others = S.settings.libs.filter((l) => l.code !== S.settings.active);
  if (!others.length) return `<div class="z-banner">Zum Übertragen brauchst du eine zweite Bibliothek. Lege eine an oder tritt einer bei.</div><button class="big-rate" data-act="z-addlib">${icon('plus')} Bibliothek hinzufügen</button>`;
  if (!others.find((l) => l.code === T.target)) T.target = others[0].code;
  const items = visible().sort((a, b) => collator.compare(a.name, b.name));
  for (const id of [...T.sel]) if (!items.find((r) => r.id === id)) T.sel.delete(id);
  const all = items.length && items.every((r) => T.sel.has(r.id));
  const lt = S.lastTransfer && now() - S.lastTransfer.at < UNDO_MS ? S.lastTransfer : null;
  const sw = (k, label, sub = '') => `<label class="switch-row"><span>${label}${sub ? `<small>${sub}</small>` : ''}</span><span class="switch"><input type="checkbox" data-opt="${k}" ${T.opt[k] ? 'checked' : ''}><i></i></span></label>`;
  return `
    ${lt ? `<div class="z-banner">Zuletzt ${lt.created.length} ${lt.mode === 'move' ? 'verschoben' : 'kopiert'} nach „${esc(libName(lt.target))}“. <button class="pill" data-act="z-undo-transfer" style="margin-top:8px">${icon('restore')} Rückgängig machen</button></div>` : ''}
    <div class="sec-h">Von „${esc(libName(S.settings.active))}“ nach</div>
    <div class="chips" style="padding-top:0">${others.map((l) => `<button class="chip ${T.target === l.code ? 'on' : ''}" data-act="t-target" data-code="${esc(l.code)}">${esc(l.name || l.code)}</button>`).join('')}</div>
    <div class="sec-h">Art</div>
    <div class="seg"><button data-act="t-mode" data-m="copy" class="${T.mode === 'copy' ? 'on' : ''}">Kopieren</button><button data-act="t-mode" data-m="move" class="${T.mode === 'move' ? 'on' : ''}">Verschieben</button></div>
    <div class="sec-h">Was mitkommt</div>
    <div class="z-list">
      ${sw('ratings', 'Bewertungen', 'Die Noten')}
      ${sw('comments', 'Kommentare', 'Text zu einer Bewertung („Was gab’s?“)')}
      ${sw('notes', 'Notizen', 'Einzelne Notizen ohne Note')}
      ${sw('hints', 'Hinweise', 'z. B. „3 Wochen vorher reservieren“')}
      ${sw('names', 'Mit Namen', 'Aus: Einträge erscheinen als „Anonym“')}
    </div>
    <div class="sec-h">Restaurants (${T.sel.size} von ${items.length})</div>
    <div class="z-list">
      <button class="pick-row ${all ? 'on' : ''}" data-act="t-all"><span class="pick-t"><b>Alle auswählen</b></span><span class="box">${icon('check')}</span></button>
      ${items.map((r) => { const st = stats(r); return `<button class="pick-row ${T.sel.has(r.id) ? 'on' : ''}" data-act="t-pick" data-id2="${r.id}">
        <span class="pick-avg ${st.n ? '' : 'none'}">${st.n ? fmtNum(st.avg) : '–'}</span>
        <span class="pick-t"><b>${esc(r.name)}</b><span>${esc([r.cuisine, PRICE[r.price || 0]].filter(Boolean).join(' · ') || (r.status === 'wish' ? 'Wunschliste' : 'Getestet'))}</span></span>
        <span class="box">${icon('check')}</span></button>`; }).join('')}
    </div>
    <div class="sticky-spacer"></div>
    <div class="sticky-bottom"><button class="big-rate green" data-act="t-run" ${T.sel.size ? '' : 'disabled'}>${T.sel.size} ${T.sel.size === 1 ? 'Restaurant' : 'Restaurants'} ${T.mode === 'move' ? 'verschieben' : 'kopieren'}</button></div>`;
}

// ---------- Wohin heute? (Zufallsgenerator) ----------
const R = { list: 'wish', groups: new Set(), radiusOn: false, radius: 25, pick: null };
function randomPool() {
  return visible().filter((r) => (R.list === 'both' || r.status === R.list)
    && (!R.groups.size || R.groups.has(groupOf(r)))
    && (!R.radiusOn || (() => { const d = distanceOf(r); return d !== null && d <= R.radius; })()));
}
const randomBtnLabel = (n) => n ? `Restaurant raussuchen (${n} zur Auswahl)` : 'Kein Restaurant passt';
function hubRandom() {
  const base = visible().filter((r) => R.list === 'both' || r.status === R.list);
  const groups = [...new Set(base.map(groupOf))].sort(groupSort);
  for (const g of [...R.groups]) if (!groups.includes(g)) R.groups.delete(g);
  const pool = randomPool();
  // Das gezogene Restaurant bleibt sichtbar, auch wenn es nach dem Bewerten oder Abhaken nicht mehr zum Filter passt
  const pick = R.pick && visible().find((r) => r.id === R.pick);
  const ref = refPoint();
  return `
    <div class="sec-h">Aus welcher Liste?</div>
    <div class="seg">
      <button data-act="r-list" data-l="wish" class="${R.list === 'wish' ? 'on' : ''}">Wunschliste</button>
      <button data-act="r-list" data-l="tried" class="${R.list === 'tried' ? 'on' : ''}">Getestet</button>
      <button data-act="r-list" data-l="both" class="${R.list === 'both' ? 'on' : ''}">Beide</button>
    </div>
    <div class="sec-h">Welche Küche?</div>
    <div class="chips wrap">
      <button class="chip ${R.groups.size ? '' : 'on'}" data-act="r-group" data-g="Alle">Alle</button>
      ${groups.map((g) => `<button class="chip ${R.groups.has(g) ? 'on' : ''}" data-act="r-group" data-g="${esc(g)}">${esc(g)}</button>`).join('')}
    </div>
    <div class="sec-h">Umkreis</div>
    <div class="z-list pad">
      <label class="switch-row" style="padding:0 0 4px;border:0"><span>Nur in der Nähe<small>${ref ? `Gemessen ab ${esc(refLabel())}` : 'Standort unbekannt, siehe Einstellungen'}</small></span><span class="switch"><input type="checkbox" data-act="r-radius" ${R.radiusOn ? 'checked' : ''}><i></i></span></label>
      ${R.radiusOn ? `
        <div class="range-val"><span id="rnd-rv">${R.radius}</span><small> km</small></div>
        <input type="range" class="big" id="rnd-r" min="5" max="100" step="5" value="${R.radius}" style="--p:${((R.radius - 5) / 95) * 100}%" aria-label="Umkreis in Kilometern">
        <div class="range-ends"><span>5 km</span><span>100 km</span></div>` : ''}
    </div>
    <button class="big-rate green" data-act="r-go" ${pool.length ? '' : 'disabled'} style="margin-top:20px">${pick ? 'Nochmal würfeln' : randomBtnLabel(pool.length)}</button>
    <div id="rnd-result" style="scroll-margin-top:90px">${pick ? `<div class="sec-h">Heute geht's zu</div>${cardHtml(pick)}` : ''}</div>`;
}

// ---------- Zentrale ----------
function findDuplicates() {
  const items = visible(); const pairs = [];
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = items[i], b = items[j];
    if (a.notDup?.[b.id] || b.notDup?.[a.id]) continue;
    if (similar(a, b)) pairs.push([a, b]);
  }
  return pairs;
}
function goHub(view) {
  if (S.zClose) S.zClose();
  S.zView = view;
  S.zClose = trackModal(() => { S.zView = 'main'; S.zClose = null; if (S.tab === 'hub') renderHub(); });
  renderHub(); scrollTo({ top: 0 });
}
function renderHub() {
  const trash = S.list.filter((r) => r.deletedAt && !r.movedTo);
  const dups = findDuplicates();
  const views = {
    main: ['Zentrale', () => hubMain(trash, dups)],
    stats: ['Statistik', hubStats],
    legend: ['Legende', hubLegend],
    history: ['Historie', () => hubHistory(trash)],
    dups: ['Dubletten', () => hubDups(dups)],
    backup: ['Backup', hubBackup],
    settings: ['Einstellungen', hubSettings],
    transfer: ['Übertragen', hubTransfer],
    random: ['Wohin heute?', hubRandom],
    admin: ['Alle Bibliotheken', hubAdmin],
  };
  if (S.zView !== 'main' && !S.zClose) S.zView = 'main';
  const [title, body] = views[S.zView] || views.main;
  appEl.innerHTML = `
    <header id="top"><div class="top-row">
      ${S.zView !== 'main' ? `<button class="icon-btn" data-act="z-back" aria-label="Zurück">${icon('back')}</button>` : ''}
      <div style="flex:1;min-width:0"><h1>${title}</h1>${S.zView === 'main' ? libSwitchHtml() : ''}</div>${syncHtml()}
    </div></header>
    <main>${body()}</main>`;
  if (S.zView === 'admin') loadAdminList();
}
function hubRow(view, ic, title, sub, badge = '') {
  return `<button class="z-row" data-act="z-go" data-view="${view}"><span class="z-ico">${icon(ic)}</span><span class="z-txt"><b>${title}</b><span>${sub}</span></span>${badge ? `<span class="z-badge">${badge}</span>` : ''}${icon('chev', 'chev')}</button>`;
}
function hubMain(trash, dups) {
  const v = visible();
  return `
    <div class="z-list">
      ${hubRow('stats', 'stats', 'Statistik', `${v.filter((r) => r.status === 'tried').length} getestet · ${v.filter((r) => r.status === 'wish').length} auf der Wunschliste`)}
      ${hubRow('legend', 'legend', 'Legende', 'Preisstufen, Bewertung, Symbole')}
      ${dups.length ? hubRow('dups', 'dup', 'Mögliche Dubletten', 'Ähnliche Einträge prüfen und zusammenführen', dups.length) : ''}
      ${hubRow('history', 'history', 'Historie', trash.length ? `${trash.length} gelöscht · wiederherstellbar` : 'Gelöschte Restaurants', trash.length || '')}
    </div>
    <div class="z-list">
      ${hubRow('backup', 'backup', 'Backup', 'Exportieren und importieren')}
      ${hubRow('random', 'dice', 'Wohin heute?', 'Zufälliges Restaurant aus euren Listen')}
      ${hubRow('settings', 'settings', 'Einstellungen', 'Name, Bibliotheken, Standort, Karten-App')}
    </div>`;
}
function hubStats() {
  const v = visible();
  const tried = v.filter((r) => r.status === 'tried');
  const rated = v.map((r) => ({ r, ...stats(r) })).filter((x) => x.n);
  const allVals = rated.flatMap((x) => Object.values(x.r.log).filter(isRating).map((e) => e.v));
  const avgAll = allVals.length ? fmtNum(allVals.reduce((a, b) => a + b, 0) / allVals.length) : '–';
  const top = [...rated].sort((a, b) => b.avg - a.avg || b.n - a.n).slice(0, 5);
  const groups = {};
  for (const r of tried) groups[groupOf(r)] = (groups[groupOf(r)] || 0) + 1;
  const gl = Object.entries(groups).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...gl.map((g) => g[1]));
  return `
    <div class="stat-grid">
      <div class="stat"><b>${tried.length}</b><span>getestet</span></div>
      <div class="stat"><b>${v.length - tried.length}</b><span>auf der Wunschliste</span></div>
      <div class="stat"><b>${allVals.length}</b><span>Bewertungen</span></div>
      <div class="stat"><b>${avgAll}</b><span>Ø aller Bewertungen</span></div>
    </div>
    <div class="sec-h">Bestenliste</div>
    <div class="z-list">${top.length ? top.map((x, i) => `<div class="legend-row"><span class="k">${i + 1}</span><span class="v" style="color:#fff">${esc(x.r.name)}<br><span class="muted">${esc(x.r.cuisine || groupOf(x.r))}</span></span><b>${fmtNum(x.avg)}</b></div>`).join('') : '<div class="pad muted">Noch keine Bewertungen.</div>'}</div>
    <div class="sec-h">Getestet nach Küche</div>
    <div class="z-list" style="padding:6px 0">${gl.length ? gl.map(([g, n]) => `<div class="dist-row"><span class="n">${esc(g)}</span><span class="b"><i style="width:${(n / max) * 100}%"></i></span><span class="c">${n}</span></div>`).join('') : '<div class="pad muted">Noch nichts getestet.</div>'}</div>`;
}
function hubLegend() {
  return `
    <div class="sec-h">Preis pro Person</div>
    <div class="z-list">${PRICE.slice(1).map((p, i) => `<div class="legend-row"><span class="k">${p}</span><span class="v">${PRICE_TEXT[i + 1]}</span></div>`).join('')}</div>
    <div class="sec-h">Bewertung</div>
    <div class="z-list">
      <div class="legend-row"><span class="k">1–10</span><span class="v">Jede Person gibt pro Besuch eine eigene Bewertung ab, höchstens eine pro Tag und Restaurant. Angezeigt wird der Durchschnitt.</span></div>
      <div class="legend-row"><span class="k">${icon('star')}</span><span class="v">Bewerten: öffnet das Zahlenfeld, optional mit Notiz, was ihr gegessen habt.</span></div>
      <div class="legend-row"><span class="k">${icon('x')}</span><span class="v">Eigene Bewertungen und Notizen lassen sich löschen, fremde nicht.</span></div>
    </div>
    <div class="sec-h">Symbole</div>
    <div class="z-list">
      <div class="legend-row"><span class="k">${icon('wish')}</span><span class="v">Wunschliste: Restaurants, die ihr noch ausprobieren wollt</span></div>
      <div class="legend-row"><span class="k">${icon('tried')}</span><span class="v">Getestet: dort wart ihr schon</span></div>
      <div class="legend-row"><span class="k">${icon('hub')}</span><span class="v">Zentrale: Statistik, Legende, Historie, Backup, Einstellungen</span></div>
      <div class="legend-row"><span class="k" style="color:var(--accent)">${icon('check')}</span><span class="v">Waren wir: verschiebt von der Wunschliste nach Getestet</span></div>
      <div class="legend-row"><span class="k">${icon('gear')}</span><span class="v">Bearbeiten oder löschen</span></div>
      <div class="legend-row"><span class="k">${icon('pin')}</span><span class="v">Entfernung ab ${esc(refLabel())}, aufgerundet. „unbekannt“, wenn der Standort fehlt.</span></div>
      <div class="legend-row"><span class="k">${icon('filter')}</span><span class="v">Umkreis-Filter: zeigt nur Restaurants bis zur gewählten Entfernung</span></div>
      <div class="legend-row"><span class="k">${icon('nav')}</span><span class="v">Navigieren mit der Karten-App aus den Einstellungen</span></div>
      <div class="legend-row"><span class="k">${icon('share')}</span><span class="v">Teilen als Bild oder Text</span></div>
      <div class="legend-row"><span class="k">${icon('chev')}</span><span class="v">Unter dem Seitentitel: Bibliothek wechseln</span></div>
    </div>
    <div class="sec-h">Synchronisation</div>
    <div class="z-list">
      <div class="legend-row"><span class="k"><span class="sync ok"><span class="dot"></span></span></span><span class="v">Alles ist mit der Cloud abgeglichen</span></div>
      <div class="legend-row"><span class="k"><span class="sync wait"><span class="dot"></span></span></span><span class="v">Offline oder Änderungen warten noch auf Upload. Alles bleibt gespeichert.</span></div>
      <div class="legend-row"><span class="k"><span class="sync err"><span class="dot"></span></span></span><span class="v">Fehler beim Abgleich</span></div>
    </div>`;
}
function hubHistory(trash) {
  const sorted = [...trash].sort((a, b) => b.deletedAt - a.deletedAt);
  return `
    <div class="z-banner">Gelöschte Restaurants bleiben ${TRASH_DAYS} Tage hier und werden danach endgültig entfernt.</div>
    <div class="z-list">${sorted.length ? sorted.map((r) => {
      const left = Math.max(0, Math.ceil((r.deletedAt + TRASH_DAYS * DAY - now()) / DAY));
      return `<div class="trash-item"><div class="t"><b>${esc(r.name)}</b><span>Gelöscht am ${fmtDate(r.deletedAt)} · noch ${left} ${left === 1 ? 'Tag' : 'Tage'}</span></div>
        <button class="round-btn" data-act="z-restore" data-id2="${r.id}" aria-label="Wiederherstellen">${icon('restore')}</button>
        <button class="round-btn" data-act="z-purge" data-id2="${r.id}" aria-label="Endgültig löschen" style="color:var(--danger)">${icon('trash')}</button></div>`;
    }).join('') : '<div class="pad muted">Nichts gelöscht.</div>'}</div>`;
}
function hubDups(dups) {
  return `
    <div class="z-banner">Diese Einträge sehen sehr ähnlich aus. Beim Zusammenführen wandern alle Bewertungen und Notizen in den ersten Eintrag, der zweite kommt in die Historie.</div>
    <div class="z-list">${dups.length ? dups.map(([a, b]) => `<div class="dup-pair"><div class="names">${esc(a.name)} ↔ ${esc(b.name)}</div>
      <div class="muted">${esc(a.address || 'ohne Adresse')} · ${esc(b.address || 'ohne Adresse')}</div>
      <div style="display:flex;gap:8px;margin-top:10px"><button class="pill green" data-act="z-merge" data-a="${a.id}" data-b="${b.id}">Zusammenführen</button><button class="pill" data-act="z-notdup" data-a="${a.id}" data-b="${b.id}">Kein Duplikat</button></div></div>`).join('') : '<div class="pad muted">Keine Dubletten gefunden.</div>'}</div>`;
}
function hubBackup() {
  return `
    <div class="z-banner">Gesichert wird die aktuelle Bibliothek „${esc(libName(S.settings.active))}“ mit allen Restaurants, Bewertungen und der Historie. Beim Import wird zusammengeführt, es entstehen keine doppelten Einträge.</div>
    <div class="sec-h">Exportieren</div>
    <div class="z-list">
      <button class="z-row" data-act="z-export-share"><span class="z-ico">${icon('share')}</span><span class="z-txt"><b>Teilen</b><span>Als Datei an OneDrive, Mail, WhatsApp …</span></span></button>
      <button class="z-row" data-act="z-export-dl"><span class="z-ico">${icon('backup')}</span><span class="z-txt"><b>Herunterladen</b><span>Als Datei in „Downloads“ speichern</span></span></button>
      <button class="z-row" data-act="z-export-copy"><span class="z-ico">${icon('copy')}</span><span class="z-txt"><b>Kopieren</b><span>In die Zwischenablage, z. B. für eine Notiz</span></span></button>
    </div>
    <div class="sec-h">Importieren</div>
    <div class="z-list">
      <button class="z-row" data-act="z-import"><span class="z-ico">${icon('upload')}</span><span class="z-txt"><b>Datei wählen</b><span>Backup-Datei (.json oder .txt) einlesen</span></span></button>
      <button class="z-row" data-act="z-import-paste"><span class="z-ico">${icon('copy')}</span><span class="z-txt"><b>Aus Zwischenablage</b><span>Kopiertes Backup einfügen</span></span></button>
    </div>
    <input type="file" id="imp-file" accept="application/json,.json,text/plain,.txt" class="hidden">`;
}
function hubSettings() {
  const loc = S.settings.loc;
  const libs = [...S.settings.libs].sort((a, b) => collator.compare(a.name || '', b.name || ''));
  return `
    <div class="sec-h">Dein Name</div>
    <div class="z-list pad">
      <div class="name-input"><input id="set-name" value="${esc(S.settings.name)}" autocomplete="nickname" placeholder="Name"><button class="pill" data-act="z-name">Speichern</button></div>
      <div class="muted" style="margin-top:8px">So erscheinst du bei deinen Bewertungen, in allen Bibliotheken.</div>
    </div>
    <div class="sec-h">Bibliotheken</div>
    <div class="z-list">
      ${libs.map((l) => `<button class="z-row" data-act="z-lib" data-code="${esc(l.code)}"><span class="z-ico">${icon('library')}</span><span class="z-txt"><b>${esc(l.name || 'Ohne Namen')}</b><span style="font-family:ui-monospace,Menlo,Consolas,monospace;letter-spacing:1px">${esc(l.code)}</span></span>${l.code === S.settings.active ? '<span class="z-badge">aktiv</span>' : ''}${icon('chev', 'chev')}</button>`).join('')}
      <button class="z-row" data-act="z-addlib"><span class="z-ico">${icon('plus')}</span><span class="z-txt"><b>Bibliothek hinzufügen</b><span>Neu erstellen oder mit Code beitreten</span></span></button>
      <button class="z-row" data-act="z-go" data-view="transfer"><span class="z-ico">${icon('transfer')}</span><span class="z-txt"><b>Restaurants übertragen</b><span>Zwischen Bibliotheken kopieren oder verschieben</span></span>${icon('chev', 'chev')}</button>
      ${S.isAdmin ? `<button class="z-row" data-act="z-go" data-view="admin"><span class="z-ico">${icon('shield')}</span><span class="z-txt"><b>Alle Bibliotheken</b><span>Nur für dich als Admin sichtbar</span></span>${icon('chev', 'chev')}</button>` : ''}
    </div>
    <div class="sec-h">Standort für Entfernungen</div>
    <div class="z-list pad">
      <div class="seg"><button data-act="z-locmode" data-m="gps" class="${loc.mode === 'gps' ? 'on' : ''}">Aktueller Standort</button><button data-act="z-locmode" data-m="fixed" class="${loc.mode === 'fixed' ? 'on' : ''}">Fester Ort</button></div>
      ${loc.mode === 'fixed' ? `
        <div class="name-input" style="margin-top:12px"><input id="set-place" value="${esc(loc.fixed?.label || 'Euskirchen')}" placeholder="Ort oder Adresse"><button class="pill" data-act="z-place">Übernehmen</button></div>
        <div class="muted" style="margin-top:8px">Entfernungen werden ab ${esc(loc.fixed?.label || 'Euskirchen')} gemessen.</div>`
      : `<div class="muted" style="margin-top:10px">${S.gpsError ? esc(S.gpsError) : S.gps ? 'Entfernungen werden ab deinem aktuellen Standort gemessen.' : 'Standort wird ermittelt …'}</div>
         <button class="pill" data-act="z-gps" style="margin-top:10px">${icon('locate')} Standort aktualisieren</button>`}
    </div>
    <div class="sec-h">Karten-App</div>
    <div class="z-list pad">
      <div class="seg"><button data-act="z-maps" data-m="google" class="${S.settings.maps === 'google' ? 'on' : ''}">Google Maps</button><button data-act="z-maps" data-m="apple" class="${S.settings.maps === 'apple' ? 'on' : ''}">Apple Karten</button></div>
      <div class="muted" style="margin-top:10px">Gilt fürs Navigieren und fürs Einfügen von Links beim Anlegen. Nur für dieses Handy.</div>
    </div>
    <div class="sec-h">App</div>
    <div class="z-list">
      <div class="legend-row"><span class="v">Version</span><b>${APP_VERSION}</b></div>
      <div class="legend-row"><span class="v">Synchronisation</span><b>${navigator.onLine ? (S.sync.pending ? `${S.sync.pending} ausstehend` : 'aktuell') : 'offline'}</b></div>
      ${S.sync.error ? `<div class="pad" style="color:var(--danger)">Fehler: ${esc(S.sync.error.code || S.sync.error.message)}</div>` : ''}
      <button class="z-row" data-act="z-copyid"><span class="z-txt"><b>Geräte-ID</b><span style="font-family:ui-monospace,Menlo,Consolas,monospace;word-break:break-all">${esc(S.me || '')}</span></span><span class="z-ico">${icon('copy')}</span></button>
      <button class="z-row" data-act="z-reload"><span class="z-txt"><b>Neu laden</b><span>Holt sofort die neueste Version</span></span></button>
    </div>`;
}
let adminCache = null;
function hubAdmin() {
  if (!S.isAdmin) return '<div class="pad muted">Keine Berechtigung.</div>';
  if (!adminCache) return '<div class="empty">Lade alle Bibliotheken …</div>';
  if (adminCache.error) return `<div class="z-banner">Fehler: ${esc(adminCache.error)}</div>`;
  return `
    <div class="z-banner">Alle Bibliotheken der App. Nur du siehst diese Liste. Hinzufügen nimmt eine Bibliothek in deine Liste auf.</div>
    <div class="z-list">${adminCache.list.map((g) => {
      const mine = S.settings.libs.find((l) => l.code === g.code);
      return `<div class="trash-item"><div class="t"><b>${esc(g.name || 'Ohne Namen')}</b><span style="font-family:ui-monospace,Menlo,Consolas,monospace">${esc(g.code)}</span><span> · ${g.count ?? '?'} Restaurants · ${esc(g.creatorName)}</span></div>
        ${mine ? '<span class="z-badge">deine</span>' : `<button class="pill" data-act="a-join" data-code="${esc(g.code)}" data-name="${esc(g.name)}">Hinzufügen</button>`}
        <button class="round-btn" data-act="a-del" data-code="${esc(g.code)}" data-name="${esc(g.name)}" aria-label="Für alle löschen" style="color:var(--danger)">${icon('trash')}</button></div>`;
    }).join('') || '<div class="pad muted">Keine Bibliotheken.</div>'}</div>
    <button class="pill" data-act="a-reload" style="margin-top:12px">${icon('restore')} Aktualisieren</button>`;
}
async function loadAdminList(force = false) {
  if (adminCache && !force) return;
  try {
    const snap = await F.fs.getDocsFromServer(F.fs.collection(F.db, 'groups'));
    const list = await Promise.all(snap.docs.map(async (d) => {
      const g = { code: d.id, ...d.data() };
      try { g.count = (await F.fs.getCountFromServer(rcol(d.id))).data().count; } catch { g.count = null; }
      if (g.createdBy) {
        if (!S.names[g.createdBy]) { try { const u = await F.fs.getDoc(udoc(g.createdBy)); if (u.exists()) S.names[g.createdBy] = u.data().name; } catch { /* egal */ } }
        g.creatorName = nameOf(g.createdBy);
      } else g.creatorName = 'unbekannt';
      return g;
    }));
    adminCache = { list: list.sort((a, b) => collator.compare(a.name || '', b.name || '')) };
  } catch (e) { adminCache = { error: e.code || e.message, list: [] }; }
  if (S.zView === 'admin') renderHub();
}

async function hubAction(act, el) {
  switch (act) {
    case 'z-go': goHub(el.dataset.view); break;
    case 'z-back': if (S.zClose) S.zClose(); break;
    case 'z-restore': { const r = byId(el.dataset.id2); db.patch(r.id, { deletedAt: null }); toast(`„${r.name}“ wiederhergestellt`); break; }
    case 'z-purge': {
      const r = byId(el.dataset.id2);
      confirmDialog(`„${r.name}“ endgültig löschen?`, 'Das lässt sich nicht rückgängig machen, auch nicht auf den anderen Handys.', 'Endgültig löschen', 'danger', () => { db.hardDelete(r.id); toast('Endgültig gelöscht'); });
      break;
    }
    case 'z-merge': mergeRestaurants(byId(el.dataset.a), byId(el.dataset.b)); break;
    case 'z-notdup': {
      const a = byId(el.dataset.a), b = byId(el.dataset.b);
      db.patch(a.id, { ['notDup.' + b.id]: true }); db.patch(b.id, { ['notDup.' + a.id]: true });
      break;
    }
    case 'z-export-share': exportShare(); break;
    case 'z-export-dl': downloadFile(exportFile('json')); toast('Backup gespeichert'); break;
    case 'z-export-copy': copyText(exportJson(), 'Backup in die Zwischenablage kopiert'); break;
    case 'z-import': { const f = $('#imp-file'); f.onchange = async () => { if (f.files[0]) importData(await f.files[0].text()); f.value = ''; }; f.click(); break; }
    case 'z-import-paste': {
      try { importData(await navigator.clipboard.readText()); }
      catch { promptText('Backup einfügen', 'Füge den kopierten Backup-Text hier ein.', '', 'Backup-Text', (t) => importData(t), true); }
      break;
    }
    case 'z-maps': S.settings.maps = el.dataset.m; saveSettings(); renderHub(); break;
    case 'z-name': {
      const name = $('#set-name').value.trim();
      if (!name) { toast('Der Name darf nicht leer sein'); return; }
      S.settings.name = name; saveSettings(); syncName(); toast('Name gespeichert'); renderHub();
      break;
    }
    case 'z-lib': openLibraryActions(el.dataset.code); break;
    case 'z-addlib': openAddLibrary(); break;
    case 'z-locmode':
      S.settings.loc.mode = el.dataset.m; saveSettings();
      if (el.dataset.m === 'gps') refreshGps();
      renderHub();
      break;
    case 'z-gps': refreshGps(); toast('Standort wird ermittelt …'); break;
    case 'z-place': {
      const q = $('#set-place').value.trim(); if (!q) return;
      if (!navigator.onLine) { toast('Dafür brauchst du Internet'); return; }
      try {
        const g = await geocode(q);
        if (!g) { toast('Ort nicht gefunden'); return; }
        S.settings.loc.fixed = { ...g, label: q }; saveSettings(); toast(`Entfernungen ab ${q}`); renderHub();
      } catch { toast('Ortssuche fehlgeschlagen'); }
      break;
    }
    case 'z-reload': location.reload(); break;
    case 'z-copyid': copyText(S.me, 'Geräte-ID kopiert'); break;
    case 'z-undo-transfer': undoTransfer(); break;
    case 'r-list': R.list = el.dataset.l; R.pick = null; renderHub(); break;
    case 'r-group': {
      const g = el.dataset.g;
      if (g === 'Alle') R.groups.clear(); else R.groups.has(g) ? R.groups.delete(g) : R.groups.add(g);
      R.pick = null; renderHub(); break;
    }
    case 'r-radius': R.radiusOn = !R.radiusOn; R.pick = null; renderHub(); break;
    case 'r-go': {
      const pool = randomPool();
      if (!pool.length) break;
      const others = pool.length > 1 ? pool.filter((x) => x.id !== R.pick) : pool;
      R.pick = others[Math.floor(Math.random() * others.length)].id;
      renderHub();
      setTimeout(() => $('#rnd-result')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
      break;
    }
    case 't-target': T.target = el.dataset.code; renderHub(); break;
    case 't-mode': T.mode = el.dataset.m; renderHub(); break;
    case 't-all': {
      const items = visible();
      const all = items.every((r) => T.sel.has(r.id));
      T.sel.clear(); if (!all) items.forEach((r) => T.sel.add(r.id));
      renderHub(); break;
    }
    case 't-pick': T.sel.has(el.dataset.id2) ? T.sel.delete(el.dataset.id2) : T.sel.add(el.dataset.id2); renderHub(); break;
    case 't-run': {
      const n = T.sel.size, target = libName(T.target);
      if (T.mode === 'copy') { runTransfer(); break; }
      confirmDialog(`${n} ${n === 1 ? 'Restaurant' : 'Restaurants'} verschieben?`, `Sie verschwinden aus „${libName(S.settings.active)}“ und landen in „${target}“.`, 'Weiter', 'danger', () => {
        setTimeout(() => confirmDialog('Wirklich verschieben?', 'Die Restaurants liegen danach 30 Tage in der Historie dieser Bibliothek.', 'Verschieben', 'danger', runTransfer), 260);
      });
      break;
    }
    case 'a-join': addLibLocal(el.dataset.code, el.dataset.name); toast(`„${el.dataset.name}“ hinzugefügt`); renderHub(); break;
    case 'a-del':
      confirmDialog(`„${el.dataset.name}“ für alle löschen?`, 'Alle Restaurants dieser Bibliothek werden für alle Mitglieder gelöscht.', 'Weiter', 'danger', () => {
        setTimeout(() => confirmDialog('Wirklich endgültig löschen?', 'Das lässt sich nicht rückgängig machen.', 'Endgültig löschen', 'danger', async () => { await deleteLibraryForAll(el.dataset.code, el.dataset.name); loadAdminList(true); }), 260);
      });
      break;
    case 'a-reload': adminCache = null; renderHub(); break;
  }
}
appEl.addEventListener('change', (e) => {
  const o = e.target.closest('[data-opt]');
  if (o) { T.opt[o.dataset.opt] = o.checked; }
});

function mergeRestaurants(a, b) {
  if (!a || !b) return;
  const [keep, drop] = (a.createdAt || 0) <= (b.createdAt || 0) ? [a, b] : [b, a];
  confirmDialog('Zusammenführen?', `„${drop.name}“ geht in „${keep.name}“ auf. Bewertungen und Notizen bleiben erhalten.`, 'Zusammenführen', 'green', () => {
    const patch = {};
    for (const [id, e] of Object.entries(drop.log || {})) if (!keep.log?.[id]) patch['log.' + id] = e;
    for (const k of ['cuisine', 'address', 'mapsUrl', 'hints']) if (!keep[k] && drop[k]) patch[k] = drop[k];
    if (!keep.geo && drop.geo) patch.geo = drop.geo;
    if (!keep.price && drop.price) patch.price = drop.price;
    if (drop.status === 'tried' && keep.status !== 'tried') { patch.status = 'tried'; patch.triedAt = drop.triedAt || now(); }
    if (Object.keys(patch).length) db.patch(keep.id, patch);
    db.patch(drop.id, { deletedAt: now(), mergedInto: keep.id });
    toast(`Zusammengeführt in „${keep.name}“`);
  });
}

// ---------- Backup ----------
function exportJson() {
  const payload = { app: 'restaurant-tracker', schemaVersion: 2, exportedAt: new Date().toISOString(), library: { code: S.settings.active, name: libName(S.settings.active) }, names: S.names, restaurants: S.list };
  return JSON.stringify(payload, null, 2);
}
function exportFile(kind) {
  const date = new Date().toISOString().slice(0, 10);
  const base = `restaurants-${libName(S.settings.active).replace(/[^\p{L}\p{N}]+/gu, '-')}-${date}`;
  // Android teilt nur bestimmte Dateitypen; .txt geht überall, der Inhalt bleibt JSON.
  return kind === 'txt'
    ? new File([exportJson()], `${base}.txt`, { type: 'text/plain' })
    : new File([exportJson()], `${base}.json`, { type: 'application/json' });
}
async function exportShare() {
  const file = exportFile('txt');
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: file.name }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  downloadFile(exportFile('json'));
  toast('Teilen nicht möglich, Datei wurde heruntergeladen');
}
function importData(text) {
  let data;
  try { data = JSON.parse(text); } catch { alertDialog('Import fehlgeschlagen', 'Das ist kein gültiges Backup.'); return; }
  const list = Array.isArray(data) ? data : data.restaurants;
  if (!Array.isArray(list)) { alertDialog('Import fehlgeschlagen', 'Im Backup wurden keine Restaurants gefunden.'); return; }
  if (data.names) for (const [k, v] of Object.entries(data.names)) if (!S.names[k]) S.names[k] = v;
  saveNames();
  let added = 0, merged = 0;
  for (const raw of list) {
    if (!raw || !raw.name) continue;
    const { id, ...doc } = raw;
    const existing = id && byId(id);
    if (!existing) {
      if (id) fire(F.fs.setDoc(rdoc(S.settings.active, id), { log: {}, ...doc })); else db.add(doc);
      added++; continue;
    }
    const patch = {};
    for (const [lid, e] of Object.entries(doc.log || {})) if (!existing.log?.[lid]) patch['log.' + lid] = e;
    for (const k of ['cuisine', 'address', 'mapsUrl', 'hints']) if (!existing[k] && doc[k]) patch[k] = doc[k];
    if (!existing.geo && doc.geo) patch.geo = doc.geo;
    if (Object.keys(patch).length) { db.patch(existing.id, patch); merged++; }
  }
  alertDialog('Import abgeschlossen', `${added} neu angelegt, ${merged} ergänzt. Alles andere war schon vorhanden.`);
}

// ---------- Sheets, Dialoge, Toast ----------
function lockScroll(on) { document.body.style.overflow = on ? 'hidden' : ''; }
function openSheet(title, body, saveLabel) {
  const bd = document.createElement('div'); bd.className = 'backdrop';
  const el = document.createElement('div'); el.className = 'sheet'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
  el.innerHTML = `<div class="sheet-head"><button class="icon-btn" data-x aria-label="Schließen">${icon('x')}</button><h2>${esc(title)}</h2>${saveLabel ? `<button class="pill green" data-save>${esc(saveLabel)}</button>` : ''}</div><div class="sheet-body">${body}</div>`;
  document.body.append(bd, el); lockScroll(true);
  requestAnimationFrame(() => { bd.classList.add('show'); el.classList.add('show'); });
  const api = { el, onSave: null };
  api.close = trackModal(() => { bd.classList.remove('show'); el.classList.remove('show'); el.style.transform = ''; if (!Modal.stack.length) lockScroll(false); setTimeout(() => { bd.remove(); el.remove(); }, 260); });
  bd.onclick = () => api.close();
  $('[data-x]', el).onclick = () => api.close();
  const save = $('[data-save]', el);
  if (save) save.onclick = async () => { if (!api.onSave || (await api.onSave()) !== false) api.close(); };
  // Nach unten wischen schließt das Sheet (wichtig fürs iPhone ohne Zurück-Taste)
  const head = $('.sheet-head', el); let y0 = null, dy = 0;
  head.addEventListener('touchstart', (e) => { y0 = e.touches[0].clientY; dy = 0; el.style.transition = 'none'; }, { passive: true });
  head.addEventListener('touchmove', (e) => { if (y0 === null) return; dy = Math.max(0, e.touches[0].clientY - y0); el.style.transform = `translateY(${dy}px)`; }, { passive: true });
  head.addEventListener('touchend', () => { el.style.transition = ''; if (dy > 90) api.close(); else el.style.transform = ''; y0 = null; });
  return api;
}
function openDialog(html) {
  const bd = document.createElement('div'); bd.className = 'backdrop dlg';
  const el = document.createElement('div'); el.className = 'dialog'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
  el.innerHTML = html;
  document.body.append(bd, el);
  requestAnimationFrame(() => { bd.classList.add('show'); el.classList.add('show'); });
  const api = { el };
  api.close = trackModal(() => { bd.classList.remove('show'); el.classList.remove('show'); setTimeout(() => { bd.remove(); el.remove(); }, 200); });
  bd.onclick = () => api.close();
  el.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) api.close(); });
  return api;
}
function alertDialog(title, text) {
  openDialog(`<h2>${esc(title)}</h2><p style="white-space:pre-wrap">${esc(text)}</p><div class="dlg-btns"><button class="primary" data-close>OK</button></div>`);
}
function confirmDialog(title, text, okLabel, kind, onOk) {
  const d = openDialog(`<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="dlg-btns"><button class="${kind}" data-ok>${esc(okLabel)}</button><button class="ghost" data-close>Abbrechen</button></div>`);
  $('[data-ok]', d.el).onclick = () => { d.close(); onOk(); };
}
function promptText(title, text, value, placeholder, onOk, multiline = false) {
  const d = openDialog(`<h2>${esc(title)}</h2><p>${esc(text)}</p>
    ${multiline ? `<textarea class="dlg-note" id="pt" rows="5" placeholder="${esc(placeholder)}"></textarea>` : `<input class="dlg-note" id="pt" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off">`}
    <div class="dlg-btns"><button class="green" data-ok>OK</button><button class="ghost" data-close>Abbrechen</button></div>`);
  const inp = $('#pt', d.el); inp.focus();
  $('[data-ok]', d.el).onclick = () => { const v = inp.value.trim(); if (!v) { inp.focus(); return; } d.close(); onOk(v); };
}
let toastTimer;
function toast(msg, actionLabel, onAction) {
  const t = $('#toast'), b = $('button', t);
  $('span', t).textContent = msg;
  b.classList.toggle('hidden', !actionLabel);
  b.textContent = actionLabel || '';
  b.onclick = () => { t.classList.remove('show'); onAction && onAction(); };
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), actionLabel ? 8000 : 2500);
}

if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') window.__rt = { renderShareImage, parsePaste, parseMapsUrl, shareText, S, F };
boot();
