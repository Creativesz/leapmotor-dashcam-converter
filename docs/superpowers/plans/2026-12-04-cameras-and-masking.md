# Camera Selection and Hiding On-Screen Info Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One page with a Lossless / Edit switch: Lossless can show a single camera without re-encoding; Edit re-encodes in the browser to pick cameras, save cameras separately, and black out speed, date and VIN.

**Architecture:** `converter.js` gains an SPS crop rewrite and two `mux` options (crop is done on the clip, `anonymous` blanks the MP4 dates). New `encoder.js` holds pure layout/mask helpers (tested in Node) and a WebCodecs decode → canvas → encode pipeline whose Annex-B output goes back through `parse` + `mux`. `app.js` gets a mode bar, persisted options, and one `build()` function that every button uses.

**Tech Stack:** Plain browser JavaScript, no build step. WebCodecs (`VideoDecoder`, `VideoEncoder`, `VideoFrame`), `OffscreenCanvas`. Node 18+ for `test.js`.

**Spec:** `docs/superpowers/specs/2026-12-04-cameras-and-masking-design.md`

## Global Constraints

- Lossless mode default; with Camera "All four" it must produce byte-identical output to today and stay as fast.
- No network requests; Content-Security-Policy stays `default-src 'none'; script-src 'self'; …`. No worker is planned, so no `worker-src` change.
- No external libraries.
- Quadrants (x, y, 640×480): front (0,0), rear (640,0), left (0,480), right (640,480).
- Edit layouts: 1 camera 640×480; 2 cameras 1280×480 side by side in order front, rear, left, right; 3 cameras 1280×960 grid with the left-out camera black; 4 cameras 1280×960 as recorded.
- Separate files: one 640×480 video per checked camera, name suffix ` front` / ` rear` / ` left` / ` right` before `.mp4`.
- Hide date (Edit only): MP4 creation/modification times written as 0; names ignore the File names setting: `video N.mp4` (N = 1-based position among ready clips in the list), `trip N.mp4` (N = 1-based position in the Trips list), plus camera suffix and `_trim` where they apply.
- A black rectangle is drawn only if its camera is in that output.
- Edit quality: bitrate = source bits per pixel per second × output pixels; one fixed setting.
- One encode at a time; others wait. Busy button shows a percentage and cancels the job when clicked.
- Edit unavailable (no `VideoEncoder`, or H.264 config unsupported): Edit switch disabled with a one-line reason; Lossless works.
- Lossless single-camera UI text: "Only changes what is shown. The file still contains all cameras. To really remove them, use Edit."
- All work on branch `cameras` (GitHub Pages serves `main`); merge only after the final check. Git identity must be set on the machine before the first commit.

## Review Focus

1. **Clips without SEI timestamps** (other Leapmotor models): Edit output must still be produced at the 25 fps fallback, not crash on `ts === null`. → test in Task 3.
2. **Hide VIN with Right unchecked / Hide speed with Front unchecked:** no stray black box on another camera's spot. → test in Task 2.
3. **Cancel mid-encode, then start another save:** decoder/encoder closed, buttons restored, next job runs. → manual check in Task 5.
4. **Separate files + Download all over many clips:** 4 downloads per clip must not be dropped by the browser (keep the 500 ms gap per download). → manual check in Task 5.
5. **Camera in Lossless + trim:** trimmed file must stay cropped. → test in Task 1.

---

### Task 1: SPS crop in converter.js

**Files:**
- Modify: `converter.js` (bitReader, new `cropSPS`, new `crop`, `mux` options, export)
- Test: `test.js`

**Interfaces:**
- Produces: `QUADRANTS = { front: [0,0], rear: [640,0], left: [0,480], right: [640,480] }` (exported).
- Produces: `cropSPS(sps: Uint8Array, rect: {x, y, w, h}) -> Uint8Array`: same SPS with `frame_cropping` set so the visible area is `rect` (crop values in 2-pixel units for 4:2:0), emulation-prevention bytes re-added. Throws if `rect` doesn't fit the coded size.
- Produces: `crop(clip, cam: 'front'|'rear'|'left'|'right') -> clip`: new clip whose `sps` and every type-7 NAL in `aus[].nals` are replaced by the cropped SPS. Requires an unpacked clip (`clip.region` undefined), throws otherwise.
- Produces: `mux(clips, opts = {})` with `opts.anonymous: boolean` → `mp4Time` 0 and `info.startUs` null. Existing callers unchanged.

