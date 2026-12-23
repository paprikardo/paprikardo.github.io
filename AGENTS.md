# ricardoheinzmann.com: guide for agents

Static personal site built with Astro and plain CSS, hosted on GitHub Pages. **This repository is public, and
every push to `main` goes live within a few minutes.** `README.md` lists which file holds what; read it first.

## Making a change

1. Start a branch from the latest `main` (`git pull` first; the paper radar commits every Monday).
2. Edit. Content is in `src/data/`, pages in `src/pages/`, colours and fonts in `src/styles/theme.css`.
3. Run `npm ci` once, then `npm run build`. It must finish without errors. Look at the result with `npm run dev`,
   at phone width and in dark mode too.
4. Push the branch and open a pull request (`gh pr create`). **Don't push to `main` and don't merge**, unless the
   owner told you to in this task. The owner reviews and merges.

To only read the site, clone the repo; the paper picks are plain JSON in `src/data/papers/`.

## Rules

- **Commit email:** `68874508+paprikardo@users.noreply.github.com`, name `paprikardo`. Never put a personal email in a commit, file or pull request.
- **No secrets** in files, commits, logs or pull requests.
- **No Anthropic API key.** The radar runs Claude Code on the owner's subscription, through the Actions secret
  `CLAUDE_CODE_OAUTH_TOKEN`. Don't switch it to the API, and never add a `pull_request` trigger to `radar.yml`.
- **`src/data/papers/YYYY-Www.json` is written by the radar.** Don't edit it by hand unless asked.
- Keep it simple: no new frameworks, and use the theme tokens instead of fixed colours.

## The notes page (`/notes/`)

The code is here (`src/lib/notes/`), but the notes are in the private repository `paprikardo/notes`.

- **To read or add notes**, don't use this repo: run `gh repo clone paprikardo/notes` and follow its `AGENTS.md`. It has a script for that.
- **Never copy note content into this repo.** For testing, use the made-up notes: `npm run dev`, then `/notes/?demo`.
- Each device's GitHub token is in the browser's `localStorage`, so note content must never run as code.
  Never turn note text into HTML (`innerHTML`); show it as text, as the editor in `live.ts` does, and keep KaTeX's `trust` off.
- If you change the board format (`model.ts`), keep old data loading and update `notes.mjs` in the notes repo.
- **Text canvases** (`canvas.ts`, `canvasModel.ts`) are files `canvases/<name>.canvas` in the notes repo (JSON Canvas). If you change
  how they are stored, update `canvas.mjs` in the notes repo too.
- **Local mode:** `npm run notes:local` serves `/notes/?local` on top of a local clone of the notes repo (`NOTES_DIR`, default
  `../notes`) through `scripts/notes-local.mjs`. It only exists in `astro dev`; keep its localhost and header checks.

## The singing trainer (`/s/`)

Plain HTML and JavaScript in `public/s/`, copied as-is to the site (no build step). An installable app; its data is in
the browser's IndexedDB on each device.

- **Bump `VERSION` in `public/s/sw.js`** with every change, or phones keep the old version.
- **Sync** (`sync.js`) goes to the private repository `paprikardo/singing`: one JSON file per exercise and attempt, thumbnails,
  reference tracks, and compressed audio of starred ("kept") attempts. Videos never leave the device. The token is in
  `localStorage`, so everything from GitHub is validated (`clean()`) and shown escaped (`esc()`).
- Never put the owner's practice data into this repo.
