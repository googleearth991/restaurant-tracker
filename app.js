// Restaurant Tracker – App-Logik
// Datenmodell (ein Dokument pro Restaurant, Pfad groups/<Gruppencode>/restaurants/<id>):
// { name, cuisine, group, address, mapsUrl, price (0–4), hints, status: 'wish'|'tried',
//   log: { <entryId>: { v?: 1–10, t?: Text, at: ms } }, createdAt, updatedAt, triedAt, deletedAt }
// Bewertungen und Notizen sind Einträge in "log" mit eigener ID. Geändert wird immer nur das
// betroffene Feld (z. B. "log.abc123"), damit gleichzeitige Änderungen auf zwei Handys sich nicht überschreiben.

import { FIREBASE_CONFIG } from './firebase-config.js';

const APP_VERSION = '1.0.0';
const SDK = 'https://www.gstatic.com/firebasejs/13.5.0/';
const TRASH_DAYS = 30;
const DAY = 86400000;
const DEL = Symbol('delete');

// ---------- Hilfen ----------
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const now = () => Date.now();
const uid = (n = 16) => {
  const a = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(a, (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
};
const fmtNum = (n) => n.toLocaleString('de-DE', { maximumFractionDigits: 1 });
const fmtDate = (ms) => new Date(ms).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss');
const collator = new Intl.Collator('de', { sensitivity: 'base', numeric: true });

function gearPath() {
  // Zahnrad mit 8 Zähnen, berechnet statt abgezeichnet
  const pts = [];
  const teeth = 8, ro = 10.5, ri = 8.2;
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * Math.PI * 2;
    const w = Math.PI / teeth * 0.55;
    const g = Math.PI / teeth;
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
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M20.5 16l-5-5-9 8.5"/>',
  text: '<path d="M5 6h14M5 11h14M5 16h9"/>',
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
const KEYWORDS = [
  [/sushi|ramen|izakaya|udon|yakitori|teppan/, 'Japanisch'], [/pho|banh|saigon|hanoi|viet/, 'Vietnamesisch'],
  [/thai|bangkok/, 'Thailändisch'], [/dim ?sum|wok|dumpling|peking|szechuan|sichuan|canton/, 'Chinesisch'],
  [/korea|bibimbap|kimchi|seoul/, 'Koreanisch'], [/curry|masala|tandoor|india|delhi|bombay|mumbai|punjab/, 'Indisch'],
  [/pizza|pizzeria|trattoria|osteria|ristorante|pasta|italia/, 'Italienisch'], [/taverna|taverne|gyros|souvlaki|hellas|athen|olymp|akropolis/, 'Griechisch'],
  [/doner|döner|kebap|kebab|lahmacun|istanbul|anatolia/, 'Türkisch'], [/falafel|shawarma|schawarma|beirut|levant|leban/, 'Libanesisch'],
  [/burger|diner|smash/, 'Amerikanisch'], [/bbq|barbecue|smokehouse/, 'BBQ'], [/taco|mexic|burrito|cantina/, 'Mexikanisch'],
  [/tapas|bodega|españa|espana/, 'Spanisch'], [/brasserie|bistro|crêpe|crepe|paris/, 'Französisch'],
  [/brauhaus|wirtshaus|gasthaus|gasthof|biergarten|schnitzel|stube/, 'Deutsch'], [/persia|teheran|tehran/, 'Persisch'],
  [/steak/, 'Steakhouse'], [/vegan/, 'Vegan'], [/bao|noodle|nudel/, 'Asiatisch'], [/malay|penang|kuala/, 'Malaysisch'],
  [/peru|ceviche/, 'Peruanisch'], [/ethiop|äthiop|habesha/, 'Äthiopisch'],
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

// ---------- Preis ----------
const PRICE = ['', '€', '€€', '€€€', '€€€+'];
const PRICE_TEXT = ['', 'bis 10 €', 'bis 20 €', 'bis 30 €', 'über 30 €'];

// ---------- Bewertung ----------
function stats(r) {
  const vals = Object.values(r.log || {}).filter((e) => typeof e.v === 'number').map((e) => e.v);
  if (!vals.length) return { n: 0, avg: null };
  return { n: vals.length, avg: vals.reduce((a, b) => a + b, 0) / vals.length };
}
const logList = (r) => Object.entries(r.log || {}).map(([id, e]) => ({ id, ...e })).sort((a, b) => b.at - a.at);

// ---------- Dubletten-Erkennung ----------
const STOP = /\b(restaurant|ristorante|bistro|cafe|imbiss|bar|grill|haus|the|das|der|die|zum|zur|im|am)\b/g;
function nameKey(s) { return norm(s).replace(STOP, ' ').replace(/[^a-z0-9]+/g, ''); }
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
  const short = Math.min(ka.length, kb.length);
  if (short >= 5 && (ka.includes(kb) || kb.includes(ka))) return true;
  const ratio = 1 - lev(ka, kb) / Math.max(ka.length, kb.length);
  if (ratio >= 0.8) return true;
  const aa = nameKey(a.address), ab = nameKey(b.address);
  return aa.length > 8 && aa === ab && ratio >= 0.5;
}

// ---------- Text aus Google Maps auswerten ----------
function parsePaste(text) {
  const out = { name: '', address: '', mapsUrl: '' };
  const urls = text.match(/https?:\/\/\S+/g) || [];
  const mapUrl = urls.find((u) => /google\.[a-z.]+\/maps|maps\.app\.goo\.gl|goo\.gl\/maps|maps\.google\.|maps\.apple\.com/.test(u));
  if (mapUrl) out.mapsUrl = mapUrl.replace(/[),.]+$/, '');
  const place = out.mapsUrl.match(/\/maps\/place\/([^/@?]+)/);
  if (place) {
    try { out.name = decodeURIComponent(place[1].replace(/\+/g, ' ')); } catch { /* ignorieren */ }
  }
  const lines = text.replace(/https?:\/\/\S+/g, '').replace(/\s+[·•|]\s+/g, ', ').split(/\n+/).map((l) => l.trim()).filter(Boolean);
  if (lines.length) {
    if (lines.length >= 2) {
      if (!out.name) out.name = lines[0];
      out.address = lines.slice(1).join(', ');
    } else {
      const parts = lines[0].split(',').map((p) => p.trim()).filter(Boolean);
      const looksAddr = (p) => /\d/.test(p);
      if (parts.length >= 2 && !looksAddr(parts[0])) {
        if (!out.name) out.name = parts[0];
        out.address = parts.slice(1).join(', ');
      } else if (looksAddr(lines[0])) {
        out.address = lines[0];
      } else if (!out.name) {
        out.name = lines[0];
      }
    }
  }
  if (out.name && out.address.startsWith(out.name)) out.address = out.address.slice(out.name.length).replace(/^[,\s]+/, '');
  return out;
}

// ---------- Einstellungen ----------
const SETTINGS_KEY = 'rt.settings';
const S = {
  list: [],
  tab: 'wish',
  zView: 'main',
  filter: 'Alle',
  query: '',
  searchOpen: false,
  expanded: new Set(),
  sync: { mode: 'local', pending: 0, fromCache: false, error: null },
  settings: Object.assign({ group: '', maps: 'google' }, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')),
  loaded: false,
  purged: false,
};
const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(S.settings));
const syncConfigured = () => Boolean(FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.projectId);

// ---------- Datenspeicher ----------
function setPath(obj, path, val) {
  const keys = path.split('.');
  let o = obj;
  for (let i = 0; i < keys.length - 1; i++) { o[keys[i]] = o[keys[i]] && typeof o[keys[i]] === 'object' ? o[keys[i]] : {}; o = o[keys[i]]; }
  if (val === DEL) delete o[keys.at(-1)]; else o[keys.at(-1)] = val;
}

class LocalStore {
  constructor(key) { this.key = key; this.docs = JSON.parse(localStorage.getItem(key) || '{}'); this.subs = []; }
  emit() {
    localStorage.setItem(this.key, JSON.stringify(this.docs));
    const list = Object.entries(this.docs).map(([id, d]) => ({ id, ...structuredClone(d) }));
    this.subs.forEach((f) => f(list, { pending: 0, fromCache: false }));
  }
  subscribe(cb) { this.subs.push(cb); setTimeout(() => this.emit()); }
  async create(id, data) { this.docs[id] = structuredClone(data); this.emit(); }
  async update(id, patch) {
    const d = this.docs[id]; if (!d) return;
    for (const [k, v] of Object.entries(patch)) setPath(d, k, v);
    this.emit();
  }
  async remove(id) { delete this.docs[id]; this.emit(); }
}

class CloudStore {
  async init(cfg, group) {
    const [{ initializeApp }, fa, fs] = await Promise.all([
      import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js'), import(SDK + 'firebase-firestore.js'),
    ]);
    this.fs = fs;
    const app = initializeApp(cfg);
    const auth = fa.getAuth(app);
    await new Promise((res) => { const un = fa.onAuthStateChanged(auth, () => { un(); res(); }); });
    if (!auth.currentUser) await fa.signInAnonymously(auth);
    this.db = fs.initializeFirestore(app, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) });
    this.col = fs.collection(this.db, 'groups', group, 'restaurants');
    this.meta = fs.doc(this.db, 'groups', group);
  }
  subscribe(cb) {
    this.fs.onSnapshot(this.col, { includeMetadataChanges: true }, (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const pending = snap.docs.filter((d) => d.metadata.hasPendingWrites).length;
      cb(list, { pending, fromCache: snap.metadata.fromCache });
    }, (err) => cb(null, { error: err }));
  }
  // Schreibvorgänge nicht abwarten: offline bestätigt der Server erst später.
  create(id, data) { return this.fs.setDoc(this.fs.doc(this.col, id), data); }
  update(id, patch) {
    const p = {};
    for (const [k, v] of Object.entries(patch)) p[k] = v === DEL ? this.fs.deleteField() : v;
    return this.fs.updateDoc(this.fs.doc(this.col, id), p);
  }
  remove(id) { return this.fs.deleteDoc(this.fs.doc(this.col, id)); }
}

