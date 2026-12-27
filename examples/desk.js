'use strict';

// Filtered noise with several uneven envelopes, like paper sliding across a desk.
function desk() {
  const rate = 24000;
  const ch = new Float32Array(rate * 18);
  let seed = 7397;
  function noise() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2147483648 - 1;
  }
  for (let i = 0; i < ch.length; i++) ch[i] = noise() * .001;
  for (const [start, end] of [[.12, 2.51], [3.87, 6.02], [7.88, 9.1], [10, 13.26], [15.42, 17.9]]) {
    let t = start;
    while (t < end) {
      const span = Math.min(end - t, .32 + .24 * noise());
      const amp = .47 + .35 * noise();
      let low = 0, high = 0;
      for (let i = 0; i < rate * span; i++) {
        low = low * .91 + .09 * noise();
        high = high * .47 + .53 * noise();
        const x = i / (rate * span);
        ch[Math.round(rate*t) + i] += amp * (low * 1.9 + high * .32) * Math.sin(Math.PI * Math.sqrt(x));
      }
      t += span + .05 + .045 * noise();
    }
  }
  return {channels: [ch], rate, name: '纸页摩擦 · 合成示例'};
}

if (typeof module !== 'undefined') module.exports = desk;
