// License keys are signed and verified on the server only.
// The old browser module carried the signing secret, so anyone could mint a key with it.
const assert = require('assert');

function freshModule() {
    delete require.cache[require.resolve('../server/utils/license')];
    return require('../server/utils/license');
}

// 1. With a secret: a key mints, verifies for its machine, and is refused for another.
process.env.LICENSE_SECRET = 'unit-test-secret-' + Date.now();
let license = freshModule();
assert.strictEqual(license.isConfigured(), true, 'a configured secret must report configured');

const key = license.generateKey({ mid: 'FP-TEST-1', biz: 'Test Cafe', type: 'LIFETIME', days: 0 });
assert.ok(key && typeof key === 'string', 'generateKey must return a key');

const ok = license.validateKey(key, 'FP-TEST-1');
assert.strictEqual(ok.valid, true, 'the key must verify for its own machine');
assert.strictEqual(ok.payload.biz, 'Test Cafe', 'payload must survive the round trip');

const wrongMachine = license.validateKey(key, 'FP-TEST-2');
assert.strictEqual(wrongMachine.valid, false, 'the key must not verify for another machine');
assert.match(wrongMachine.error, /Machine ID/i);

// 2. A tampered key is refused.
const tampered = key.slice(0, 10) + (key[10] === 'A' ? 'B' : 'A') + key.slice(11);
assert.strictEqual(license.validateKey(tampered, 'FP-TEST-1').valid, false, 'a tampered key must be refused');

// 3. An expired trial is refused.
const trial = license.generateKey({ mid: 'FP-TEST-3', biz: 'Test Cafe', type: 'TRIAL', days: -1 });
const expired = license.validateKey(trial, 'FP-TEST-3');
assert.strictEqual(expired.valid, false, 'an expired trial must be refused');
assert.match(expired.error, /Expired/i);

// 4. With no secret the module refuses instead of signing with a fallback.
delete process.env.LICENSE_SECRET;
license = freshModule();
assert.strictEqual(license.isConfigured(), false, 'no secret must report not configured');
assert.throws(() => license.generateKey({ mid: 'X', biz: 'Y' }), /LICENSE_SECRET/, 'minting without a secret must throw');
assert.strictEqual(license.validateKey('anything', 'X').valid, false, 'verifying without a secret must refuse');

console.log('license-signing: all cases pass');
