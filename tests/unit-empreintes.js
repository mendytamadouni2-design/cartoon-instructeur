// Tests des empreintes de fichiers et du démarrage différé (9.4).
// Lancement : node tests/unit-empreintes.js
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
let failures = 0;
const check = (ok, label) => { console.log((ok ? '  ✅ ' : '  ❌ ') + label); if (!ok) failures++; };

console.log('\n▶ Empreintes et démarrage différé');

// Le mode --verifier de l'outil doit accepter l'état actuel
let verifierOk = true;
try { execFileSync('node', [path.join(ROOT, 'tools', 'empreintes.js'), '--verifier'], { stdio: 'pipe' }); } catch (e) { verifierOk = false; }
check(verifierOk, 'tools/empreintes.js --verifier : toutes les empreintes sont à jour');

// Chaque référence js/css porte l'empreinte de son fichier
const refs = [...html.matchAll(/(?:src|href)="((?:js|css)\/[^"?]+)\?v=([^"]+)"/g)];
check(refs.length >= 30, 'références js/css avec empreinte trouvées (' + refs.length + ')');
const mauvaises = refs.filter(([, fichier, v]) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, fichier))).digest('hex').slice(0, 10) !== v);
check(!mauvaises.length, 'chaque ?v= correspond au contenu de son fichier' + (mauvaises.length ? ' (périmés : ' + mauvaises.map(m => m[1]).join(', ') + ')' : ''));

// Tous les scripts de l'appli sont différés (l'écran s'affiche pendant le chargement)
const scripts = [...html.matchAll(/<script([^>]*)>/g)].map(m => m[1]).filter(a => /src="js\//.test(a));
check(scripts.length === 29 && scripts.every(a => /\bdefer\b/.test(a)), 'les 29 scripts de l\'appli ont defer (' + scripts.filter(a => /\bdefer\b/.test(a)).length + '/29)');

// Le petit écouteur d'erreurs du <head> repère un script en échec avant même core.js
check(/window\.scriptsEnEchec\s*=\s*\[\]/.test(html) && /tagName==='SCRIPT'/.test(html), 'écouteur d\'erreurs de scripts présent dans le <head>');

console.log(failures ? '\n❌ ' + failures + ' vérification(s) en échec' : '\n✅ Tous les tests des empreintes passent');
process.exit(failures ? 1 : 0);
