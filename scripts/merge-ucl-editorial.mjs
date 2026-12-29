import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { calendarMateriallyDifferent } from './lib/stableSyncCompare.mjs';

const require = createRequire(import.meta.url);
const { normalizeKey } = require('../services/competitionCatalog.js');
const { sameClub } = require('../services/superLigTeams.js');

const CL = 'sampiyonlar-ligi';
const scoreOk = (s) => [s?.home, s?.away].every(n => Number.isInteger(n) && n >= 0);
const statuses = (r) => [r.status, r.providerStatus].filter(Boolean).map(s => String(s).toUpperCase());
const final = (r) => statuses(r).some(s => ['FINISHED', 'FT', 'AET', 'PEN', 'AWARDED'].includes(s)) && scoreOk(r.score);
const scheduled = (r) => statuses(r).every(s => ['SCHEDULED', 'TIMED', 'TBD', 'NS'].includes(s));
const day = (v) => new Date(Date.parse(v) + 10800000).toISOString().slice(0, 10);
const club = (a, b) => Boolean(a && b && (normalizeKey(a) === normalizeKey(b) || sameClub(a, b)));
const same = (a, b) => a?.competitionId === CL && Number.isFinite(Date.parse(a.kickoff)) && day(a.kickoff) === day(b.kickoff) && club(a.homeTeam, b.homeTeam) && club(a.awayTeam, b.awayTeam);

export function mergeUclEditorial(calendar, incoming) {
  if (!Array.isArray(calendar?.matches) || !Array.isArray(incoming) || !incoming.length) {
    throw new Error('Geçerli takvim ve boş olmayan editoryal liste gerekli.');
  }
  for (const [i, row] of incoming.entries()) {
    if (row?.competitionId !== CL || row.source !== 'manual_verified' || row.dataStatus !== 'manual_verified'
        || row.kickoffConfirmed !== true || !row.id || !normalizeKey(row.homeTeam) || !normalizeKey(row.awayTeam)
        || club(row.homeTeam, row.awayTeam) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+03:00$/.test(row.kickoff)
        || !Number.isFinite(Date.parse(row.kickoff)) || row.time !== row.kickoff.slice(11, 16)
        || !Number.isFinite(Date.parse(row.fetchedAt))
        || !(row.status === 'FINISHED' ? scoreOk(row.score) : row.status === 'SCHEDULED' && row.score?.home === null && row.score?.away === null)) {
      throw new Error(`Geçersiz editoryal ŞL satırı (${i + 1}).`);
    }
    if (incoming.slice(0, i).some(item => item.id === row.id || same(item, row))) {
      throw new Error(`Yinelenen editoryal ŞL satırı (${i + 1}).`);
    }
  }
  const matches = calendar.matches.slice();
  for (const row of incoming) {
    const positions = matches.flatMap((old, i) => same(old, row) ? [i] : []);
    if (positions.length > 1) throw new Error(`Takvimde birden fazla ŞL eşleşmesi: ${row.id}`);
    if (!positions.length) {
      if (matches.some(old => old.id === row.id)) throw new Error(`Takvim kimliği çakıştı: ${row.id}`);
      matches.push(row);
      continue;
    }
    const i = positions[0], old = matches[i];
    if (final(old) || (row.status === 'SCHEDULED' && !scheduled(old))) continue;
    // Preserve stable site identity and existing live-lookup aliases.
    const next = { ...old, ...row, id: old.id, homeTeam: old.homeTeam, awayTeam: old.awayTeam };
    if (old.providerIds || row.providerIds) next.providerIds = { ...row.providerIds, ...old.providerIds };
    if (old.providerId) next.providerId = old.providerId;
    matches[i] = next;
  }
  const at = new Date(Math.max(...incoming.map(r => Date.parse(r.fetchedAt)))).toISOString();
  return { ...calendar, matches, uclEditorialSync: { at, rows: incoming.length } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const input = 'data/ucl-editorial-fixtures.json';
  const canonical = 'data/fixture-calendar.json';
  const mirror = 'public/data/fixture-calendar.json';
  const before = fs.readFileSync(canonical, 'utf8');
  const previous = JSON.parse(before);
  const merged = mergeUclEditorial(previous, JSON.parse(fs.readFileSync(input, 'utf8')));
  const serialized = JSON.stringify(merged, null, 2) + '\n';
  if (process.argv.includes('--apply')) {
    if (calendarMateriallyDifferent(previous, merged)) fs.writeFileSync(canonical, serialized);
    if (calendarMateriallyDifferent(previous, merged) && (!fs.existsSync(mirror) || fs.readFileSync(mirror, 'utf8') !== serialized)) {
      fs.writeFileSync(mirror, serialized);
    }
  }
  console.log(`[ucl-editorial] ${merged.uclEditorialSync.rows} satır, doğrulama ${merged.uclEditorialSync.at}.`);
}
