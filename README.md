# Leapmotor Dashcam Converter

Convert the raw `.h264` dashcam recordings from a Leapmotor (tested with the **B05**) into normal `.mp4` files that play in any video player, phone or editor.

**👉 Use it online: https://creativesz.github.io/leapmotor-dashcam-converter/**

- No installation, no command line, no Python, no ffmpeg — just a web page.
- Your videos **never leave your computer**: everything runs locally in your browser.
- **Lossless and fast**: the video is not re-encoded, only repackaged (about a second per file).
- **Correct speed**: uses the timestamp the car stores in every frame, so a 3-minute clip is exactly 3 minutes (no fast-forward effect, no guessing at 25 fps).
- The MP4 keeps the recording date and time.

## How to use

1. Plug the car's USB stick into your computer.
2. Open the page above (Chrome, Edge, Firefox or Safari).
3. Drag the `.h264` files onto the page, or click to choose them.
4. All files are converted and checked first. Then click **Download all**, or download files one by one. Each `.mp4` keeps the original name.

Offline? Download this repository (green **Code** button → **Download ZIP**), unzip it and double-click `index.html`.

## About the files

The car writes files like `2026-12-03_141516Z+0100_0172.h264`: start time, timezone, and the number of keyframes (one per second-ish). Each file is a raw H.264 stream of about 3 minutes, 1280×960, showing all four cameras in one image at roughly 24–25 fps. Every frame carries an SEI message with a nanosecond wall-clock timestamp, which this tool uses for timing.

---

## Nederlands

Zet de `.h264`-dashcambestanden van je Leapmotor (getest met de **B05**) om naar gewone `.mp4`-bestanden.

1. Steek de USB-stick van de auto in je computer.
2. Open de pagina hierboven.
3. Sleep de `.h264`-bestanden op de pagina (of klik om te kiezen).
4. Klik op **Download all**, of download de bestanden los.

Alles gebeurt in je eigen browser, er wordt niets geüpload. Geen kwaliteitsverlies en de juiste afspeelsnelheid.

## Development

`converter.js` holds all the logic (Annex-B parsing, SPS parsing, MP4 muxing) with no dependencies. `index.html` is the UI. Self-check against a real recording:

```
node test.js path/to/recording.h264 out.mp4
```

Inspired by [Benny93/leapmotor-dashcam-converter](https://github.com/Benny93/leapmotor-dashcam-converter) for the C10.

## License

MIT