let store = null;
const write = (p) => Promise.resolve(p).catch((e) => { console.error(e); toast('Speichern fehlgeschlagen: ' + (e.code || e.message)); });
const byId = (id) => S.list.find((r) => r.id === id);

const db = {
  add(data) {
    const id = uid(20);
    const t = now();
    const doc = {
      name: '', cuisine: '', group: '', address: '', mapsUrl: '', price: 0, hints: '', status: 'wish',
      log: {}, createdAt: t, updatedAt: t, triedAt: null, deletedAt: null, ...data,
    };
    write(store.create(id, doc));
    return id;
  },
  patch(id, patch) { write(store.update(id, { ...patch, updatedAt: now() })); },
  hardDelete(id) { write(store.remove(id)); },
};

// ---------- Start ----------
const appEl = $('#app');
const tabsEl = $('#tabs');

async function boot() {
  registerSW();
  if (!syncConfigured()) {
    S.sync.mode = 'local';
    store = new LocalStore('rt.local.restaurants');
    startApp();
    return;
  }
  if (!S.settings.group) { renderOnboarding(); return; }
  await connectCloud();
}

async function connectCloud() {
  S.sync.mode = 'cloud';
  appEl.innerHTML = `<div class="empty" style="padding-top:40vh">Lade …</div>`;
  try {
    const cs = new CloudStore();
    await cs.init(FIREBASE_CONFIG, S.settings.group);
    store = cs;
    startApp();
  } catch (e) {
    console.error(e);
    appEl.innerHTML = `<div class="onb"><h1>Keine Verbindung</h1><p>Beim allerersten Start braucht die App einmal Internet, danach geht alles auch offline.</p><p class="muted">${esc(e.code || e.message)}</p><button class="big-rate" id="retry">Erneut versuchen</button></div>`;
    $('#retry').onclick = () => location.reload();
  }
}

