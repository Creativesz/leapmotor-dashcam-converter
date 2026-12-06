# Contributing

Thanks for helping! The most useful thing you can do is **test the tool with your own car and tell us how it went**. Only the Leapmotor B05 has been tested so far.

## Report your car model

Open a [model report](https://github.com/Creativesz/leapmotor-dashcam-converter/issues/new?template=model_report.yml) and say which model you have, whether it worked, and what the files look like. This helps every owner of that model.

## Other ways to help

- **Found a bug?** Open a [bug report](https://github.com/Creativesz/leapmotor-dashcam-converter/issues/new?template=bug_report.yml). Please include your browser and device.
- **Have an idea?** Open a [feature request](https://github.com/Creativesz/leapmotor-dashcam-converter/issues/new?template=feature_request.yml), or start a conversation in [Discussions](https://github.com/Creativesz/leapmotor-dashcam-converter/discussions).
- **Translations, wording, docs:** pull requests are welcome.

> [!IMPORTANT]
> Please don't attach dashcam videos or screenshots that show other people, license plates or your home. If a file doesn't convert, tell us its size and the first lines of the file name instead.

## Working on the code

There is no build step and there are no dependencies, and that is on purpose: what's in the repository is exactly what runs. Please keep it that way (no frameworks, no bundlers, no external scripts or fonts), and keep the Content-Security-Policy as strict as it is.

| File | Purpose |
|---|---|
| `converter.js` | H.264 parsing and MP4 writing, no browser needed |
| `app.js` | User interface |
| `index.html` | Layout, styling and the Content-Security-Policy |
| `test.js` | Self-check against real recordings |

1. Fork the repository and make your change.
2. Open `index.html` in your browser to try it. No server is needed.
3. Run the self-check with a few real `.h264` files (Node.js 18 or newer):

   ```bash
   node test.js path/to/*.h264
   ```

4. Open a pull request and describe what changed and how you tested it. Check light and dark mode, and a phone-sized window, if you changed the interface.

Be kind: see the [Code of Conduct](CODE_OF_CONDUCT.md).
