// Cloudflare Worker: löst Karten-Kurzlinks auf (Google maps.app.goo.gl, Apple maps.apple/p/…).
// Aufruf: GET /?url=<Kurzlink>  →  { "url": "<vollständiger Karten-Link>" }
// Folgt nur Weiterleitungen und lädt keine Inhalte. Erlaubt nur Karten-Kurzlinks, damit der Worker kein offener Proxy ist.

const ALLOWED_ORIGINS = ['https://googleearth991.github.io', 'http://localhost:5178', 'http://127.0.0.1:5178'];
const SHORT_HOSTS = ['maps.app.goo.gl', 'goo.gl', 'g.co', 'maps.apple', 'apple.co'];
const FINAL_HOSTS = /(^|\.)google\.[a-z.]+$|(^|\.)apple\.com$|^maps\.apple$/;

function cors(origin) {
  const allow = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return { 'Access-Control-Allow-Origin': allow, 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Vary': 'Origin' };
}
function json(body, status, origin) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=86400', ...cors(origin) } });
}

export default {
  async fetch(request) {
    const origin = request.headers.get('Origin') || '';
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors(origin) });
    const target = new URL(request.url).searchParams.get('url');
    if (!target) return json({ error: 'url fehlt' }, 400, origin);
    let current;
    try { current = new URL(target); } catch { return json({ error: 'ungültige url' }, 400, origin); }
    if (current.protocol !== 'https:' || !SHORT_HOSTS.includes(current.hostname)) return json({ error: 'nur Karten-Kurzlinks' }, 400, origin);

    for (let hop = 0; hop < 6; hop++) {
      if (!SHORT_HOSTS.includes(current.hostname) && FINAL_HOSTS.test(current.hostname)) {
        // Google schickt EU-Nutzer manchmal über consent.google.com mit dem Ziel im Parameter "continue"
        if (current.hostname === 'consent.google.com' && current.searchParams.get('continue')) {
          current = new URL(current.searchParams.get('continue'));
          continue;
        }
        return json({ url: current.toString() }, 200, origin);
      }
      const res = await fetch(current.toString(), { method: 'GET', redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (Restaurant-Tracker Link-Aufloeser)' } });
      const loc = res.headers.get('Location');
      if (!loc) break;
      current = new URL(loc, current);
      if (!SHORT_HOSTS.includes(current.hostname) && !FINAL_HOSTS.test(current.hostname)) break;
    }
    if (FINAL_HOSTS.test(current.hostname) && !SHORT_HOSTS.includes(current.hostname)) return json({ url: current.toString() }, 200, origin);
    return json({ error: 'konnte nicht aufgelöst werden' }, 422, origin);
  },
};
