'use strict';

const Breathcut = (() => {
  // Keep channels independent so opposite polarities cannot cancel.
  function measure(channels, rate) {
    const n = channels[0]?.length;
    if (!n || !Number.isFinite(rate) || rate < 1000 || channels.some(ch => ch.length !== n)) {
      throw Error('音轨为空，或声道长度不一致。');
    }
    const step = Math.round(rate / 100);
    const levels = new Float32Array(Math.ceil(n / step));
    const peaks = new Float32Array(4096);
    for (const ch of channels) {
      for (let i = 0; i < n; i += step) {
        const end = Math.min(i + step, n);
        let square = 0, peak = 0;
        for (let j = i; j < end; j++) {
          const v = Math.abs(ch[j]);
          if (!Number.isFinite(v)) throw Error('音轨含有无效采样。');
          square += v * v;
          peak = Math.max(peak, v);
          const bucket = Math.floor(j * peaks.length / n);
          peaks[bucket] = Math.max(peaks[bucket], v);
        }
        // A brief transient 10 dB above the gate also breaks a pause.
        levels[i / step] = Math.max(levels[i / step], Math.sqrt(square / (end - i)), peak / Math.sqrt(10));
      }
    }
    return {n, rate, step, levels, peaks};
  }

  function detect({n, rate, step, levels}, db, minimumMs, padMs) {
    const gate = Math.pow(10, db / 20);
    const pad = Math.round(padMs * rate / 1000);
    const gaps = [];
    let start = 0;
    for (let i = 0; i <= levels.length; i++) {
      if (levels[i] < gate) continue;
      const end = Math.min(n, i * step);
      // Leave padding only next to a sound, never past the file edges.
      const a = start === 0 ? 0 : start + pad;
      const b = end === n ? n : end - pad;
      if (b > a && end - start < n && (end - start) * 1000 >= minimumMs * rate) {
        gaps.push({start, end, a, b, cut: true});
      }
      start = end + step;
    }
    return gaps;
  }

  function timeline(n, gaps) {
    let source = 0, length = 0;
    const spans = [];
    function append(end) {
      if (end > source) spans.push({source, end, offset: length});
      length += end - source;
    }
    for (const g of gaps) {
      if (!g.cut) continue;
      if (g.a < source || g.a >= g.b || g.b > n) throw Error('裁剪范围无效。');
      append(g.a);
      source = g.b;
    }
    append(n);
    function toEdit(pos) {
      for (const s of spans) {
        if (pos < s.end) return s.offset + Math.max(0, pos - s.source);
      }
      return length;
    }
    function toSource(pos) {
      for (const s of spans) {
        if (pos < s.offset + s.end - s.source) return s.source + pos - s.offset;
      }
      return n;
    }
    return {spans, length, toEdit, toSource};
  }

  function render(channels, rate, {spans, length}) {
    return channels.map(ch => {
      const out = new Float32Array(length);
      for (const {source, end, offset} of spans) {
        out.set(ch.subarray(source, end), offset);
        const fade = Math.min(Math.round(rate * .004), Math.floor((end - source) / 2));
        for (let j = 0; j < fade; j++) {
          const gain = .5 - .5 * Math.cos(Math.PI * j / fade);
          if (source > 0) out[offset + j] *= gain;
          if (end < ch.length) out[offset + end - source - 1 - j] *= gain;
        }
      }
      return out;
    });
  }

  function wav(channels, rate) {
    const count = channels.length, bytes = channels[0].length * count * 2;
    if (!bytes || bytes + 36 > 0xffffffff) throw Error('音轨为空或超过 WAV 长度限制。');
    const view = new DataView(new ArrayBuffer(44 + bytes));
    function label(i, str) {
      for (const c of str) view.setUint8(i++, c.charCodeAt(0));
    }
    const u16 = (i, v) => view.setUint16(i, v, true);
    const u32 = (i, v) => view.setUint32(i, v, true);
    label(0, 'RIFF'); u32(4, bytes + 36); label(8, 'WAVEfmt ');
    u32(16, 16); u16(20, 1); u16(22, count); u32(24, rate);
    u32(28, rate * count * 2); u16(32, count * 2); u16(34, 16);
    label(36, 'data'); u32(40, bytes);
    let k = 44;
    for (let j = 0; j < channels[0].length; j++) {
      for (const ch of channels) {
        const v = Math.min(1, Math.max(-1, ch[j]));
        view.setInt16(k, Math.round(v * (v < 0 ? 32768 : 32767)), true);
        k += 2;
      }
    }
    return view.buffer;
  }

  return {measure, detect, timeline, render, wav};
})();
if (typeof module !== 'undefined') module.exports = Breathcut;