function startApp() {
  tabsEl.classList.remove('hidden');
  store.subscribe((list, meta) => {
    if (!list) { S.sync.error = meta.error; renderSync(); return; }
    S.list = list;
    S.sync.pending = meta.pending;
    S.sync.fromCache = meta.fromCache;
    S.sync.error = null;
    S.loaded = true;
    if (!S.purged && (!meta.fromCache || S.sync.mode === 'local')) purgeTrash();
    render();
  });
  render();
  addEventListener('online', renderSync);
  addEventListener('offline', renderSync);
}

function purgeTrash() {
  S.purged = true;
  const limit = now() - TRASH_DAYS * DAY;
  for (const r of S.list) if (r.deletedAt && r.deletedAt < limit) db.hardDelete(r.id);
}

function registerSW() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
  let reloaded = false;
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Neue Version ist aktiv. Nur neu laden, wenn es ein Update war und gerade nichts offen ist.
    if (!hadController || reloaded || document.querySelector('.sheet, .dialog')) return;
    if (sessionStorage.getItem('rt.swReloaded')) return;
    reloaded = true;
    sessionStorage.setItem('rt.swReloaded', '1');
    location.reload();
  });
}

// ---------- Einrichtung (Gruppe) ----------
function renderOnboarding() {
  tabsEl.classList.add('hidden');
  appEl.innerHTML = `
    <div class="onb">
      <img class="logo" src="icons/icon-192.png" alt="">
      <h1>Restaurant Tracker</h1>
      <p>Ihr teilt euch eine Liste über einen Gruppencode. Wer anfängt, erstellt die Gruppe und gibt den Code an die anderen weiter.</p>
      <button class="big-rate" id="onb-new">${icon('plus')} Neue Gruppe erstellen</button>
      <div class="or">oder Code eingeben</div>
      <input id="onb-code" placeholder="XXXX-XXXX-XXXX" autocomplete="off" autocapitalize="characters" spellcheck="false">
      <button class="pill" id="onb-join">Gruppe beitreten</button>
      <div class="err" id="onb-err"></div>
    </div>`;
  $('#onb-new').onclick = () => joinGroup(newGroupCode(), true);
  $('#onb-join').onclick = () => {
    const code = $('#onb-code').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 12) { $('#onb-err').textContent = 'Der Code hat 12 Zeichen, z. B. ABCD-EFGH-JKLM.'; return; }
    joinGroup(code.match(/.{4}/g).join('-'), false);
  };
}
function newGroupCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const a = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(a, (b) => chars[b % chars.length]).join('').match(/.{4}/g).join('-');
}
async function joinGroup(code, isNew) {
  S.settings.group = code;
  saveSettings();
  await connectCloud();
  if (isNew) setTimeout(() => { S.tab = 'hub'; S.zView = 'settings'; render(); toast('Gruppe erstellt. Code hier teilen.'); }, 300);
}

// ---------- Darstellung ----------
const TAB_TITLES = { wish: 'Wunschliste', tried: 'Getestet', hub: 'Zentrale' };
function render() {
  renderTabs();
  if (S.tab === 'hub') renderHub(); else renderList();
}

function renderTabs() {
  tabsEl.innerHTML = ['wish', 'tried', 'hub'].map((t) =>
    `<button data-tab="${t}" class="${S.tab === t ? 'on' : ''}" aria-label="${TAB_TITLES[t]}">${icon(t)}</button>`).join('');
}
tabsEl.addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]'); if (!b) return;
  if (S.tab === b.dataset.tab) { scrollTo({ top: 0, behavior: 'smooth' }); if (S.tab === 'hub' && S.zView !== 'main') { S.zView = 'main'; render(); } return; }
  S.tab = b.dataset.tab; S.filter = 'Alle'; S.zView = 'main';
  render(); scrollTo({ top: 0 });
});

function syncHtml() {
  if (S.sync.mode === 'local') return `<div class="sync" id="sync"><span class="dot"></span>Lokal</div>`;
  let cls = 'ok', txt = 'Synchron';
  if (S.sync.error) { cls = 'err'; txt = 'Fehler'; }
  else if (!navigator.onLine) { cls = 'wait'; txt = S.sync.pending ? `Offline · ${S.sync.pending}` : 'Offline'; }
  else if (S.sync.pending) { cls = 'wait'; txt = `${S.sync.pending} ausstehend`; }
  return `<div class="sync ${cls}" id="sync"><span class="dot"></span>${txt}</div>`;
}
function renderSync() { const el = $('#sync'); if (el) el.outerHTML = syncHtml(); }

const visible = () => S.list.filter((r) => !r.deletedAt);

