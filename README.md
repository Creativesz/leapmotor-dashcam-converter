# Leapmotor Dashcam Converter

Convert the raw `.h264` dashcam recordings from a Leapmotor (tested with the **B05**) into normal `.mp4` files that play in any video player, phone or editor.

**👉 Use it online: https://creativesz.github.io/leapmotor-dashcam-converter/**

- No installation, no command line, no Python, no ffmpeg — just a web page.
- Your videos **never leave your device**: everything runs locally in your browser, and the page's Content-Security-Policy makes the browser block any network request it could make.
- **Lossless and fast**: the video is not re-encoded, only repackaged (a fraction of a second per file).
- **Correct speed**: uses the timestamp the car stores in every frame, so a 3-minute clip is exactly 3 minutes (no fast-forward effect, no guessing at 25 fps).
- **Trips**: clips recorded back to back are merged into one video per trip.
- **Preview** any clip or trip right in the page, and see when each was recorded.
- **Settings**: original or date-and-time file names (yyyy-mm-dd hh-mm-ss) and 12/24-hour time.
- **Save as…** to pick a location, or **Save all to folder…** (Chrome/Edge on a computer).
- Works on computers, phones and tablets. Dates are shown in your device's own format.

## How to use

1. Plug the car's USB stick into your computer, phone or tablet (USB-C phones can read most sticks directly).
2. Open the page above.
3. Drag the `.h264` files onto the page, or click/tap to choose them.
4. All files are checked first. Then download a whole **trip**, use **Download all**, or download files one by one.

Offline? Download this repository (green **Code** button → **Download ZIP**), unzip it and double-click `index.html`.

## About the files

The car writes files like `2026-12-03_141516Z+0100_0172.h264`: start time, timezone, and the number of keyframes (one per second-ish). Each file is a raw H.264 stream of about 3 minutes, 1280×960, showing all four cameras in one image at roughly 24–25 fps. Every frame carries an SEI message with a nanosecond wall-clock timestamp, which this tool uses for timing.

---

## Development

`converter.js` holds all the logic (Annex-B parsing, SPS parsing, MP4 muxing) with no dependencies. `index.html` and `app.js` are the UI. Self-check against a real recording:

```
node test.js path/to/*.h264
```

Inspired by [Benny93/leapmotor-dashcam-converter](https://github.com/Benny93/leapmotor-dashcam-converter) for the C10.

## License

MIT