- [ ] **Step 1: Write the failing tests** (append to `test.js`, using the first input file)

```js
const { cropSPS, crop, QUADRANTS, parseSPS } = require('./converter.js');
for (const cam of Object.keys(QUADRANTS)) {
  const [x, y] = QUADRANTS[cam];
  const s = parseSPS(cropSPS(clips[0].sps, { x, y, w: 640, h: 480 }));
  assert.deepStrictEqual([s.width, s.height], [640, 480], cam);
  const out = mux([crop(parse(read(inputs[0])), cam)]);
  assert.strictEqual(out.info.width, 640);
  const spsInStream = out.blobParts.filter((p) => p.length > 4 && (p[0] & 31) === 7);
  assert(spsInStream.every((p) => parseSPS(p).width === 640), 'in-stream SPS cropped');
}
const camTrim = mux(trim([crop(parse(read(inputs[0])), 'front')], 10, 20));
assert.strictEqual(camTrim.info.width, 640, 'trim keeps crop');
assert.strictEqual(mux([parse(read(inputs[0]))], { anonymous: true }).info.startUs, null);
console.log('OK crop');
```

Also assert the default path is untouched: `convert(read(inputs[0]))` samples equal the pre-change ones (already covered by the existing "packed == unpacked" check).

- [ ] **Step 2: Run, expect failure**

Run: `node test.js "D:/Claude/Daschcam Beelden/"*.h264`
Expected: FAIL, `cropSPS is not a function`.

- [ ] **Step 3: Implement**

Add a `pos` getter to `bitReader`. `cropSPS`: read the SPS like `parseSPS` up to `frame_cropping_flag`, recording bit positions; write a new bit string = bits before the flag + `1` + `ue(left) ue(right) ue(top) ue(bottom)` + all bits after the old crop fields (VUI etc., including the original rbsp trailing bits); re-add emulation prevention (insert `03` after `00 00` when next byte ≤ 3). Crop units: `left = x/2`, `right = (codedW - x - w)/2`, `top = y/2`, `bottom = (codedH - y - h)/2`, where codedW/H = mbW·16 / mbH·16. `mux` takes the dimensions from `parseSPS(sps)` as today, so 640×480 flows into `avc1`/`tkhd`.

- [ ] **Step 4: Run, expect pass**

Run: `node test.js "D:/Claude/Daschcam Beelden/"*.h264`
Expected: all existing OK lines plus `OK crop`, exit 0.

- [ ] **Step 5: Check players honour the crop**

Write the cropped front clip to the scratchpad and open it in Chrome (browser pane), plus ask the user to open it in VLC, Windows Media Player, and (on their devices) Firefox/Safari. If Chrome, Firefox, Safari or VLC shows the full grid: stop and drop the Lossless Camera option (spec rule). If only Windows Media Player does: note it for the README.

- [ ] **Step 6: Commit**

```bash
git add converter.js test.js
git commit -m "Add lossless single-camera crop and anonymous MP4 dates"
```

### Task 2: Layout and mask helpers in encoder.js

**Files:**
- Create: `encoder.js` (UMD like `converter.js`: `module.exports` in Node, `root.LeapEncoder` in the browser)
- Test: `test.js`

**Interfaces:**
- Produces: `OVERLAYS = { speed: {cam:'front', x, y, w, h}, date: {cam:'rear', …}, vin: {cam:'right', …} }` in source-frame pixels.
- Produces: `layout(cams: string[]) -> { width, height, tiles: [{ cam, sx, sy, dx, dy }] }` per the Global Constraints table; `cams` in any order, output order always front, rear, left, right; for 3 cameras the tiles keep their grid spot.
- Produces: `masks(lay, hide: {speed, date, vin}) -> [{x, y, w, h}]` in output pixels, only for overlays whose camera is in `lay.tiles`.
- Produces: `outputs(opts: {cams, separate}) -> [{ cams: string[], suffix: string }]` — one entry (suffix `''`) normally, one per camera with suffix `' front'` etc. when `separate`.

- [ ] **Step 1: Measure the overlay rectangles**

Load a converted clip at 1280×960 in the browser pane (scratchpad page, `video.currentTime` at a few moments incl. a high speed and a long date), zoom on each overlay, and record full-resolution boxes with 6 px margin. Starting guesses: speed x 35–160 y 25–70; date x 1020–1270 y 30–65; VIN x 965–1270 y 895–930. Make sure the speed box fits "120km/h".

