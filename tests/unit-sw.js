// Tests du service worker (sw.js) dans Node : cache hors ligne et repli quand le réseau répond mal.
// 9.3 (rapport iPhone du 4 nov.) : une réponse d'erreur du réseau ne doit plus empêcher un fichier en cache de se charger.
// Lancement : node tests/unit-sw.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
const ORIGIN = 'https://app.test';
let failures = 0;
const check = (ok, label) => { console.log((ok ? '  ✅ ' : '  ❌ ') + label); if (!ok) failures++; };

// Service worker chargé dans un bac à sable : cache en mémoire, réseau simulé
function loadSw(net, stored = {}) {
    const store = new Map(Object.entries(stored).map(([u, body]) => [new URL(u, ORIGIN + '/').href, new Response(body)]));
    const key = r => new URL(typeof r === 'string' ? r : r.url, ORIGIN + '/').href;
    const cache = {
        async match(r, o) { const k = key(r); for (const [u, v] of store) if (u === k || (o && o.ignoreSearch && u.split('?')[0] === k.split('?')[0])) return v.clone(); },
        async put(r, res) { store.set(key(r), res); },
        async add(r) { const res = await net(key(r)); if (!res.ok) throw new Error('http ' + res.status); store.set(key(r), res); }
    };
    const handlers = {}, waits = [];
    const sandbox = {
        self: { location: { origin: ORIGIN }, addEventListener: (n, f) => { handlers[n] = f; }, skipWaiting() {}, clients: { claim() {} }, registration: {} },
        caches: { open: async () => cache, keys: async () => [], delete: async () => true },
        // adresses relatives résolues comme dans un vrai service worker (par rapport à son emplacement)
        fetch: async r => net(key(r)), URL, Request: class extends Request { constructor(u, o) { super(typeof u === 'string' ? new URL(u, ORIGIN + '/').href : u, o); } }, Response, setTimeout, Promise, console
    };
    vm.createContext(sandbox); vm.runInContext(SRC, sandbox);
    return {
        store,
        async get(u) {
            let p; handlers.fetch({ request: new Request(new URL(u, ORIGIN + '/').href), respondWith: x => { p = x; }, waitUntil: x => waits.push(x) });
            const res = await p; await Promise.all(waits);
            return { status: res.status, body: await res.text() };
        },
        async install() { const w = []; handlers.install({ waitUntil: x => w.push(x) }); await Promise.all(w); }
    };
}
// réponse du site de l'appli (type « basic », comme dans le navigateur ; Node dit « default »)
const ok = body => Object.defineProperty(new Response(body, { status: 200 }), 'type', { value: 'basic' });

(async () => {
    console.log('\n▶ Service worker (hors ligne)');
    let sw = loadSw(async () => new Response('erreur', { status: 503 }), { 'js/boite.js?v=1': 'EN CACHE' });
    let r = await sw.get('js/boite.js?v=2');
    check(r.status === 200 && r.body === 'EN CACHE', 'réseau en erreur (503) : le fichier en cache est servi (' + JSON.stringify(r) + ')');
    sw = loadSw(async () => { throw new TypeError('Load failed'); }, { 'js/boite.js?v=1': 'EN CACHE' });
    r = await sw.get('js/boite.js?v=2');
    check(r.status === 200 && r.body === 'EN CACHE', 'réseau coupé : le fichier en cache est servi');
    sw = loadSw(async () => new Response('introuvable', { status: 404 }));
    r = await sw.get('js/boite.js?v=2');
    check(r.status === 404, 'réseau en erreur sans cache : la vraie réponse est rendue (' + r.status + ')');
    sw = loadSw(async () => ok('NOUVEAU'), { 'js/boite.js?v=1': 'ANCIEN' });
    r = await sw.get('js/boite.js?v=2');
    check(r.body === 'NOUVEAU' && sw.store.has(ORIGIN + '/js/boite.js?v=2'), 'réseau qui répond : la nouvelle version est servie et mise en cache (' + JSON.stringify({ body: r.body, cache: [...sw.store.keys()] }) + ')');
    sw = loadSw(async u => /boite\.js/.test(u) ? new Response('', { status: 503 }) : ok('ok'));
    await sw.install();
    const n = [...sw.store.keys()].length, total = JSON.parse(SRC.match(/APP_FILES = (\[[^\]]*\])/)[1].replace(/'/g, '"')).length;
    check(n === total - 1 && ![...sw.store.keys()].some(k => k.includes('boite.js')), 'installation : un fichier en échec n\'empêche pas de garder les autres hors ligne (' + n + '/' + total + ')');
    // 9.4 : les grosses bibliothèques d'icônes ne sont plus précachées ; elles sont gardées après leur première utilisation
    check(![...sw.store.keys()].some(k => k.includes('icons.json') || k.includes('emoji3d.json')), 'installation : icons.json et emoji3d.json ne sont pas précachés');
    let enLigne = true;
    sw = loadSw(async () => { if (!enLigne) throw new TypeError('Load failed'); return ok('ICONES'); });
    r = await sw.get('data/icons.json');
    check(r.status === 200 && r.body === 'ICONES', 'icônes demandées en ligne : servies et gardées en cache');
    enLigne = false;
    r = await sw.get('data/icons.json');
    check(r.status === 200 && r.body === 'ICONES', 'icônes redemandées hors ligne : servies depuis le cache');
    console.log(failures ? '\n❌ ' + failures + ' vérification(s) en échec' : '\n✅ Tous les tests du service worker passent');
    process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
