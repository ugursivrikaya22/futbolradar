import fs from 'node:fs';
import path from 'node:path';
import { improveOrganicSharing } from './lib/organic-growth.mjs';

const roots = ['.', 'public'].filter(dir => fs.existsSync(dir));
let changed = 0;
for (const root of roots) {
  if (!fs.existsSync(path.join(root, 'assets/og-image.png'))) throw new Error('Missing static PNG social card: ' + root);
  const files = ['index.html', 'bugunun-maclari.html', 'canli-skor.html', 'super-lig-puan-durumu.html', 'mac-sonuclari.html', 'istatistik-merkezi.html', 'gol-kralligi.html', 'asist-kralligi.html', 'en/stats-hub.html', 'en/top-scorers.html', 'en/top-assists.html', 'analizler.html', 'en/analysis.html', 'canli-maclar.html', 'canli-mac-sonuclari.html', 'en/live-football-scores.html', 'en/todays-matches.html', ...fs.readdirSync(root).filter(name => /-mac-analizi\.html$/.test(name))];
  for (const directory of ['haber', 'kose-yazilari', 'en/columns', 'mac', 'en/match', 'takimlar', 'en/team', 'mac-analizi', 'mac-raporu', 'en/match-report']) {
    const folder = path.join(root, directory);
    if (fs.existsSync(folder)) files.push(...fs.readdirSync(folder).filter(name => name.endsWith('.html')).map(name => path.join(directory, name)));
  }
  for (const file of files) {
    const target = path.join(root, file);
    if (!fs.existsSync(target)) continue;
    const before = fs.readFileSync(target, 'utf8');
    const after = improveOrganicSharing(before);
    if (after !== before) { fs.writeFileSync(target, after); changed++; }
  }
  if (root !== '.') for (const file of ['page-share.js', 'page-share.css', 'share-bar.js']) if (fs.existsSync(file)) fs.copyFileSync(file, path.join(root, file));
}
console.log(`Organic sharing: ${changed} static pages updated; no network requests.`);
