import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { mergeUclEditorial } from './merge-ucl-editorial.mjs';
const load = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const rows = load('data/ucl-editorial-fixtures.json');
const arsenal = rows.find(r => r.id === 'arsenal-real-madrid-2026-12-09');
const old = { ...arsenal, id: 'saved-url', homeTeam: 'Arsenal FC', providerIds: { apiFootball: '42' }, source: 'old' };
const other = { ...old, id: 'other', competitionId: 'avrupa-ligi' };

test('all nine fixtures, nine finals, and repeatable sync without changing unrelated freshness', () => {
  const calendar = { fetchedAt: '2026-11-30T00:00:00Z', matches: [other, old] };
  const got = mergeUclEditorial(calendar, rows);
  assert.equal(got.matches.length, 19);
  assert.equal(got.matches[0], other);
  assert.equal(got.matches[1].id, old.id);
  assert.equal(got.matches[1].providerIds.apiFootball, '42');
  assert.equal(got.matches[1].kickoff, '2026-12-09T23:00:00+03:00');
  assert.equal(got.matches.filter(r => r.competitionId === 'sampiyonlar-ligi' && r.status === 'SCHEDULED').length, 9);
  assert.equal(got.matches.filter(r => r.status === 'FINISHED').length, 9);
  assert.equal(got.fetchedAt, calendar.fetchedAt);
  assert.deepEqual(mergeUclEditorial(got, rows), got);
});
test('protects a live or terminal score and rejects unverified or duplicate data', () => {
  for (const status of ['LIVE', 'FINISHED']) {
    const protectedRow = { ...old, status, score: { home: 2, away: 1 } };
    assert.equal(mergeUclEditorial({ matches: [protectedRow] }, [arsenal]).matches[0], protectedRow);
  }
  assert.throws(() => mergeUclEditorial({ matches: [] }, [arsenal, {...arsenal, id: 'duplicate'}]), /Yinelenen/);
  assert.throws(() => mergeUclEditorial({ matches: [] }, [{ ...arsenal, kickoffConfirmed: false }]), /Geçersiz/);
  assert.throws(() => mergeUclEditorial({ matches: [] }, [{ ...arsenal, status: 'FINISHED' }]), /Geçersiz/);
});
