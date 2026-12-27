'use strict';

const $ = id => document.getElementById(id);
const knobs = [$('db'), $('minimum'), $('pad')];
let audio, scan, gaps, plan, output;
let context, player, origin, cursor = 0, edited = false, request = 0;
const seconds = frames => frames / audio.rate;
const pad2 = n => String(n).padStart(2, '0');
function time(frames) {
  const t = Math.round(seconds(frames) * 100);
  return pad2(Math.floor(t / 6000)) + ':' + pad2(Math.floor(t / 100) % 60) + '.' + pad2(t % 100);
}

function load(next) {
  const metrics = Breathcut.measure(next.channels, next.rate);
  stop();
  audio = next; scan = metrics; cursor = 0;
  $('name').textContent = next.name;
  $('spec').textContent = next.rate / 1000 + ' kHz · ' + (next.channels.length === 1 ? '单声道' : '立体声');
  $('message').textContent = '';
  analyze();
  mode(false);
}
function analyze() {
  stop();
  knobs.forEach((k, i) => k.previousElementSibling.value = k.value + (i ? ' ms' : ' dBFS'));
  gaps = Breathcut.detect(scan, ...knobs.map(k => Number(k.value)));
  $('count').textContent = gaps.length + ' 处';
  const list = $('list');
  list.replaceChildren();
  if (!gaps.length) {
    list.textContent = '没有可剪的停顿。请检查阈值、留白，或确认录音里有声音。';
  }
  gaps.forEach((g, i) => {
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = '<button><b>' + pad2(i + 1) + '</b>' + time(g.a) + ' – ' + time(g.b)
      + '</button><span>−' + seconds(g.b - g.a).toFixed(2) + ' s</span>'
      + '<label><input type="checkbox" checked><span>移除</span></label>';
    const check = row.querySelector('input');
    check.setAttribute('aria-label', '移除第 ' + (i + 1) + ' 段');
    check.onchange = () => {
      g.cut = check.checked;
      check.nextElementSibling.textContent = g.cut ? '移除' : '保留';
      refresh();
    };
    row.querySelector('button').onclick = () => {
      stop(); cursor = Math.max(0, g.a - audio.rate / 2); play();
    };
    list.append(row);
  });
  refresh();
}
function refresh() {
  stop();
  output = null;
  plan = Breathcut.timeline(scan.n, gaps);
  $('all').disabled = !gaps.length;
  $('all').textContent = gaps.every(g => g.cut) ? '全部保留' : '全部移除';
  $('duration').textContent = time(plan.length);
  $('summary').textContent = '原长 ' + time(scan.n) + ' · 剪去 ' + seconds(scan.n - plan.length).toFixed(2) + ' 秒';
  draw();
  position();
}

function draw() {
  const canvas = document.querySelector('canvas');
  const w = canvas.clientWidth, h = canvas.clientHeight, dpr = devicePixelRatio;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.font = '11px Menlo, monospace';
  const units = seconds(scan.n) / (w / 75);
  const decade = 10 ** Math.floor(Math.log10(units));
  const major = [1, 2, 5, 10].find(n => n * decade >= units) * decade;
  for (let i = 0; i * major / 5 < seconds(scan.n); i++) {
    const sec = i * major / 5, x = Math.floor(sec / seconds(scan.n) * w);
    ctx.fillStyle = '#7194a2';
    ctx.fillRect(x, i % 5 ? 25 : 21, 1, i % 5 ? 4 : 8);
    if (i % 5) continue;
    ctx.fillStyle = '#23485b'; ctx.fillRect(x, 30, 1, h - 30);
    ctx.fillStyle = '#bad4de';
    if (x < w - 40) ctx.fillText(major < 1 ? +sec.toPrecision(5) + 's' : time(sec * audio.rate).slice(0,5), x, 13);
  }
  const mid = Math.round((h + 29) / 2);
  ctx.fillStyle = '#33586b'; ctx.fillRect(0, 29, w, 1); ctx.fillRect(0, h-1, w, 1);
  ctx.fillStyle = '#84ebd5';
  const peaks = scan.peaks, bars = Math.min(w, scan.n);
  for (let x = 0; x < bars; x++) {
    let amp = 0;
    for (let i = Math.floor(x * peaks.length / bars); i < (x + 1) * peaks.length / bars; i++) amp = Math.max(amp, peaks[i]);
    const half = Math.max(.5, Math.min(1, amp) * (h - 36) / 2);
    ctx.fillRect(x * w / bars, mid - half, Math.ceil(w / bars), half * 2);
  }
  gaps.forEach((g, i) => {
    const a = Math.floor(w * g.a / scan.n), b = Math.ceil(w * g.b / scan.n);
    ctx.save();
    ctx.beginPath(); ctx.rect(a, 30, b - a, h - 31); ctx.clip();
    if (g.cut) {
      ctx.fillStyle = '#ff987322'; ctx.fillRect(a, 30, b - a, h);
      ctx.strokeStyle = '#ff987342';
      ctx.beginPath();
      for (let j = a; j < b + h; j += 8) { ctx.moveTo(j, 30); ctx.lineTo(j-h*.6, h); }
      ctx.stroke();
    }
    ctx.fillStyle = g.cut ? '#ff9873' : '#b1c8d1';
    ctx.fillRect(a, 30, 1, h); ctx.fillRect(b - 1, 30, 1, h);
    if (b - a > 24) {
      ctx.fillRect(a, 30, 24, 18); ctx.fillStyle = '#0d3247'; ctx.fillText(pad2(i+1), a+5, 43);
    }
    ctx.restore();
  });
}

