// A/B comparisons need simulation ticks. Bridge step can fall back to counting
// event-loop iterations after a presentation stall, which are not game ticks.
export async function advanceTicks(client, instance, start, count, timeoutMs = 300000) {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(count) || count < 1)
    throw new Error('advanceTicks needs an integer start and positive tick count');
  const target = start + count;
  if (!Number.isSafeInteger(target)) throw new Error('advanceTicks target is out of range');
  await client.call('pause_at', { instance, name: 'tick', value: target });
  await client.call('resume', { instance });
  const end = Date.now() + timeoutMs;
  let tick = start;
  try {
    while (Date.now() < end) {
      tick = (await client.call('get_state', { instance, names: ['tick'] })).json?.tick;
      if (!Number.isSafeInteger(tick) || tick < start || tick > target)
        throw new Error(`advanceTicks: invalid tick ${tick}, expected ${start}..${target}`);
      if (tick === target) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`advanceTicks: stopped at tick ${tick}, target ${target}, after ${timeoutMs} ms`);
  } catch (error) {
    try { await client.call('pause', { instance }); } catch { /* retain the original failure */ }
    throw error;
  }
}
