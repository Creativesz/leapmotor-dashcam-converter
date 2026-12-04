# Camera selection and hiding on-screen info: design

## Intent

The converter is public and used for many purposes: sharing on social media or forums, sending to an insurer or the police, keeping footage. Users want to:

- save only one camera (for example only the front camera),
- leave one camera out and keep the other three,
- save all four cameras as separate videos,
- hide the speed, the date/time and the VIN that the car burns into the image.

Today the tool only repackages the video (lossless, a fraction of a second per clip). Most of the new options need the video to be re-encoded, which is slower and slightly lossy. Users must always be able to keep the fast lossless path.

## What the recordings look like

Each `.h264` frame is 1280×960, a 2×2 grid of 640×480 cameras:

| | left column (x 0–639) | right column (x 640–1279) |
|---|---|---|
| **top row** (y 0–479) | Front, with the speed overlay at its top left | Rear, with the date/time overlay at its top right |
| **bottom row** (y 480–959) | Left | Right, with the VIN overlay at its bottom right |

The overlay rectangles must be measured from real frames (at full resolution) with a few pixels of margin. Rough positions from a scaled screenshot: speed around x 35–160, y 25–70; date around x 1020–1270, y 30–65; VIN around x 965–1270, y 895–930. Recordings for measuring: `D:\Claude\Daschcam Beelden` on the laptop (not in the repo).

## Goals

