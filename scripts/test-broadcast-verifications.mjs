import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { applyVerifiedBroadcast, broadcastChannel } = require('../services/broadcastSchedule.js');
const source = { providerId:'1635659', kickoff:'2026-09-10T19:45:00+03:00', broadcast:{turkey:'TRT 1, TRT Spor ve tabii'} };
const verified = applyVerifiedBroadcast(source);
assert.equal(verified.broadcast.turkey, 'TRT 1');
// Kaynak adresi API kaydına taşınmaz (sitede bağlantı olarak görünmez);
// kaynak ADI maç sayfasının yayın bölümünde broadcastSource() ile yazılır.
assert.ok(!('broadcastSourceUrl' in verified), 'API record must not carry the source URL');
assert.equal(source.broadcast.turkey, 'TRT 1, TRT Spor ve tabii', 'Do not mutate provider/cache records');
assert.equal(broadcastChannel(source), verified.broadcast.turkey, 'Schedule and API must agree');
assert.equal(broadcastChannel({...source,kickoff:'2026-09-11T19:45:00+03:00'}),source.broadcast.turkey,'Do not leak a date-specific correction');
assert.equal(broadcastChannel({kickoff:'2026-09-10T19:45:00+03:00'}),'','Never invent a channel');

// Hakem: elle doğrulama boşluğu doldurur, sağlayıcı kaydını EZMEZ.
const bjk = { providerId:'2594885', kickoff:'2026-09-17T22:00:00+03:00', broadcast:null, referee:null };
const bjkVerified = applyVerifiedBroadcast(bjk);
assert.equal(bjkVerified.broadcast.turkey, 'TRT 1');
assert.equal(bjkVerified.referee, 'Andrea Colombo (İtalya)');
assert.ok(bjkVerified.refereeSourceUrl, 'Verified referee must carry its source');
assert.equal(applyVerifiedBroadcast({...bjk, referee:'Sahadaki Hakem'}).referee, 'Sahadaki Hakem', 'Provider referee wins over the pre-match announcement');
assert.equal(applyVerifiedBroadcast({...bjk, kickoff:'2026-09-18T22:00:00+03:00'}).referee, null, 'Do not leak a date-specific correction');

console.log('Broadcast verification OK: dated source, shared output, no mutation or inferred channel; referee fills only the gap');

// The verified stadium, referee and separate 4K feed belong to TFF match 317911 only.
const fixtures = require('../data/super-lig-fixtures.json');
const eyupspor = fixtures.rounds.flatMap((round) => round.matches)
  .find((match) => String(match.tffMatchId) === '317911');
assert.ok(eyupspor, 'Expected the official Eyüpspor–Galatasaray fixture');
assert.equal(eyupspor.kickoff, '2026-12-12T19:00:00+03:00');
assert.equal(eyupspor.venue, 'Recep Tayyip Erdoğan Stadyumu');
const decorated = applyVerifiedBroadcast(eyupspor);
assert.equal(decorated.referee, 'Fatih Tokail');
assert.equal(decorated.broadcast.turkey, 'beIN SPORTS 1 / beIN SPORTS 1 4K');
assert.equal(broadcastChannel(eyupspor), decorated.broadcast.turkey);
const nextDay = applyVerifiedBroadcast({ ...eyupspor, kickoff: '2026-12-13T19:00:00+03:00' });
assert.notEqual(nextDay.referee, 'Fatih Tokail');
assert.doesNotMatch(nextDay.broadcast?.turkey || '', /4K/);
console.log('Eyüpspor–Galatasaray verified fixture: stadium, referee, channel, 4K and date isolation OK');