- [ ] **Step 2: Write the failing tests**

```js
const E = require('./encoder.js');
assert.deepStrictEqual([E.layout(['front']).width, E.layout(['front']).height], [640, 480]);
assert.deepStrictEqual(E.layout(['left', 'front']).tiles.map((t) => [t.cam, t.dx, t.dy]), [['front', 0, 0], ['left', 640, 0]]);
const three = E.layout(['front', 'rear', 'right']);
assert.deepStrictEqual([three.width, three.height], [1280, 960]);
assert.deepStrictEqual(three.tiles.find((t) => t.cam === 'right').dx, 640);
assert.strictEqual(E.masks(E.layout(['front', 'rear', 'left']), { vin: true }).length, 0, 'no VIN box without right camera');
assert.strictEqual(E.masks(E.layout(['rear']), { speed: true }).length, 0, 'no speed box without front camera');
const v = E.masks(E.layout(['right']), { vin: true })[0];
assert(v.x + v.w <= 640 && v.y + v.h <= 480 && v.x >= 0, 'VIN box moved into the single-camera frame');
assert.deepStrictEqual(E.outputs({ cams: ['front', 'rear'], separate: true }).map((o) => o.suffix), [' front', ' rear']);
console.log('OK layout');
```

- [ ] **Step 3: Run, expect failure** — `node test.js …` → `Cannot find module './encoder.js'`.
- [ ] **Step 4: Implement the three helpers and `OVERLAYS`** in `encoder.js`.
- [ ] **Step 5: Run, expect pass** — `OK layout`.
- [ ] **Step 6: Commit** — `git add encoder.js test.js; git commit -m "Add camera layout and overlay mask helpers"`

### Task 3: WebCodecs encode pipeline

**Files:**
- Modify: `encoder.js`
- Test: `test.js` (timing helper only), manual browser check

**Interfaces:**
- Consumes: `parse`, `mux(clips, {anonymous})` from Task 1; `layout`, `masks`, `outputs` from Task 2.
- Produces: `supported() -> Promise<boolean>` — `'VideoEncoder' in self` and `VideoEncoder.isConfigSupported` true for the 1280×960 config.
- Produces: `encode(clips, opts: {cams, separate, hide: {speed, date, vin}}, onProgress: (fraction) => void, signal: AbortSignal) -> Promise<[{ blobParts, info, suffix }]>`. `clips` are unpacked parsed clips (Uint8Array NALs), possibly already trimmed. Rejects with `DOMException('…', 'AbortError')` on abort, after closing decoder and encoders.
- Produces (pure, tested): `retime(encodedClip, srcTs: (number|null)[]) -> clip` — sets `aus[i].ts = srcTs[i]`; throws if frame counts differ.

- [ ] **Step 1: Failing test for `retime`**: a parsed clip with its `ts` set to null and retimed with the original list gets the same `mux` duration as the original; `retime` with all-null `srcTs` gives `info.exactTiming === false` (25 fps fallback, Review Focus 1); mismatched lengths throw.
- [ ] **Step 2: Run, expect failure.**
- [ ] **Step 3: Implement `retime`, run, expect pass.**
- [ ] **Step 4: Implement `supported` and `encode`**

Decoder: `codec` = `'avc1.' + hex(sps[1..3])`, no `description` (Annex-B input). Feed each AU as an `EncodedVideoChunk` (`type` key/delta from `au.key`, `timestamp` = frame index, data = NALs joined with `00 00 00 01`). One decode pass feeds one encoder per entry of `outputs(opts)`; for each decoded frame and each output, draw the tiles from the frame onto that output's `OffscreenCanvas` (black background), fill `masks(...)` black, `new VideoFrame(canvas, {timestamp})`, `encode(frame, { keyFrame: i % 25 === 0 })`, close frames. Encoder config: `{ codec, width, height, bitrate, framerate: 25, avc: { format: 'annexb' } }`; codec: first of `avc1.640028`, `avc1.4d0028`, `avc1.42e028` that `isConfigSupported` accepts. Bitrate: `sourceBytes * 8 / durationSec / (1280*960) * width * height`. Backpressure: await the `dequeue` event while `decodeQueueSize` or any `encodeQueueSize` > 8. After `flush()`, per output: concat chunk bytes → `parse` → `retime(clip, sourceTs)` → `mux([clip], { anonymous: opts.hide.date })`. `onProgress(decodedFrames / totalFrames)`.

