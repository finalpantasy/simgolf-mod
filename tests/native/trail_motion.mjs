const percentile = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : NaN;
};

function readTimestamp(row, index) {
  if (!Array.isArray(row) || row[0] !== 'T' || row.length < 10) {
    throw new TypeError(`trailHops: malformed T row ${index}`);
  }
  const raw = row[1];
  if ((typeof raw !== 'string' && typeof raw !== 'number') || (typeof raw === 'string' && raw.trim() === '')) {
    throw new TypeError(`trailHops: malformed timestamp in T row ${index}`);
  }
  const timestamp = Number(raw);
  if (!Number.isFinite(timestamp)) {
    throw new TypeError(`trailHops: non-finite timestamp in T row ${index}`);
  }
  return timestamp;
}

// Per point, compare current speed with the time-weighted mean speed over the five prior steps.
// The window, prior-distance eligibility, still counter, and percentile convention match ball_look.
export function trailHops(rowsT) {
  if (!Array.isArray(rowsT)) throw new TypeError('trailHops: expected an array of T rows');
  const bySlot = new Map();
  const lastTimeBySlot = new Map();
  rowsT.forEach((f, index) => {
    const t = readTimestamp(f, index);
    const slot = f[2];
    if (typeof slot !== 'string' || slot.trim() === '') {
      throw new TypeError(`trailHops: missing slot in T row ${index}`);
    }
    if (lastTimeBySlot.has(slot) && t <= lastTimeBySlot.get(slot)) {
      throw new RangeError(`trailHops: timestamps must increase strictly for slot ${slot} at T row ${index}`);
    }
    lastTimeBySlot.set(slot, t);
    if (!bySlot.has(slot)) bySlot.set(slot, []);
    bySlot.get(slot).push({
      slot,
      t,
      p: [[Number(f[4]), Number(f[5])], [Number(f[6]), Number(f[7])], [Number(f[8]), Number(f[9])]],
    });
  });

  const ratios = [];
  let moving = 0;
  let still = 0;
  for (const arr of bySlot.values()) {
    for (let k = 6; k < arr.length; k++) {
      if (arr[k].t - arr[k - 6].t > 60) continue;
      for (let q = 0; q < 3; q++) {
        const step = (i) => Math.hypot(arr[i].p[q][0] - arr[i - 1].p[q][0], arr[i].p[q][1] - arr[i - 1].p[q][1]);
        const previous = [1, 2, 3, 4, 5].map((j) => step(k - j));
        const previousDistance = previous.reduce((sum, value) => sum + value, 0);
        const previousMeanDistance = previousDistance / 5;
        if (previousMeanDistance < 1) continue;

        const currentDt = arr[k].t - arr[k - 1].t;
        const previousDt = arr[k - 1].t - arr[k - 6].t;
        if (!(Number.isFinite(currentDt) && currentDt > 0 && Number.isFinite(previousDt) && previousDt > 0)) {
          throw new RangeError(`trailHops: non-positive sample interval at slot ${arr[k].slot ?? 'unknown'}, sample ${k}`);
        }
        const currentStep = step(k);
        moving++;
        if (currentStep < 0.02) still++;
        ratios.push((currentStep / currentDt) / (previousDistance / previousDt));
      }
    }
  }

  return {
    moving,
    still,
    below: ratios.filter((value) => value < 0.3).length,
    above: ratios.filter((value) => value > 2.5).length,
    p01: percentile(ratios, 0.01),
    p99: percentile(ratios, 0.99),
  };
}
