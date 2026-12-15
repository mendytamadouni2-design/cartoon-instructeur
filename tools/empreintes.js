// Empreintes des fichiers de l'appli (9.4) : chaque script et la feuille de style portent dans index.html
// un ?v= égal au début de l'empreinte SHA-256 de leur contenu. Une mise à jour ne retélécharge donc
// que les fichiers réellement modifiés, au lieu de tout le code à chaque version.
// Usage : node tools/empreintes.js            (réécrit les ?v= dans index.html)
//         node tools/empreintes.js --verifier (échoue si un ?v= ne correspond plus au fichier)
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const INDEX = path.join(ROOT, 'index.html');
const verifier = process.argv.includes('--verifier');

function empreinte(fichier) {
    return crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, fichier))).digest('hex').slice(0, 10);
}

let html = fs.readFileSync(INDEX, 'utf8');
const refs = [];
html = html.replace(/(<script[^>]*\bsrc="|<link[^>]*\bhref=")((?:js|css)\/[^"?]+)(?:\?v=[^"]*)?"/g, (tout, debut, fichier) => {
    const e = empreinte(fichier);
    refs.push({ fichier, empreinte: e, actuel: (tout.match(/\?v=([^"]*)"/) || [])[1] || '' });
    return debut + fichier + '?v=' + e + '"';
});

if (!refs.length) { console.error('Aucune référence js/css trouvée dans index.html'); process.exit(1); }

if (verifier) {
    const mauvais = refs.filter(r => r.actuel !== r.empreinte);
    if (mauvais.length) {
        mauvais.forEach(r => console.error('Empreinte périmée : ' + r.fichier + ' (?v=' + (r.actuel || 'absent') + ', attendu ' + r.empreinte + ')'));
        console.error('Lance : node tools/empreintes.js');
        process.exit(1);
    }
    console.log('Empreintes à jour (' + refs.length + ' fichiers)');
} else {
    fs.writeFileSync(INDEX, html);
    console.log('Empreintes réécrites dans index.html (' + refs.length + ' fichiers)');
}
