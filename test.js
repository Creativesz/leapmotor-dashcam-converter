// Self-check: node test.js <file.h264> [out.mp4]
const fs = require('fs');
const assert = require('assert');
const { convert } = require('./converter.js');

const [input, output] = process.argv.slice(2);
if (!input) { console.log('usage: node test.js <file.h264> [out.mp4]'); process.exit(1); }
const { blobParts, info } = convert(new Uint8Array(fs.readFileSync(input)));
console.log(info);
assert(info.width > 0 && info.height > 0, 'dimensions');
assert(info.frames > 0, 'frames');
assert(info.exactTiming, 'expected Leapmotor SEI timestamps');
const fps = info.frames / info.durationSec;
assert(fps > 15 && fps < 35, `plausible fps, got ${fps}`);
const mp4 = Buffer.concat(blobParts.map((p) => Buffer.from(p.buffer, p.byteOffset, p.length)));
assert.strictEqual(mp4.toString('latin1', 4, 8), 'ftyp');
// walk top-level boxes: sizes must add up to the file length
let o = 0; const types = [];
while (o < mp4.length) { const s = mp4.readUInt32BE(o); types.push(mp4.toString('latin1', o + 4, o + 8)); assert(s >= 8); o += s; }
assert.strictEqual(o, mp4.length, 'box sizes cover the file');
assert.deepStrictEqual(types, ['ftyp', 'moov', 'mdat']);
if (output) fs.writeFileSync(output, mp4);
console.log('OK', fps.toFixed(2), 'fps');