function renderList() {
  const status = S.tab;
  const q = norm(S.query).trim();
  let items = visible().filter((r) => r.status === status);
  const groupsPresent = [...new Set(items.map(groupOf))].sort(groupSort);
  if (S.filter !== 'Alle' && !groupsPresent.includes(S.filter)) S.filter = 'Alle';
  if (q) items = items.filter((r) => norm(`${r.name} ${r.cuisine} ${r.address} ${r.hints}`).includes(q));
  if (S.filter !== 'Alle') items = items.filter((r) => groupOf(r) === S.filter);

  const byGroup = new Map();
  for (const r of items) { const g = groupOf(r); if (!byGroup.has(g)) byGroup.set(g, []); byGroup.get(g).push(r); }
  const groups = [...byGroup.keys()].sort(groupSort);

  const focused = document.activeElement && document.activeElement.id === 'search';
  appEl.innerHTML = `
    <header id="top">
      <div class="top-row">
        <h1>${TAB_TITLES[status]}</h1>
        ${syncHtml()}
        <button class="icon-btn" data-act="search" aria-label="Suchen">${icon('search')}</button>
        <button class="icon-btn" data-act="add" aria-label="Restaurant hinzufügen">${icon('plus')}</button>
      </div>
      ${S.searchOpen ? `<input id="search" type="search" placeholder="Name, Küche, Adresse …" value="${esc(S.query)}" autocomplete="off">` : ''}
      ${groupsPresent.length > 1 ? `<div class="chips">${['Alle', ...groupsPresent].map((g) => `<button class="chip ${S.filter === g ? 'on' : ''}" data-filter="${esc(g)}">${esc(g)}</button>`).join('')}</div>` : ''}
    </header>
    <main>
      ${!S.loaded ? '<div class="empty">Lade …</div>' : items.length ? groups.map((g) => `
        <div class="group-h"><h2>${esc(g)}</h2><span>${byGroup.get(g).length}</span></div>
        ${byGroup.get(g).sort((a, b) => collator.compare(a.name, b.name)).map(cardHtml).join('')}
      `).join('') : emptyHtml(status, q)}
    </main>`;
  if (focused) { const s = $('#search'); s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
}
function groupSort(a, b) { if (a === OTHER) return 1; if (b === OTHER) return -1; return collator.compare(a, b); }

function emptyHtml(status, q) {
  if (q) return `<div class="empty"><b>Nichts gefunden</b>Kein Restaurant passt zu „${esc(S.query)}“.</div>`;
  if (status === 'wish') return `<div class="empty"><b>Noch nichts auf der Wunschliste</b>Restaurants, die ihr ausprobieren wollt, landen hier.<br><button class="pill solid" data-act="add">${icon('plus')} Restaurant hinzufügen</button></div>`;
  return `<div class="empty"><b>Noch nichts getestet</b>Tippe auf der Wunschliste auf den grünen Haken, wenn ihr dort wart.</div>`;
}

function cardHtml(r) {
  const st = stats(r);
  const open = S.expanded.has(r.id);
  const sub = [esc(r.cuisine || 'Küche offen'), r.price ? `<span class="price">${PRICE[r.price]}</span>` : ''].filter(Boolean).join(' · ');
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
        <div class="log-v ${typeof e.v === 'number' ? '' : 'note'}">${typeof e.v === 'number' ? e.v : icon('note')}</div>
        <div class="log-body">${e.t ? esc(e.t) : '<span class="muted">Ohne Notiz</span>'}<div class="d">${fmtDate(e.at)}</div></div>
        <button class="log-x" data-act="dellog" data-log="${e.id}" aria-label="Eintrag löschen">${icon('x')}</button>
      </div>`).join('') : '<div class="muted">Noch keine Einträge.</div>'}
    <button class="pill add-note" data-act="note">${icon('note')} Notiz hinzufügen</button>
  </div>`;
}

appEl.addEventListener('input', (e) => {
  if (e.target.id === 'search') { S.query = e.target.value; renderList(); }
});

appEl.addEventListener('click', (e) => {
  const chip = e.target.closest('[data-filter]');
  if (chip) { S.filter = chip.dataset.filter; renderList(); return; }
  const actEl = e.target.closest('[data-act]');
  const card = e.target.closest('.card');
  const r = card && byId(card.dataset.id);
  if (!actEl) {
    if (card && r) { S.expanded.has(r.id) ? S.expanded.delete(r.id) : S.expanded.add(r.id); renderList(); }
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
    default: hubAction(act, actEl);
  }
});

// ---------- Aktionen ----------
function markTried(r) {
  db.patch(r.id, { status: 'tried', triedAt: now() });
  toast(`„${r.name}“ ist jetzt unter Getestet`, 'Rückgängig', () => db.patch(r.id, { status: 'wish', triedAt: null }));
}

function deleteLog(r, logId) {
  const entry = r.log?.[logId]; if (!entry) return;
  db.patch(r.id, { ['log.' + logId]: DEL });
  toast(typeof entry.v === 'number' ? `Bewertung ${entry.v} gelöscht` : 'Notiz gelöscht', 'Rückgängig', () => db.patch(r.id, { ['log.' + logId]: entry }));
}

function navigate(r) {
  if (!r.address && !r.mapsUrl) { alertDialog('Keine Adresse hinterlegt', 'Über das Zahnrad kannst du eine Adresse oder einen Google-Maps-Link eintragen.'); return; }
  const q = encodeURIComponent([r.name, r.address].filter(Boolean).join(', '));
  let url;
  if (S.settings.maps === 'apple') url = `https://maps.apple.com/?q=${q}`;
  else if (r.mapsUrl && /google|goo\.gl/.test(r.mapsUrl)) url = r.mapsUrl;
  else url = `https://www.google.com/maps/search/?api=1&query=${q}`;
  window.open(url, '_blank', 'noopener');
}

// ---------- Bewertungs-Tastenfeld ----------
function openRating(r) {
  const dlg = openDialog(`
    <h2>${esc(r.name)}</h2>
    <p>Wie war's? Tippe eine Zahl.</p>
    <input class="dlg-note" id="rate-note" placeholder="Was gab's? (optional)" autocomplete="off">
    <div class="keypad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `<button data-v="${n}" class="${n === 10 ? 'ten' : ''}">${n}</button>`).join('')}</div>
    <div class="dlg-btns"><button class="ghost" data-close>Abbrechen</button></div>`);
  dlg.el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-v]'); if (!b) return;
    b.classList.add('hit');
    const v = Number(b.dataset.v);
    const t = $('#rate-note', dlg.el).value.trim();
    const id = uid(10);
    const entry = { v, at: now(), ...(t ? { t } : {}) };
    db.patch(r.id, { ['log.' + id]: entry });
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
    db.patch(r.id, { ['log.' + uid(10)]: { t, at: now() } });
    S.expanded.add(r.id);
    dlg.close();
    toast('Notiz gespeichert');
  };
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
  const q = encodeURIComponent([r.name, r.address].filter(Boolean).join(', '));
  if (r.mapsUrl) lines.push(r.mapsUrl);
  else if (r.address) lines.push(`https://www.google.com/maps/search/?api=1&query=${q}`);
  return lines.join('\n');
}

