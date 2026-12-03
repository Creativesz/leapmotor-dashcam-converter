// Self-check: node test.js <file.h264> [more.h264 ...]
// Checks each file, merging all given files, and the >4 GB (co64) path with fake data.
const fs = require('fs');
const assert = require('assert');
const { convert, parse, mux } = require('./converter.js');

function topBoxes(parts) {
  const head = Buffer.concat(parts.slice(0, 3).map((p) => Buffer.from(p.buffer, p.byteOffset, p.length)));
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

const inputs = process.argv.slice(2);
if (!inputs.length) { console.log('usage: node test.js <file.h264> [more.h264 ...]'); process.exit(1); }

const clips = inputs.map((f) => {
  const bytes = new Uint8Array(fs.readFileSync(f));
  const { blobParts, info } = convert(bytes);
  assert(info.width > 0 && info.height > 0 && info.frames > 0, 'dimensions/frames');
  assert(info.exactTiming, 'expected Leapmotor SEI timestamps');
  const fps = info.frames / info.durationSec;
  assert(fps > 15 && fps < 35, `plausible fps, got ${fps}`);
  assert.deepStrictEqual(topBoxes(blobParts).types, ['ftyp', 'moov', 'mdat']);
  console.log('OK', f, info.durationSec + 's', fps.toFixed(2) + ' fps');
  return parse(bytes);
});

const merged = mux(clips);
assert.deepStrictEqual(topBoxes(merged.blobParts).types, ['ftyp', 'moov', 'mdat']);
assert.strictEqual(merged.info.frames, clips.reduce((s, c) => s + c.aus.length, 0));
console.log('OK merged', merged.info.durationSec + 's', merged.info.frames, 'frames');

// >4 GB: fake NALs given as { size } objects (like Blobs), 5 x 1 GB frames.
const c = clips[0];
const fake = { sps: c.sps, pps: c.pps, aus: c.aus.slice(0, 5).map((a) => ({ ...a, nals: [{ size: 1e9 }] })) };
const bigOut = mux([fake]);
const { types, head } = topBoxes(bigOut.blobParts);
assert.deepStrictEqual(types, ['ftyp', 'moov', 'mdat']);
assert(head.includes('co64') && !head.includes('stco'), 'uses 64-bit offsets');
console.log('OK >4GB co64');
