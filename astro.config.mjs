import { defineConfig } from "astro/config";
import { notesLocal } from "./scripts/notes-local.mjs";

// Fully static output — the build in dist/ can be hosted anywhere (GitHub Pages).
// NOTES_DIR (set by `npm run notes:local`) turns on local mode for the notes page in `astro dev` only.
export default defineConfig({
  site: "https://ricardoheinzmann.com",
  vite: { plugins: process.env.NOTES_DIR ? [notesLocal(process.env.NOTES_DIR)] : [] },
});