function openShare(r) {
  const dlg = openDialog(`
    <h2>${esc(r.name)} teilen</h2>
    <p>Als Bild der Kachel oder als Text, z. B. für WhatsApp.</p>
    <div class="dlg-btns">
      <button class="primary" id="sh-img">Als Bild teilen</button>
      <button class="green" id="sh-txt">Als Text teilen</button>
      <button class="ghost" data-close>Abbrechen</button>
    </div>`);
  $('#sh-img', dlg.el).onclick = async () => {
    const text = shareText(r);
    try {
      const file = renderShareImage(r);
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        dlg.close();
        await navigator.share({ files: [file], title: r.name });
        return;
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file); a.download = file.name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      dlg.close(); toast('Bild gespeichert');
    } catch (e) {
      if (e.name === 'AbortError') return;
      dlg.close(); await copyText(text);
    }
  };
  $('#sh-txt', dlg.el).onclick = async () => {
    const text = shareText(r);
    dlg.close();
    if (navigator.share) {
      try { await navigator.share({ text }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    await copyText(text);
  };
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('Text in die Zwischenablage kopiert'); }
  catch { alertDialog('Kopieren nicht möglich', text); }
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
    y += 120;
  }
  if (r.address) {
    g.fillStyle = '#fff'; g.font = font(500, 34);
    const lines = wrap(g, '📍 ' + r.address, W - 2 * P - 20).slice(0, 2);
    let ay = H - 160 - (lines.length - 1) * 44;
    for (const l of lines) { g.fillText(l, P + 10, ay); ay += 44; }
  }
  const data = c.toDataURL('image/png');
  const bin = atob(data.split(',')[1]);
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
function openEditor(r) {
  const isNew = !r;
  const d = r ? { ...r } : { name: '', cuisine: '', group: '', address: '', mapsUrl: '', price: 0, hints: '', status: S.tab === 'tried' ? 'tried' : 'wish' };
  const groupOpts = ['', ...Object.keys(GROUPS), OTHER];
  const sh = openSheet(isNew ? 'Neues Restaurant' : 'Bearbeiten', `
    ${isNew ? `<div class="paste"><p>Aus Google Maps teilen und hier einfügen: Name, Adresse und Link werden übernommen.</p><textarea id="f-paste" placeholder="Link oder Text einfügen"></textarea></div>` : ''}
    <div class="field"><label for="f-name">Name</label><input id="f-name" value="${esc(d.name)}" autocomplete="off" placeholder="z. B. Sakura Sushi"><div id="f-dup"></div></div>
    <div class="field"><label for="f-cuisine">Küche</label><input id="f-cuisine" value="${esc(d.cuisine)}" autocomplete="off" placeholder="z. B. Japanisch"><div class="sugg" id="f-sugg"></div></div>
    <div class="field"><label for="f-group">Oberkategorie</label><select id="f-group">${groupOpts.map((g) => `<option value="${esc(g)}" ${d.group === g ? 'selected' : ''}>${g ? esc(g) : 'Automatisch'}</option>`).join('')}</select></div>
    <div class="field"><label for="f-address">Adresse oder Maps-Link</label><input id="f-address" value="${esc(d.address || d.mapsUrl)}" autocomplete="off" placeholder="Straße, Ort"></div>
    <div class="field"><label>Preis pro Person</label><div class="seg" id="f-price">${PRICE.map((p, i) => `<button type="button" data-p="${i}" class="${d.price === i ? 'on' : ''}">${i ? p : '–'}</button>`).join('')}</div></div>
    <div class="field"><label for="f-hints">Hinweise</label><textarea id="f-hints" placeholder="z. B. schnell ausgebucht, 3 Wochen vorher reservieren">${esc(d.hints)}</textarea></div>
    <div class="field"><label>Liste</label><div class="seg" id="f-status"><button type="button" data-s="wish" class="${d.status === 'wish' ? 'on' : ''}">Wunschliste</button><button type="button" data-s="tried" class="${d.status === 'tried' ? 'on' : ''}">Getestet</button></div></div>
    ${isNew ? '' : `<button class="del-btn" id="f-del">Restaurant löschen</button>`}
  `, isNew ? 'Hinzufügen' : 'Speichern');
  const el = sh.el;
  const nameIn = $('#f-name', el), cuisIn = $('#f-cuisine', el), addrIn = $('#f-address', el), groupSel = $('#f-group', el);
  let cuisineTouched = Boolean(d.cuisine);

  const updGroupLabel = () => {
    const auto = groupOf({ cuisine: cuisIn.value });
    groupSel.options[0].textContent = `Automatisch (${auto})`;
  };
  const renderSugg = () => {
    const q = norm(cuisIn.value).trim();
    const used = [...new Set(S.list.map((x) => x.cuisine).filter(Boolean))];
    const all = [...new Set([...used, ...CUISINE_INDEX.map((c) => c[1]), ...EXTRA_CUISINES])];
    const list = (q ? all.filter((c) => norm(c).startsWith(q) || norm(c).includes(q)) : [...used, 'Italienisch', 'Japanisch', 'Deutsch', 'Griechisch', 'Libanesisch', 'Vietnamesisch', 'Thailändisch', 'Indisch'])
      .filter((v, i, a) => a.indexOf(v) === i).slice(0, 8);
    $('#f-sugg', el).innerHTML = list.map((c) => `<button type="button" data-c="${esc(c)}" class="${norm(c) === q ? 'on' : ''}">${esc(c)}</button>`).join('');
    updGroupLabel();
  };
  const checkDup = () => {
    const name = nameIn.value.trim();
    const box = $('#f-dup', el);
    if (name.length < 3) { box.innerHTML = ''; return; }
    const hit = visible().find((x) => x.id !== r?.id && similar({ name, address: addrIn.value }, x));
    box.innerHTML = hit ? `<div class="warn">Ähnlich: <b>${esc(hit.name)}</b> (${hit.status === 'wish' ? 'Wunschliste' : 'Getestet'}). Doppelt?<button type="button" data-open="${hit.id}">Öffnen</button></div>` : '';
  };
  const autoCuisine = () => {
    if (cuisineTouched) return;
    const g = guessCuisine(nameIn.value);
    cuisIn.value = g; renderSugg();
  };
  renderSugg();
  checkDup();

  nameIn.addEventListener('input', () => { checkDup(); autoCuisine(); });
  addrIn.addEventListener('input', checkDup);
  cuisIn.addEventListener('input', () => { cuisineTouched = true; renderSugg(); });
  $('#f-paste', el)?.addEventListener('input', (e) => {
    const p = parsePaste(e.target.value);
    if (p.name) nameIn.value = p.name;
    if (p.address) addrIn.value = p.address;
    else if (p.mapsUrl && !addrIn.value) addrIn.value = p.mapsUrl;
    d.mapsUrl = p.mapsUrl;
    autoCuisine(); checkDup();
    if (p.name || p.address || p.mapsUrl) e.target.closest('.paste').style.borderColor = 'var(--accent)';
  });
  el.addEventListener('click', (e) => {
    const c = e.target.closest('[data-c]'); if (c) { cuisIn.value = c.dataset.c; cuisineTouched = true; renderSugg(); return; }
    const p = e.target.closest('[data-p]'); if (p) { d.price = Number(p.dataset.p); $('#f-price', el).querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === p)); return; }
    const s = e.target.closest('[data-s]'); if (s) { d.status = s.dataset.s; $('#f-status', el).querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === s)); return; }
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
    if (/^https?:\/\//.test(address)) { mapsUrl = address; address = ''; }
    else if (r && address !== (r.address || '') && mapsUrl === r.mapsUrl && r.mapsUrl && address) { /* Adresse geändert, Link bleibt */ }
    const data = {
      name, cuisine: cuisIn.value.trim(), group: groupSel.value, address, mapsUrl,
      price: d.price || 0, hints: $('#f-hints', el).value.trim(), status: d.status,
    };
    if (isNew) {
      if (data.status === 'tried') data.triedAt = now();
      db.add(data);
      S.tab = data.status; render();
      toast(`„${name}“ hinzugefügt`);
    } else {
      const patch = {};
      for (const [k, v] of Object.entries(data)) if ((r[k] ?? '') !== v) patch[k] = v;
      if (patch.status === 'tried' && !r.triedAt) patch.triedAt = now();
      if (Object.keys(patch).length) db.patch(r.id, patch);
    }
    return true;
  };
  if (isNew) setTimeout(() => $('#f-paste', el)?.focus(), 300);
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

