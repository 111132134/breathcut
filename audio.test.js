const {test} = require('node:test');
const assert = require('node:assert/strict');
const {measure, detect, render, timeline, wav} = require('./audio');
const desk = require('./examples/desk');
const scan = (...chs) => measure(chs, 1000);
const track = n => new Float32Array(n);

test('合成示例的区间与反选结果', () => {
  const {channels, rate} = desk();
  const m = measure(channels, rate);
  const gaps = detect(m, -40, 700, 120);
  assert.deepEqual(gaps.map(g => g.b - g.a), [27120,39360,15840,46320]);
  assert.equal(timeline(m.n, gaps).length, 303360);
  gaps[0].cut = false;
  assert.equal(timeline(m.n, gaps).length, 330480);
});
test('头尾留白只算一侧，尾帧未满 10 ms', () => {
  const m = scan(track(1517).fill(.5,700,800));
  assert.deepEqual(detect(m,-40,700,120).map(g=>[g.a,g.b]),[[0,580],[920,1517]]);
});
test('全静音和短停顿不剪，留白超出时不产生反向切口', () => {
  assert.equal(detect(scan(track(2000)),-40,700,0).length,0);
  const m = scan(track(1000).fill(1,0,200).fill(1,800));
  assert.equal(detect(m,-40,601,0).length,0);
  assert.equal(detect(m,-40,600,300).length,0);
  assert.equal(detect(m,-40,600,299).length,1);
});
test('反相和单边信号均可打断静音', () => {
  const ch = track(1800).fill(.5,800,1000);
  for(const other of [track(1800),ch.map(v=>-v)]) {
    assert.equal(detect(scan(other,ch),-40,500,0).length,2);
  }
});
test('阈值控制弱声，非法输入报错', () => {
  const m = scan(track(1100).fill(.004).fill(.7,1000));
  assert.equal(detect(m,-60,700,0).length,0);
  assert.equal(detect(m,-40,700,0).length,1);
  assert.throws(()=>scan(track(10),track(3)));
  assert.throws(()=>scan([.1,NaN]));
});
test('接合两边平滑到零，原始数组保持，时间双向映射', () => {
  const ch = track(1000).fill(1,0,200).fill(-1,800);
  const plan = timeline(1000,detect(scan(ch),-40,600,0));
  assert.equal(plan.length,400);
  const [out] = render([ch],1000,plan);
  assert.ok(out[199] === 0 && out[200] === 0);
  assert.ok(out[198] > 0 && out[198] < out[197]);
  assert.equal(ch[199],1);
  assert.equal(plan.toEdit(670),200);
  assert.equal(plan.toSource(200),800);
  assert.equal(plan.toSource(plan.toEdit(838)),838);
  assert.throws(()=>timeline(1000,[{cut:true,a:700,b:600}]));
});
test('PCM16 左右交错、限幅以及 RIFF 长度', () => {
  const buf = wav([[1.1,.5],[-2,0]],44100);
  const view = new DataView(buf);
  assert.equal(buf.byteLength,52);
  assert.equal(Buffer.from(buf).toString('ascii',0,4),'RIFF');
  assert.equal(view.getUint32(4,true),44);
  assert.equal(view.getUint16(22,true),2);
  assert.equal(view.getUint32(28,true),176400);
  assert.deepEqual([44,46,48,50].map(i=>view.getInt16(i,true)),[32767,-32768,16384,0]);
});