1. One page with a mode switch: **Lossless** (default, today's behaviour) and **Edit** (re-encode).
2. Lossless mode gains one option: **Camera**: All four (default) / Front / Rear / Left / Right.
3. Edit mode options:
   - **Cameras**: a checkbox per camera (all on by default). Plus an option **Save each camera as a separate file**.
   - **Hide**: checkboxes Speed, Date and time, VIN (all off by default). A hidden item becomes a solid black rectangle.
4. Everything that works today keeps working in both modes: trips, preview, trim, Download, Save as, Download all, Save all to folder, file name settings.
5. Nothing is uploaded; no installation. The page keeps working offline.

## Non-goals

- Blurring licence plates or faces, adding text or logos, rescaling.
- A choice of quality or file size (see Quality below).
- Audio (the recordings have none).
- Re-encoding in browsers without WebCodecs (no ffmpeg.wasm fallback for now).

## Anti-goals (a failure even if it works)

- Lossless mode becomes slower or loses quality.
- A "hidden" VIN, date or speed can still be recovered from the saved file. In Edit mode the pixels must be replaced before encoding.
- In Lossless mode the user believes cameras are removed from the file when they are only hidden from view (see below).
- The page starts making network requests.

## Approaches considered

| Approach | Trade-off | Chosen? |
|---|---|---|
| Two separate pages with their own UI code | Pages can't break each other, but the ~500-line UI is duplicated and drifts apart | No |
| Two pages sharing `app.js` (`/edit/` subfolder) | No duplication; two URLs | No: user prefers one page |
| **One page with a Lossless / Edit switch** | One URL, one UI; the switch decides how every save is made | **Yes (user's choice)** |

Re-encoding engine:

| Engine | Trade-off | Chosen? |
|---|---|---|
| **WebCodecs** (built into the browser) | Hardware-accelerated, about real-time or faster, no download. Recent Chrome, Edge, Safari, desktop Firefox; not Firefox on Android | **Yes (builder's call, user agreed libraries are allowed but not required)** |
| ffmpeg.wasm | Works in more browsers, but ~30 MB download, and without multi-threading (which GitHub Pages can't enable) several times slower than real-time | No, possible later fallback |

## How it works

### Lossless mode: one camera without re-encoding

H.264 allows cropping in the stream header (SPS `frame_cropping`). Rewrite the SPS so the decoder shows only one 640×480 quadrant, and write 640×480 into the MP4 (`avc1`, `tkhd`). The frame data is untouched, so it stays lossless and instant.

The file stays the same size and **still contains all four cameras**: a different player or tool could show them. The UI must say this next to the option (for example: "Only changes what is shown. The file still contains all cameras. To really remove them, use Edit.").

The SPS rewrite lives in `converter.js` (bit writer + re-emit SPS with new crop values; emulation-prevention bytes added again). `mux` takes an optional crop. Verify that Chrome, Firefox, Safari, VLC and Windows Media Player honour the crop.

### Edit mode: re-encode

New file `encoder.js` (works in the browser; the Node test can't run WebCodecs, so its pure parts are tested separately):

1. Decode the clips' frames with `VideoDecoder` (the existing parser gives the frames and SPS/PPS).
2. For each output video, draw the frame to an `OffscreenCanvas`: the chosen cameras, then black rectangles over hidden items.
3. Encode with `VideoEncoder` (H.264, `avc: { format: 'annexb' }`), then reuse `parse` + `mux` to write the MP4, with the original timestamps (so the speed stays correct and trips/trim behave the same).

Output layout by number of cameras kept:

| Kept | Output size | Layout |
|---|---|---|
| 1 | 640×480 | that camera |
| 2 | 1280×480 | side by side, in the order Front, Rear, Left, Right |
| 3 | 1280×960 | the 2×2 grid with the left-out camera black |
| 4 | 1280×960 | as recorded |

"Save each camera as a separate file" makes one 640×480 video per checked camera. Names get a suffix: `… front.mp4`, `… rear.mp4`, `… left.mp4`, `… right.mp4`. Download all / Save all to folder then save 4 files per clip.

A black rectangle is only drawn if its camera is in the output.

**Quality:** bitrate chosen so the result looks like the original (match the source bitrate per pixel of output). One fixed setting, no user choice.

**Trim in Edit mode:** cut first with the existing `trim`, then re-encode only that part.

**Progress:** re-encoding takes about as long as the video (often less). The busy button shows a percentage, and the job can be cancelled. Only one encode runs at a time; others wait in the queue.

**Preview in Edit mode:** plays the lossless 4-camera video with black boxes drawn over it in the page for unchecked cameras and hidden items (the layout is not rearranged), so it starts instantly. Only saving re-encodes.

**Unsupported browser:** if `VideoEncoder` is missing or rejects the H.264 config, the Edit switch is disabled with a short explanation; Lossless still works.

### Settings and UI

- The mode and options sit in a bar above the clip list, visible at all times, and are remembered like the existing settings (localStorage).
- Changing an option applies to the next click; no reprocessing of the list.
- Content-Security-Policy stays as strict as possible. WebCodecs and OffscreenCanvas need no network; if a worker is used, add `worker-src 'self'` only.

### Docs

README: new section for the switch and options, the browser table gets an Edit column, the "lossless" claims are scoped to Lossless mode, and the privacy point about hidden cameras in Lossless mode.

## Tests

- `test.js`: SPS rewrite round-trips (parse the rewritten SPS, get 640×480 and the right crop), cropped mux for each quadrant, existing checks unchanged.
- Pure helpers in `encoder.js` (layout and rectangle maths, file name suffixes) get assert checks.
- Re-encoding itself is checked by hand in the browser with the sample recordings: each camera combination, each hidden item, a trip, trim, cancel.

## Decided after review (builder's calls unless marked)

- **Source data in Edit output:** the re-encoded stream is made by the encoder from decoded pixels, so none of the car's SEI blocks are copied. (Each frame's SEI holds the timestamp plus ~20 bytes of unknown data; they stay in Lossless output, as today.) `mux` therefore needs the frame times passed in directly instead of reading them from SEI.
- **Hide date and time removes the date everywhere (user's decision):** besides the black rectangle, the MP4 creation/modification times are written as 0, and file names ignore the File names setting and become neutral: `video 1.mp4` for a clip, `trip 1.mp4` for a trip (number = position in the list), plus the camera suffix and `_trim` where they apply. Save all never overwrites, as today.
- **Separate files with single-file buttons:** Download fires one download per camera. Save as… asks for a folder (as Save all to folder does) instead of a file name. Download trimmed / Save trimmed as… behave the same way. Preview shows the grid with only the checked cameras, so the user sees what they chose.
- **Lossless crop and repeated SPS:** the source repeats the SPS before every keyframe. A cropped save rewrites every copy, so it uses the per-NAL (unpacked) path; "All four" stays as fast as today.
- **If a common player ignores the crop:** if Chrome, Firefox, Safari or VLC shows the full grid, drop the Lossless Camera option and offer single cameras only in Edit mode. If only Windows Media Player ignores it, keep it with a note in the README.

## Left to the builder

- Exact overlay rectangles (measure from frames).
- Bitrate value, keyframe interval, encoder hardware/software preference.
- Worker vs main thread for encoding.
- Exact wording and placement of the controls, following the page's existing style.