function renderHub() {
  const trash = S.list.filter((r) => r.deletedAt);
  const dups = findDuplicates();
  const views = {
    main: ['Zentrale', hubMain(trash, dups)],
    stats: ['Statistik', hubStats()],
    legend: ['Legende', hubLegend()],
    history: ['Historie', hubHistory(trash)],
    dups: ['Dubletten', hubDups(dups)],
    backup: ['Backup', hubBackup()],
    settings: ['Einstellungen', hubSettings()],
  };
  const [title, body] = views[S.zView] || views.main;
  appEl.innerHTML = `
    <header id="top"><div class="top-row">
      ${S.zView !== 'main' ? `<button class="icon-btn" data-act="z-back" aria-label="Zurück">${icon('back')}</button>` : ''}
      <h1>${title}</h1>${syncHtml()}
    </div></header>
    <main>${body}</main>`;
}

function hubRow(view, ic, title, sub, badge = '') {
  return `<button class="z-row" data-act="z-go" data-view="${view}"><span class="z-ico">${icon(ic)}</span><span class="z-txt"><b>${title}</b><span>${sub}</span></span>${badge ? `<span class="z-badge">${badge}</span>` : ''}${icon('chev', 'chev')}</button>`;
}

function hubMain(trash, dups) {
  const v = visible();
  return `
    ${S.sync.mode === 'local' ? `<div class="z-banner"><b>Lokaler Modus.</b> Die Daten liegen nur auf diesem Gerät. Für den Abgleich zwischen euren Handys muss Firebase eingerichtet sein (siehe Anleitung).</div>` : ''}
    <div class="z-list">
      ${hubRow('stats', 'stats', 'Statistik', `${v.filter((r) => r.status === 'tried').length} getestet · ${v.filter((r) => r.status === 'wish').length} auf der Wunschliste`)}
      ${hubRow('legend', 'legend', 'Legende', 'Preisstufen, Bewertung, Symbole')}
      ${dups.length ? hubRow('dups', 'dup', 'Mögliche Dubletten', 'Ähnliche Einträge prüfen und zusammenführen', dups.length) : ''}
      ${hubRow('history', 'history', 'Historie', trash.length ? `${trash.length} gelöscht · wiederherstellbar` : 'Gelöschte Restaurants', trash.length || '')}
    </div>
    <div class="z-list">
      ${hubRow('backup', 'backup', 'Backup', 'Exportieren und importieren')}
      ${hubRow('settings', 'settings', 'Einstellungen', 'Gruppencode, Karten-App, Version')}
    </div>`;
}

