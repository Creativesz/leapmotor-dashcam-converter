// Self-check: node test.js <file.h264> [more.h264 ...]
// Checks each file, packed vs. unpacked output, merging, and the >4 GB (co64) path with fake data.
const fs = require('fs');
const assert = require('assert');
const { convert, parse, pack, mux } = require('./converter.js');

const toBuf = (parts) => Buffer.concat(parts.map((p) => Buffer.from(p.buffer, p.byteOffset, p.length)));

function topBoxes(parts) {
  const head = toBuf(parts.slice(0, 3));
  const total = parts.reduce((s, p) => s + (p.size ?? p.length), 0);
  let o = 0; const types = [];
  while (o < head.length) {
    let s = head.readUInt32BE(o);
    types.push(head.toString('latin1', o + 4, o + 8));
    if (s === 1) s = Number(head.readBigUInt64BE(o + 8));
    assert(s >= 8); o += s;
  }
  assert.strictEqual(o, total, 'box sizes cover the file');
  return { types, head };
}

function samples(out) {
  const buf = toBuf(out.blobParts);
  return out.samples.offsets.map((o, i) => buf.subarray(o, o + out.samples.sizes[i]));
}

const inputs = process.argv.slice(2);
if (!inputs.length) { console.log('usage: node test.js <file.h264> [more.h264 ...]'); process.exit(1); }
const read = (f) => new Uint8Array(fs.readFileSync(f));

const clips = inputs.map((f) => {
  const packed = convert(read(f));
  const { info } = packed;
  assert(info.width > 0 && info.height > 0 && info.frames > 0, 'dimensions/frames');
  assert(info.exactTiming, 'expected Leapmotor SEI timestamps');
  const fps = info.frames / info.durationSec;
  assert(fps > 15 && fps < 35, `plausible fps, got ${fps}`);
  assert.deepStrictEqual(topBoxes(packed.blobParts).types, ['ftyp', 'moov', 'mdat']);
  const clip = parse(read(f));
  const plain = samples(mux([clip]));
  const fast = samples(packed);
  assert.strictEqual(fast.length, plain.length);
  fast.forEach((s, i) => assert(s.equals(plain[i]), `sample ${i} differs between packed and unpacked`));
  console.log('OK', f, info.durationSec + 's', fps.toFixed(2) + ' fps, packed == unpacked');
  return clip;
});

// Merge: mix of packed and unpacked clips must give the same frames as all-unpacked.
const mixed = inputs.map((f, i) => { const b = read(f), c = parse(b); if (i % 2) pack(b, c); return c; });
const merged = mux(mixed), mergedPlain = mux(clips);
assert.deepStrictEqual(topBoxes(merged.blobParts).types, ['ftyp', 'moov', 'mdat']);
const a = samples(merged), b = samples(mergedPlain);
assert.strictEqual(a.length, b.length);
a.forEach((s, i) => assert(s.equals(b[i]), `merged sample ${i} differs`));
console.log('OK merged', merged.info.durationSec + 's', merged.info.frames, 'frames');

// >4 GB: fake NALs given as { size } objects (like Blobs), 5 x 1 GB frames.
const c = clips[0];
const fake = { sps: c.sps, pps: c.pps, aus: c.aus.slice(0, 5).map((x) => ({ ...x, nals: [{ size: 1e9 }] })) };
const { types, head } = topBoxes(mux([fake]).blobParts);
assert.deepStrictEqual(types, ['ftyp', 'moov', 'mdat']);
assert(head.includes('co64') && !head.includes('stco'), 'uses 64-bit offsets');
console.log('OK >4GB co64');
