# Pseprite

**Pseprite** is a pixel-art editor that runs entirely in your browser — no installation, no build step, no external libraries and no network requests.

> **Pseprite is NOT Aseprite.** It is an independent, original project written from scratch in JavaScript.
> It is not a fork, a port or an official build of Aseprite, and it is not affiliated with, sponsored or endorsed by
> the Aseprite authors or Igara Studio. The name "Aseprite" is used only to credit third-party assets and to describe
> file-format compatibility.

**Live demo:** https://mreclick.github.io/pseprite/

## Features

- **Real `.aseprite` / `.ase` files** — opens and saves the native Aseprite format (RGBA, Grayscale and Indexed cels; raw, linked and zlib-compressed cels; layers, frames, tags, palettes and blend modes).
- **Exports** — PNG (current frame), sprite sheet (PNG + JSON), animated GIF (GIF89a encoder included).
- **Painting tools** — pencil, eraser, eye dropper, paint bucket, gradient, line, rectangle, ellipse, lasso, magic wand, rectangular/elliptical selection, move, hand, zoom, spray, blur, jumble, text.
- **Timeline** — layers and frames, onion skin, playback, per-frame durations.
- **Palettes** — built-in collection of classic hardware and community palettes, palette import, palette from sprite.
- **Undo / redo** with full history.
- **Presets** — interface follows the layout and dark skin of the Aseprite pixel-art editor (menus, timeline, dialogs, keyboard shortcuts).
- **Works offline** — the whole app is static HTML/CSS/JS, so it also works when opened directly via `file://`.

### Guest mode

Nothing is stored between page reloads. Use **File → Download .aseprite** (Ctrl+S) to keep a copy.
GitHub sign-in / cloud saving is a placeholder in this build.

## Run locally

No dependencies, no build:

- open `index.html` in any modern browser, or
- serve the folder: `python -m http.server 8000` and open http://localhost:8000

## Tests

```sh
node tests/ase.test.js
```

The Node test-suite covers the drawing engine, `.ase` parser/writer and the GIF encoder (13 tests).

## Project structure

```
index.html          UI markup (menus, panels, timeline, dialogs)
css/style.css       skin, based on the Aseprite Default Theme (see credits)
js/engine.js        document model, blending, painting tools, history
js/ase.js           .ase / .aseprite reader & writer
js/gif.js           animated GIF encoder
js/palettes.js      built-in palette collection
js/app.js           UI controller, canvas rendering, tools, timeline, dialogs
assets/theme/       Aseprite Default Theme skin (CC BY 4.0)
assets/ase*.png     application icon
tests/              Node test-suite and .ase fixtures
```

## Third-party assets and credits

Pseprite's code is original, but a few visual assets come from the Aseprite project and keep their original licenses:

- **Aseprite Default Theme** (`assets/theme/`) — Copyright © 2009–2017 David Capello and Ilija Melentijevic, http://www.aseprite.org/
  Licensed under **Creative Commons Attribution 4.0 International (CC BY 4.0)** — https://creativecommons.org/licenses/by/4.0/
  The full license text is kept in `assets/theme/LICENSE.txt`.
- **Aseprite icon** (`assets/ase16.png`, `assets/ase32.png`, `assets/ase64.png`) — the Aseprite application icon; all rights and trademarks belong to the Aseprite authors. Used here only to identify the project and its visual origin.
- **Palettes** (`js/palettes.js`) — taken from the palette collection bundled with Aseprite; each palette keeps its original name and author credits (DawnBringer, Arne, Endesga, Adigun Polack, PineTreePizza and others).
- **`.aseprite` file format** — the reader/writer in `js/ase.js` is an independent implementation of the publicly documented Aseprite file format specification ("ase-file-specs").

No Aseprite source code (C++) is included in this repository. Aseprite itself is a separate product by its authors: https://www.aseprite.org/

## License

Original Pseprite code is provided as-is for learning and personal use.
Bundled third-party assets remain under their own licenses listed above (the theme is CC BY 4.0).
