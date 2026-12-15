#!/usr/bin/env bash
# Contrôles statiques de Cartoon Instructeur, en une commande (quelques secondes).
# Usage : verif.sh [--livraison] [dépôt]   (--livraison : compare aussi avec origin/main avant un « mets à jour »)
set -u
LIV=0; [ "${1:-}" = "--livraison" ] && { LIV=1; shift; }
REPO="${1:-}"
if [ -z "$REPO" ]; then m=$(ls /home/user/*/js/montage.js 2>/dev/null | head -1); [ -n "$m" ] && REPO=$(cd "$(dirname "$m")/.." && pwd); fi
[ -d "$REPO/js" ] || { echo "ÉCHEC dépôt introuvable (donne son chemin)"; exit 2; }
cd "$REPO" || exit 2
FAIL=0; WARN=0
ok() { echo "OK         $*"; }
ko() { echo "ÉCHEC      $*"; FAIL=$((FAIL+1)); }
wa() { echo "ATTENTION  $*"; WARN=$((WARN+1)); }

# 1. syntaxe
bad=""; for f in js/*.js sw.js; do node --check "$f" 2>/dev/null || bad="$bad $f"; done
[ -z "$bad" ] && ok "syntaxe des scripts" || ko "syntaxe :$bad"
node --input-type=module --check < relais/cloudflare-worker.js 2>/dev/null && ok "syntaxe du serveur Cloudflare" || ko "syntaxe de relais/cloudflare-worker.js"

# 2. noms globaux en double (const/let/class en double = l'appli ne démarre plus ; function en double = écrasée sans bruit)
tmp=$(mktemp --suffix=.js); cat js/*.js > "$tmp"
node --check "$tmp" 2>/dev/null && ok "aucun const/let/class global en double" || ko "const/let/class global en double : $(node --check "$tmp" 2>&1 | grep -m1 -o "Identifier '[^']*' has already been declared")"
rm -f "$tmp"
dups=$(node -e 'const fs=require("fs"),s={};for(const f of fs.readdirSync("js").filter(f=>f.endsWith(".js")))fs.readFileSync("js/"+f,"utf8").split("\n").forEach((l,i)=>{const m=/^(const|let|var|class|function\*?|async function)\s+([A-Za-z_$][\w$]*)/.exec(l);if(m)(s[m[2]]=s[m[2]]||[]).push(f+":"+(i+1)+" "+m[1])});for(const[k,v]of Object.entries(s))if(v.length>1)console.log(k+" → "+v.join(" | "))')
[ -z "$dups" ] && ok "aucune fonction globale écrasée" || while IFS= read -r l; do wa "nom global déclaré deux fois : $l"; done <<< "$dups"

# 3. clés API (seulement fichier:ligne, jamais la valeur)
keys=$(git grep -nIE 'sk-ant-[A-Za-z0-9_-]{20,}|sk_[a-f0-9]{32,}|sk-[A-Za-z0-9]{32,}|AIza[0-9A-Za-z_-]{30,}|gh[pousr]_[A-Za-z0-9]{30,}|xox[abp]-[A-Za-z0-9-]{10,}' -- . ':!tests/node_modules' | cut -d: -f1,2)
[ -z "$keys" ] && ok "aucune clé API dans les fichiers suivis" || ko "clé API possible : $(echo $keys)"
untracked=$(git ls-files --others --exclude-standard | grep -v node_modules | xargs -r grep -lIE 'sk-ant-[A-Za-z0-9_-]{20,}|sk_[a-f0-9]{32,}' 2>/dev/null)
[ -z "$untracked" ] || ko "clé API possible dans un fichier non suivi : $untracked"

# 4. cohérence de livraison
node tools/empreintes.js --verifier > /tmp/verif-empreintes.log 2>&1 && ok "empreintes des fichiers à jour (?v= par fichier)" || ko "empreintes périmées, lancer node tools/empreintes.js : $(head -3 /tmp/verif-empreintes.log | tr '\n' ' ')"
miss=""; for s in $(grep -o 'src="js/[^"?]*' index.html | sed 's/src="//'); do grep -q "'./$s'" sw.js || miss="$miss $s"; done
[ -z "$miss" ] && ok "chaque script de index.html est dans APP_FILES (sw.js)" || ko "absents de APP_FILES :$miss"
# 9.3 : chaque script (sauf core.js et init.js) a sa fonction témoin dans SCRIPT_SENTINELLES (init.js), et elle existe
sent=$(node -e "
const fs=require('fs'),idx=fs.readFileSync('index.html','utf8'),init=fs.readFileSync('js/init.js','utf8');
const m=init.match(/const SCRIPT_SENTINELLES = (\{[\s\S]*?\});/); if(!m){console.log('SCRIPT_SENTINELLES introuvable');process.exit()}
const map=Function('return '+m[1])(), out=[];
for(const f of [...idx.matchAll(/<script[^>]*src=\"js\/([a-z0-9]+\.js)/g)].map(x=>x[1]).filter(f=>f!=='core.js'&&f!=='init.js')){
  if(!map[f]){out.push(f+' sans témoin');continue}
  if(!new RegExp('^(async )?function '+map[f]+'\\\\b','m').test(fs.readFileSync('js/'+f,'utf8')))out.push(f+' : '+map[f]+' introuvable');
}
for(const f of Object.keys(map)) if(!idx.includes('js/'+f)) out.push(f+' témoin d\'un fichier absent de index.html');
console.log(out.join(' ; '))" 2>&1)
[ -z "$sent" ] && ok "chaque script a sa fonction témoin (SCRIPT_SENTINELLES, init.js)" || ko "témoins des scripts : $sent"
# chaque fichier mis en cache à l'installation doit aussi être relu par le fetch du service worker (8.7 : la police .ttf ne l'était pas)
unserved=$(node -e "const s=require('fs').readFileSync('sw.js','utf8');const re=new RegExp(s.match(/own && !\/(.+?)\/\.test\(url\.pathname\)/)[1]);const f=JSON.parse(s.match(/APP_FILES = (\[[^\]]*\])/)[1].replace(/'/g,'\"'));console.log(f.filter(x=>!re.test(x.replace(/^\./,''))).join(' '))" 2>&1)
[ -z "$unserved" ] && ok "chaque fichier d'APP_FILES est relu hors ligne par le service worker" || ko "mis en cache mais jamais relu hors ligne (filtre du fetch de sw.js) : $unserved"
# copies de l'équipe dans le dépôt ECC (agents et compétences) : identiques à celles-ci, qui font foi
ECC=${ECC_DIR:-/home/user/ECC}
if [ -d "$ECC/.claude/agents" ] && [ "$(cd "$ECC" && pwd)" != "$(pwd)" ]; then
  cdiff=$(diff -rq .claude/agents "$ECC/.claude/agents" 2>&1; diff -rq .claude/skills "$ECC/.claude/skills" 2>&1)
  [ -z "$cdiff" ] && ok "copies de l'équipe dans ECC identiques" || ko "copies de l'équipe dans ECC différentes (recopier .claude/agents et .claude/skills) : $(echo "$cdiff" | head -3 | tr '\n' ' ')"
fi
orph=""; for f in js/*.js; do grep -q "src=\"$f" index.html || orph="$orph $f"; done
[ -z "$orph" ] || wa "fichiers jamais chargés par index.html :$orph"
if [ $LIV = 1 ]; then
  git fetch -q origin main 2>/dev/null
  if git rev-parse -q --verify origin/main >/dev/null; then
    [ "$(grep -o "CACHE = '[^']*'" sw.js)" != "$(git show origin/main:sw.js | grep -o "CACHE = '[^']*'")" ] && ok "CACHE de sw.js changé" || ko "CACHE de sw.js identique à main"
    [ "$(grep -m1 -o "num: '[^']*'" js/core.js)" != "$(git show origin/main:js/core.js | grep -m1 -o "num: '[^']*'")" ] && ok "nouvelle version en tête d'APP_VERSIONS ($(grep -m1 -o "num: '[^']*'" js/core.js))" || ko "APP_VERSIONS : pas de nouvelle version en tête"
    git diff --quiet origin/main -- index.html && ko "index.html identique à main : empreintes inchangées" || ok "index.html (empreintes) changé par rapport à main"
  else wa "origin/main introuvable : comparaison de livraison sautée"; fi
fi

# 5. moteur d'animation
node tests/unit-motion.js > /tmp/verif-motion.log 2>&1 && ok "tests du moteur d'animation" || ko "tests du moteur d'animation (voir /tmp/verif-motion.log)"
node tests/unit-sw.js > /tmp/verif-sw.log 2>&1 && ok "tests du service worker (hors ligne)" || ko "tests du service worker (voir /tmp/verif-sw.log)"
node tests/unit-empreintes.js > /tmp/verif-empreintes-tests.log 2>&1 && ok "tests des empreintes et du démarrage différé" || ko "tests des empreintes (voir /tmp/verif-empreintes-tests.log)"

echo "──────────"
[ $FAIL = 0 ] && echo "VERDICT : ✅ $WARN avertissement(s)" || echo "VERDICT : ❌ $FAIL échec(s), $WARN avertissement(s)"
exit $([ $FAIL = 0 ] && echo 0 || echo 1)
