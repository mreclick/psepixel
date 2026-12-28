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
- **Presets** — interface follows the layout and dark skin of the Aseprite pixel-art editor (menus, timeline, dialogs, keyboard shortcuts), with a pixel UI font.
- **Tabs & autosave** — open sprites in multiple tabs (Home tab + sprite tabs). Tabs and sprites are autosaved in `localStorage` and restored after a page reload.
- **Works offline** — the whole app is static HTML/CSS/JS, so it also works when opened directly via `file://`.

### Guest mode and saving

In guest mode tabs and sprites are autosaved **in this browser only** (they survive reloads, but are not synced anywhere).
Use **File → Download .aseprite** (Ctrl+S) to keep a real file. Signing in with GitHub enables **File → Save to Account**
(sprites are stored in a private GitHub Gist) and the **Saved sprites** list on the Home tab.

## GitHub sign-in

GitHub OAuth needs a client secret, which cannot be shipped in a static GitHub Pages site, so sign-in uses a tiny OAuth proxy:

1. **Create an OAuth App**: https://github.com/settings/developers → *New OAuth App*
   - Homepage URL: `https://<user>.github.io/pseprite/`
   - Authorization callback URL: `https://<user>.github.io/pseprite/`
2. **Deploy a proxy** (Cloudflare Worker, Vercel Function, etc.) that exchanges the code for a token:

   ```js
   export default {
     async fetch(request) {
       const cors = {
         'Access-Control-Allow-Origin': 'https://<user>.github.io',
         'Access-Control-Allow-Headers': 'Content-Type',
         'Access-Control-Allow-Methods': 'POST, OPTIONS'
       };
       if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
       const { code, redirect_uri } = await request.json();
       const res = await fetch('https://github.com/login/oauth/access_token', {
         method: 'POST',
         headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' },
         body: JSON.stringify({
           client_id: env.GITHUB_CLIENT_ID,
           client_secret: env.GITHUB_CLIENT_SECRET,
           code, redirect_uri
         })
       });
       return new Response(await res.text(), {
         headers: { ...cors, 'Content-Type': 'application/json' }
       });
     }
   };
   ```

   Store `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` as Worker secrets — never in this repository.
3. **Fill in `js/config.js`**:

   ```js
   window.PSEPRITE_CONFIG = {
     githubClientId: "Ov23li...",
     oauthProxyUrl: "https://your-worker.example.workers.dev/"
   };
   ```

4. Commit and push. The **Sign in with GitHub** button then redirects to GitHub; after the callback the app calls
   `GET /user` and enables **Save to Account** (private Gist `Pseprite sprites` → `pseprite-sprites.json`) and the
   **Saved sprites** list on the Home tab.

Until configured, the button shows setup instructions and the app works in guest mode with local autosave.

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
js/config.js        GitHub OAuth client ID + OAuth proxy URL (empty = disabled)
js/app.js           UI controller, canvas rendering, tools, timeline, tabs, dialogs
assets/theme/       Aseprite Default Theme skin (CC BY 4.0)
assets/fonts/       Silkscreen pixel font (OFL 1.1)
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
- **UI pixel font** — [Silkscreen](https://fonts.google.com/specimen/Silkscreen) by Jason Kottke, licensed under the **SIL Open Font License 1.1** (`assets/fonts/OFL.txt`).
- **`.aseprite` file format** — the reader/writer in `js/ase.js` is an independent implementation of the publicly documented Aseprite file format specification ("ase-file-specs").

No Aseprite source code (C++) is included in this repository. Aseprite itself is a separate product by its authors: https://www.aseprite.org/

## License

Original Pseprite code is provided as-is for learning and personal use.
Bundled third-party assets remain under their own licenses listed above (the theme is CC BY 4.0).