- [ ] **Step 5: Manual check in the browser pane** with a scratch page (localhost) on one sample clip: 4 cameras + all hides, 1 camera, separate files. Each output plays, has the right size, black boxes cover the overlays, duration equals the source within 0.1 s.
- [ ] **Step 6: Commit** — `git commit -m "Add WebCodecs re-encode pipeline"`

### Task 4: Mode bar and options in the page

**Files:**
- Modify: `index.html` (mode bar markup and styling under the header, `<script src="encoder.js">` before `app.js`), `app.js` (settings, `build`, buttons, preview overlay, names)

**Interfaces:**
- Consumes: `LeapDashcam.crop`, `LeapDashcam.mux(clips, {anonymous})`, `LeapEncoder.supported/encode/layout/masks/outputs/OVERLAYS`.
- Produces (internal to `app.js`): `opts` object persisted in localStorage key `'edit'`: `{ mode: 'lossless'|'edit', cam: 'all'|'front'|'rear'|'left'|'right', cams: string[], separate: boolean, hide: {speed, date, vin} }`; defaults lossless / all / all four / false / all false.
- Produces: `build(files, range: {from, to} | null, onProgress, signal) -> Promise<[{ blob, suffix }]>` used by Download, Save as, Download all, Save all, Download/Save trimmed and Preview (Preview takes the first result in Lossless; in Edit it plays the lossless grid instead, see below).

- [ ] **Step 1: Markup**: a bar above the drop zone with a two-option segmented switch (Lossless / Edit, radio inputs), then the Lossless panel (Camera select + the single-camera note from Global Constraints, shown when not "All four") or the Edit panel (four camera checkboxes, "Save each camera as a separate file", Hide: Speed / Date and time / VIN). Edit radio disabled with "Your browser can't re-encode video. Use Chrome, Edge or Safari." when `supported()` is false. At least one camera must stay checked (unchecking the last is refused).
- [ ] **Step 2: `build`**: Lossless → `readClips` as today when cam = all (fast path unchanged); otherwise parse without packing, `crop` each clip, file NALs sliced as today but SPS NALs kept as the cropped bytes. Apply `LeapDashcam.trim` when `range`. Edit → parse unpacked, trim, `LeapEncoder.encode`. Runs Edit jobs through one shared promise chain (one encode at a time).
- [ ] **Step 3: Buttons**: `withBusy` shows `Preparing…`, or in Edit `Cancel 42%` (clicking it aborts the job's `AbortController`). Download fires one download per result with the 500 ms gap. Save as… with more than one result uses `showDirectoryPicker` + `freeName`. Save all / Download all loop over results too.
- [ ] **Step 4: Names**: `clipName`/`tripName`/trim names take the suffix; in Edit with Hide date use `video N` / `trip N` (+ `_trim`).
- [ ] **Step 5: Preview in Edit**: play the lossless 4-camera video and overlay absolutely positioned black boxes (percent of the video box) for unchecked cameras and hidden overlays, recomputed on option change. Trim in Edit re-encodes only the range.
- [ ] **Step 6: Run `node test.js …`** — all OK lines still pass.
- [ ] **Step 7: Commit** — `git commit -m "Add Lossless/Edit switch with camera and hide options"`

### Task 5: Docs and full manual check

**Files:**
- Modify: `README.md`

- [ ] **Step 1: README**: Features row for cameras/hiding; new section "Lossless and Edit" (switch, options, layouts, speed of Edit, the single-camera note, Hide date also clears file dates and names); Buttons table notes Cancel and multi-file saves; browser table gets an "Edit" column (✅ Chrome/Edge/Safari desktop and iOS, Firefox desktop ✅, Android Chrome ✅, Firefox Android —); scope "lossless" claims to Lossless mode; Development table lists `encoder.js`; player-crop finding from Task 1.
- [ ] **Step 2: Manual check in the browser pane** with all 6 sample files: Lossless all four (same as before), Lossless each camera, Edit: 1/2/3/4 cameras, separate files, each hide, Hide date names, a trip, trim in both modes, Download all + Save all (4 files per clip), cancel mid-encode then a new save (Review Focus 3, 4), theme light/dark, phone width.
- [ ] **Step 3: Run `node test.js "D:/Claude/Daschcam Beelden/"*.h264`** — exit 0.
- [ ] **Step 4: Commit** — `git commit -m "Document camera selection and hiding"`; then ask the user before merging `cameras` into `main` and pushing.