function hubStats() {
  const v = visible();
  const tried = v.filter((r) => r.status === 'tried');
  const rated = v.map((r) => ({ r, ...stats(r) })).filter((x) => x.n);
  const allVals = rated.flatMap((x) => Object.values(x.r.log).filter((e) => typeof e.v === 'number').map((e) => e.v));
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
      <div class="legend-row"><span class="k">1–10</span><span class="v">Jeder Besuch und jede Person gibt eine eigene Bewertung ab. Angezeigt wird der Durchschnitt aller Bewertungen.</span></div>
      <div class="legend-row"><span class="k">${icon('star')}</span><span class="v">Bewerten: öffnet das Zahlenfeld, optional mit Notiz, was ihr gegessen habt.</span></div>
    </div>
    <div class="sec-h">Symbole</div>
    <div class="z-list">
      <div class="legend-row"><span class="k">${icon('wish')}</span><span class="v">Wunschliste: Restaurants, die ihr noch ausprobieren wollt</span></div>
      <div class="legend-row"><span class="k">${icon('tried')}</span><span class="v">Getestet: dort wart ihr schon</span></div>
      <div class="legend-row"><span class="k">${icon('hub')}</span><span class="v">Zentrale: Statistik, Legende, Historie, Backup, Einstellungen</span></div>
      <div class="legend-row"><span class="k" style="color:var(--accent)">${icon('check')}</span><span class="v">Waren wir: verschiebt von der Wunschliste nach Getestet</span></div>
      <div class="legend-row"><span class="k">${icon('gear')}</span><span class="v">Bearbeiten oder löschen</span></div>
      <div class="legend-row"><span class="k">${icon('nav')}</span><span class="v">Navigieren mit der Karten-App aus den Einstellungen</span></div>
      <div class="legend-row"><span class="k">${icon('share')}</span><span class="v">Teilen als Bild oder Text</span></div>
    </div>
    <div class="sec-h">Synchronisation</div>
    <div class="z-list">
      <div class="legend-row"><span class="k"><span class="sync ok"><span class="dot"></span></span></span><span class="v">Alles ist mit der Cloud abgeglichen</span></div>
      <div class="legend-row"><span class="k"><span class="sync wait"><span class="dot"></span></span></span><span class="v">Offline oder Änderungen warten noch auf Upload. Alles bleibt gespeichert.</span></div>
      <div class="legend-row"><span class="k"><span class="sync err"><span class="dot"></span></span></span><span class="v">Fehler beim Abgleich, Details in den Einstellungen</span></div>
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
    <div class="z-banner">Der Export enthält alle Restaurants inklusive Historie als JSON-Datei. Speichere sie z. B. in OneDrive. Beim Import wird zusammengeführt, es entstehen keine doppelten Einträge.</div>
    <div class="z-list">
      <button class="z-row" data-act="z-export"><span class="z-ico">${icon('backup')}</span><span class="z-txt"><b>Exportieren</b><span>${S.list.length} Einträge als Datei</span></span></button>
      <button class="z-row" data-act="z-import"><span class="z-ico">${icon('upload')}</span><span class="z-txt"><b>Importieren</b><span>Backup-Datei einlesen</span></span></button>
    </div>
    <input type="file" id="imp-file" accept="application/json,.json" class="hidden">`;
}

function hubSettings() {
  const err = S.sync.error ? `<div class="pad" style="color:var(--danger)">Fehler: ${esc(S.sync.error.code || S.sync.error.message)}</div>` : '';
  return `
    ${S.sync.mode === 'cloud' ? `
      <div class="sec-h">Gruppencode</div>
      <div class="z-list pad">
        <div class="muted">Mit diesem Code tritt die andere Person eurer Liste bei: App öffnen, „Gruppe beitreten“, Code eingeben.</div>
        <div class="code-box">${esc(S.settings.group)}</div>
        <button class="pill" data-act="z-sharecode">${icon('share')} Code teilen</button>
      </div>` : `<div class="z-banner"><b>Lokaler Modus.</b> Sync ist noch nicht eingerichtet: firebase-config.js ist leer.</div>`}
    <div class="sec-h">Karten-App fürs Navigieren</div>
    <div class="z-list pad">
      <div class="seg" id="maps-seg"><button data-act="z-maps" data-m="google" class="${S.settings.maps === 'google' ? 'on' : ''}">Google Maps</button><button data-act="z-maps" data-m="apple" class="${S.settings.maps === 'apple' ? 'on' : ''}">Apple Karten</button></div>
      <div class="muted" style="margin-top:10px">Google Maps öffnet die App, wenn sie installiert ist, sonst die Webseite. Diese Einstellung gilt nur für dieses Handy.</div>
    </div>
    <div class="sec-h">App</div>
    <div class="z-list">
      <div class="legend-row"><span class="v">Version</span><b>${APP_VERSION}</b></div>
      <div class="legend-row"><span class="v">Synchronisation</span><b>${S.sync.mode === 'cloud' ? (navigator.onLine ? (S.sync.pending ? `${S.sync.pending} ausstehend` : 'aktuell') : 'offline') : 'lokal'}</b></div>
      ${err}
      <button class="z-row" data-act="z-reload"><span class="z-txt"><b>Neu laden</b><span>Holt sofort die neueste Version</span></span></button>
      ${S.sync.mode === 'cloud' ? `<button class="z-row" data-act="z-leave"><span class="z-txt"><b style="color:var(--danger)">Gruppe wechseln</b><span>Andere Gruppe auf diesem Handy öffnen</span></span></button>` : ''}
    </div>`;
}

async function hubAction(act, el) {
  switch (act) {
    case 'z-go': S.zView = el.dataset.view; renderHub(); scrollTo({ top: 0 }); break;
    case 'z-back': S.zView = 'main'; renderHub(); break;
    case 'z-restore': { const r = byId(el.dataset.id2); db.patch(r.id, { deletedAt: null }); toast(`„${r.name}“ wiederhergestellt`); break; }
    case 'z-purge': {
      const r = byId(el.dataset.id2);
      confirmDialog(`„${r.name}“ endgültig löschen?`, 'Das lässt sich nicht rückgängig machen, auch nicht auf dem anderen Handy.', 'Endgültig löschen', 'danger', () => { db.hardDelete(r.id); toast('Endgültig gelöscht'); });
      break;
    }
    case 'z-merge': mergeRestaurants(byId(el.dataset.a), byId(el.dataset.b)); break;
    case 'z-notdup': {
      // Paar als „kein Duplikat“ merken, damit es nicht wieder vorgeschlagen wird
      const a = byId(el.dataset.a), b = byId(el.dataset.b);
      db.patch(a.id, { ['notDup.' + b.id]: true }); db.patch(b.id, { ['notDup.' + a.id]: true });
      break;
    }
    case 'z-export': exportData(); break;
    case 'z-import': { const f = $('#imp-file'); f.onchange = () => f.files[0] && importData(f.files[0]); f.click(); break; }
    case 'z-maps': S.settings.maps = el.dataset.m; saveSettings(); renderHub(); break;
    case 'z-sharecode': {
      const text = `Tritt unserer Restaurant-Liste bei: App öffnen → „Gruppe beitreten“ → Code ${S.settings.group}\n${location.origin}${location.pathname}`;
      if (navigator.share) { try { await navigator.share({ text }); } catch { /* abgebrochen */ } } else copyText(text);
      break;
    }
    case 'z-reload': location.reload(); break;
    case 'z-leave':
      confirmDialog('Gruppe wechseln?', `Merke dir vorher den Code ${S.settings.group}, falls du zurück willst. Die Daten bleiben in der Cloud.`, 'Wechseln', 'danger', () => {
        S.settings.group = ''; saveSettings(); location.reload();
      });
      break;
  }
}

function mergeRestaurants(a, b) {
  if (!a || !b) return;
  const [keep, drop] = (a.createdAt || 0) <= (b.createdAt || 0) ? [a, b] : [b, a];
  confirmDialog('Zusammenführen?', `„${drop.name}“ geht in „${keep.name}“ auf. Bewertungen und Notizen bleiben erhalten.`, 'Zusammenführen', 'green', () => {
    const patch = {};
    for (const [id, e] of Object.entries(drop.log || {})) if (!keep.log?.[id]) patch['log.' + id] = e;
    for (const k of ['cuisine', 'address', 'mapsUrl', 'hints']) if (!keep[k] && drop[k]) patch[k] = drop[k];
    if (!keep.price && drop.price) patch.price = drop.price;
    if (drop.status === 'tried' && keep.status !== 'tried') { patch.status = 'tried'; patch.triedAt = drop.triedAt || now(); }
    if (Object.keys(patch).length) db.patch(keep.id, patch);
    db.patch(drop.id, { deletedAt: now(), mergedInto: keep.id });
    toast(`Zusammengeführt in „${keep.name}“`);
  });
}

function exportData() {
  const payload = { app: 'restaurant-tracker', schemaVersion: 1, exportedAt: new Date().toISOString(), group: S.settings.group || null, restaurants: S.list };
  const date = new Date().toISOString().slice(0, 10);
  const file = new File([JSON.stringify(payload, null, 2)], `restaurants-${date}.json`, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    navigator.share({ files: [file], title: file.name }).catch(() => {});
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Backup gespeichert');
}

async function importData(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { alertDialog('Import fehlgeschlagen', 'Die Datei ist kein gültiges Backup.'); return; }
  const list = Array.isArray(data) ? data : data.restaurants;
  if (!Array.isArray(list)) { alertDialog('Import fehlgeschlagen', 'In der Datei wurden keine Restaurants gefunden.'); return; }
  let added = 0, merged = 0;
  for (const raw of list) {
    if (!raw || !raw.name) continue;
    const { id, ...doc } = raw;
    const existing = id && byId(id);
    if (!existing) {
      if (id) { write(store.create(id, { log: {}, ...doc })); } else db.add(doc);
      added++;
      continue;
    }
    const patch = {};
    for (const [lid, e] of Object.entries(doc.log || {})) if (!existing.log?.[lid]) patch['log.' + lid] = e;
    for (const k of ['cuisine', 'address', 'mapsUrl', 'hints']) if (!existing[k] && doc[k]) patch[k] = doc[k];
    if (Object.keys(patch).length) { db.patch(existing.id, patch); merged++; }
  }
  alertDialog('Import abgeschlossen', `${added} neu angelegt, ${merged} ergänzt. Alles andere war schon vorhanden.`);
}

// ---------- Sheets, Dialoge, Toast ----------
function lockScroll(on) { document.body.style.overflow = on ? 'hidden' : ''; }

function openSheet(title, body, saveLabel) {
  const bd = document.createElement('div'); bd.className = 'backdrop';
  const el = document.createElement('div'); el.className = 'sheet'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
  el.innerHTML = `<div class="sheet-head"><button class="icon-btn" data-x aria-label="Schließen">${icon('x')}</button><h2>${esc(title)}</h2><button class="pill green" data-save>${esc(saveLabel)}</button></div><div class="sheet-body">${body}</div>`;
  document.body.append(bd, el); lockScroll(true);
  requestAnimationFrame(() => { bd.classList.add('show'); el.classList.add('show'); });
  const api = {
    el, onSave: null,
    close() { bd.classList.remove('show'); el.classList.remove('show'); lockScroll(false); setTimeout(() => { bd.remove(); el.remove(); }, 260); },
  };
  bd.onclick = () => api.close();
  $('[data-x]', el).onclick = () => api.close();
  $('[data-save]', el).onclick = () => { if (!api.onSave || api.onSave() !== false) api.close(); };
  return api;
}

function openDialog(html) {
  const bd = document.createElement('div'); bd.className = 'backdrop dlg';
  const el = document.createElement('div'); el.className = 'dialog'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
  el.innerHTML = html;
  document.body.append(bd, el);
  requestAnimationFrame(() => { bd.classList.add('show'); el.classList.add('show'); });
  const api = { el, close() { bd.classList.remove('show'); el.classList.remove('show'); setTimeout(() => { bd.remove(); el.remove(); }, 200); } };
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

let toastTimer;
function toast(msg, actionLabel, onAction) {
  const t = $('#toast'), b = $('button', t);
  $('span', t).textContent = msg;
  b.classList.toggle('hidden', !actionLabel);
  b.textContent = actionLabel || '';
  b.onclick = () => { t.classList.remove('show'); onAction && onAction(); };
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), actionLabel ? 5000 : 2500);
}

if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') window.__rt = { renderShareImage, parsePaste, shareText, S };
boot();