function position() {
  const t = edited ? plan.toEdit(cursor) : cursor;
  const total = edited ? plan.length : scan.n;
  $('clock').innerHTML = time(t) + ' <small>/ ' + time(total) + '</small>';
  $('cursor').style.left = cursor / scan.n * 100 + '%';
  $('seek').value = cursor / scan.n * 10000;
  $('seek').setAttribute('aria-valuetext', time(cursor));
}
function stop() {
  if (player) {
    player.onended = null; player.stop(); player.disconnect(); player = null;
  }
  $('play').setAttribute('aria-label', '播放');
  $('play').querySelector('path').setAttribute('d','M4 2v16l14-8z');
}
function editedAudio() {
  return output ??= Breathcut.render(audio.channels, audio.rate, plan);
}
function play() {
  stop();
  try {
    context ??= new AudioContext();
    if (context.state !== 'running') context.resume().catch(() => {
      stop(); $('message').textContent = '浏览器未允许播放声音。';
    });
    const tracks = edited ? editedAudio() : audio.channels;
    let offset = edited ? plan.toEdit(cursor) : cursor;
    if (offset >= tracks[0].length) offset = 0;
    const buffer = context.createBuffer(tracks.length, tracks[0].length, audio.rate);
    tracks.forEach((ch, i) => buffer.copyToChannel(ch, i));
    const node = context.createBufferSource();
    node.buffer = buffer; node.connect(context.destination);
    node.onended = () => {
      if (player !== node) return;
      stop(); cursor = 0; position();
    };
    player = node;
    origin = context.currentTime - seconds(offset);
    node.start(0, seconds(offset));
    $('play').setAttribute('aria-label', '暂停');
    $('play').querySelector('path').setAttribute('d','M4 3h4v14H4zM12 3h4v14h-4z');
    function tick() {
      if (player !== node) return;
      const now = Math.round((context.currentTime - origin) * audio.rate);
      cursor = edited ? plan.toSource(now) : Math.min(scan.n, now);
      position(); requestAnimationFrame(tick);
    }
    tick();
  } catch {
    stop(); $('message').textContent = '浏览器无法播放这段录音。可以导出 WAV 到本地试听。';
  }
}
function mode(next) {
  const resume = !!player;
  stop(); edited = next;
  $('raw').setAttribute('aria-pressed', !edited);
  $('edit').setAttribute('aria-pressed', edited);
  position();
  if (resume) play();
}

async function openTrack(file) {
  if (!file) return;
  const id = ++request;
  stop();
  $('save').disabled = true;
  $('message').textContent = '正在解码 ' + file.name;
  try {
    if (file.size > 96 * 1024 * 1024) throw Error('请选 96 MiB 以内的短录音。');
    context ??= new AudioContext();
    const bytes = await file.arrayBuffer();
    if (id !== request) return;
    const buffer = await context.decodeAudioData(bytes);
    if (id !== request) return;
    if (buffer.numberOfChannels > 2 || buffer.length * buffer.numberOfChannels > 48000000) {
      throw Error('请选单声道或立体声录音，解码后总采样数需在 4800 万以内。');
    }
    load({name: file.name, rate: buffer.sampleRate,
      channels: Array.from({length: buffer.numberOfChannels}, (_, i) => buffer.getChannelData(i))});
  } catch (error) {
    if (id === request) $('message').textContent = error.constructor === Error ? error.message : '无法解码。请试试未压缩的 PCM WAV 文件。';
  } finally {
    if (id === request) $('save').disabled = false;
  }
}
$('open').onclick = () => $('file').click();
$('file').onchange = e => { openTrack(e.target.files[0]); e.target.value = ''; };
window.ondragover = e => e.preventDefault();
window.ondrop = e => { e.preventDefault(); openTrack(e.dataTransfer.files[0]); };
$('sample').onclick = () => { request++; load(desk()); $('save').disabled = false; };
$('play').onclick = () => player ? stop() : play();
$('home').onclick = () => { stop(); cursor = 0; position(); };
$('raw').onclick = () => mode(false);
$('edit').onclick = () => mode(true);
let resumeSeek = false;
$('seek').oninput = e => {
  resumeSeek ||= !!player; stop(); cursor = Math.round(scan.n * e.target.value / 10000); position();
};
$('seek').onchange = () => { if (resumeSeek) play(); resumeSeek = false; };
knobs.forEach(k => k.oninput = analyze);
$('reset').onclick = () => { knobs.forEach(k => k.value = k.defaultValue); analyze(); };
$('all').onclick = () => {
  const cut = !gaps.every(g => g.cut);
  gaps.forEach(g => g.cut = cut);
  document.querySelectorAll('.row input').forEach(c => {
    c.checked = cut; c.nextElementSibling.textContent = cut ? '移除' : '保留';
  });
  refresh();
};
$('save').onclick = () => {
  try {
    const wav = Breathcut.wav(editedAudio(), audio.rate);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([wav], {type:'audio/wav'}));
    a.download = audio.name.replace(/\.[^.]+$/, '') + '-cut.wav';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  } catch { $('message').textContent = '导出失败。请尝试较短的录音。'; }
};
load(desk());
window.addEventListener('resize', draw);
