import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { trailHops } from './trail_motion.mjs';

function frames(dts, steps, slot = '2') {
  assert.equal(dts.length, 6);
  assert.equal(steps.length, 6);
  const times = [0];
  const x = [0];
  for (let i = 0; i < 6; i++) {
    times.push(times.at(-1) + dts[i]);
    x.push(x.at(-1) + steps[i]);
  }
  return times.map((t, i) => [
    'T', String(t), slot, '1', String(x[i]), '0', String(x[i]), '0', String(x[i]), '0', '1',
  ]);
}

function assertQuantilePass(result) {
  assert.ok(result.p01 >= 0.3, `p01 ${result.p01} must be at least 0.3`);
  assert.ok(result.p99 <= 2.5, `p99 ${result.p99} must be at most 2.5`);
}

const smooth = trailHops(frames([1, 1.5, 2, 2.5, 3, 10], [2, 3, 4, 5, 6, 20]));
assert.equal(smooth.moving, 3);
assert.equal(smooth.still, 0);
assert.equal(smooth.p01, 1);
assert.equal(smooth.p99, 1);
assertQuantilePass(smooth);
console.log('PASS smooth motion at irregular cadence');

const heldThenSnapUniform = trailHops(frames([1, 1, 1, 1, 1, 1], [2, 2, 2, 2, 0, 12]));
assert.equal(heldThenSnapUniform.moving, 3);
assert.ok(heldThenSnapUniform.p99 > 2.5);
assert.equal(heldThenSnapUniform.above, 3);
console.log('PASS held-then-snap fails at uniform cadence');

const heldThenSnapIrregular = trailHops(frames([0.75, 1.25, 2, 3, 5, 4], [1.5, 2.5, 4, 6, 0, 48]));
assert.equal(heldThenSnapIrregular.moving, 3);
assert.ok(heldThenSnapIrregular.p99 > 2.5);
assert.equal(heldThenSnapIrregular.above, 3);
console.log('PASS held-then-snap fails at irregular cadence');

const heldCurrent = trailHops(frames([1, 1, 1, 1, 1, 1], [2, 2, 2, 2, 2, 0]));
assert.equal(heldCurrent.moving, 3);
assert.equal(heldCurrent.still, 3);
assert.equal(heldCurrent.below, 3);
console.log('PASS the existing still counter counts a qualifying held frame');

const validBase = frames([1, 1, 1, 1, 1, 1], [2, 2, 2, 2, 2, 2]);
const malformedTime = validBase.map((row) => [...row]);
malformedTime[3][1] = 'not-a-timestamp';
assert.throws(() => trailHops(malformedTime), /timestamp/i);

const zeroInterval = validBase.map((row) => [...row]);
zeroInterval[3][1] = zeroInterval[2][1];
assert.throws(() => trailHops(zeroInterval), /timestamps must increase strictly/i);

const backwardsTime = validBase.map((row) => [...row]);
backwardsTime[3][1] = String(Number(backwardsTime[2][1]) - 1);
assert.throws(() => trailHops(backwardsTime), /timestamps must increase strictly/i);
assertQuantilePass(trailHops(validBase));
console.log('PASS malformed, zero-interval, and backward timestamps fail closed; zero-origin time is valid');

const rawPath = process.env.SIMGOLF_TRAIL_RAW_CSV;
if (rawPath) {
  const raw = fs.readFileSync(rawPath);
  const digest = crypto.createHash('sha256').update(raw).digest('hex');
  assert.equal(digest, 'a851225c2cd34f04e933bacf91b0e2ca950604c7803f697562364eacbda1b113');
  const text = raw.toString('utf8');
  const rowsT = text.split(/\r?\n/).filter((line) => line.startsWith('T,')).map((line) => line.split(','));
  assert.equal(rowsT.length, 1673);
  const actual = trailHops(rowsT);
  assert.equal(actual.moving, 1636);
  assert.equal(actual.below, 1);
  assert.equal(actual.above, 1);
  assertQuantilePass(actual);
  assert.ok(Math.abs(actual.p01 - 0.748255618759544) < 1e-12);
  assert.ok(Math.abs(actual.p99 - 1.2439209157623672) < 1e-12);
  console.log(
    `PASS unchanged raw capture: ${actual.moving} eligible samples, `
    + `p01 ${actual.p01.toFixed(6)}, p99 ${actual.p99.toFixed(6)}, `
    + `${actual.below} lower and ${actual.above} upper individual outliers pass the quantile gate`,
  );
} else {
  console.log('INFO optional raw capture replay not requested (set SIMGOLF_TRAIL_RAW_CSV to the private capture)');
}
