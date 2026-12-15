# Translation Workbench

A desktop app for translating game text: mods for Total War and, later, other games.
You see the original text, reference translations and your own translation side by side.
The app reuses what is already translated, can ask DeepL for drafts within a budget you set,
checks your work for mistakes, and writes game files that are ready to use.

The interface is in English and Ukrainian (**Settings** → **Interface language**).
Hover over any button to see what it does. The **Help** button opens a short guide.

---

## Install (no command line)

1. Open the [Releases page](https://github.com/mshdevtech/translation-workbench/releases) and download
   **Translation Workbench_…_x64-setup.exe** from the newest release.
2. Double-click it and follow the setup. The app runs in its own window (no browser), from the Start menu.
3. Windows may say "Windows protected your PC", because the installer is not signed yet:
   click **More info**, then **Run anyway**.

## Start the app from the source code (for developers)

You need [Node.js](https://nodejs.org) 24 or newer, and [Rust](https://rustup.rs) for the desktop window.
Open a terminal in this folder and run:

```bash
npx -y pnpm@12.16.1 install
cd apps/desktop
npx -y pnpm@12.16.1 tauri dev
```

The first start takes a minute or two; later starts are quick.
To build an installer instead, run `npx -y pnpm@12.16.1 tauri build` in `apps/desktop`;
the installer appears in `apps/desktop/src-tauri/target/release/bundle/`.

**To publish a release:** set the new `version` in `apps/desktop/src-tauri/tauri.conf.json`, commit it, then push a
tag with that version (`git tag v0.1.0`, `git push origin v0.1.0`). GitHub builds the installers and makes a
draft release with them; check it on the Releases page and press **Publish**.

## Create a new project

Click **New project…** on the start screen and fill in:

1. **Project folder:** a new or empty folder. The app creates it.
2. **Original language** (such as `en`) and the **original game text folder**, for example a mod extracted with RPFM.
3. **Translation language** (such as `uk`).
4. Optionally: other translations to look at (such as the Russian one), an existing translation to start from,
   and the older original it was made from.

Press **Create project**. The app copies in only the files it can translate (`.loc` tables and Lua scripts),
writes `project.yaml`, `.gitignore` and an empty glossary, and opens the project.
If you gave an existing translation, press **First import…** to bring it in.

## Open your project

Click **Open project folder…** and choose the folder that contains `project.yaml`.
Next time, **Reopen** brings you straight back.

A project folder looks like this (see `examples/mk1212/project.yaml`):

| Folder or file | What it holds |
| --- | --- |
| `project.yaml` | The game, the languages, the folders and your settings |
| `sources/<lang>/` | The original game text. Never edited by the app |
| `refs/<id>/` | Other translations to look at, for example Russian |
| `bases/<name>/` | An existing translation to start from |
| `work/<lang>/` | **Your translation.** Small text files, saved automatically |
| `glossary.tsv` | Your terms: `source`, `target`, `note` (optional) |
| `style.yaml` | Your style rules: quotes, dash, forbidden words (optional) |
| `export/` | The finished game files, made by **Export** |

Keep the project folder in Git if you work with others: the work files are made for it.

## Translate, step by step

1. **Pick a file** on the left. The table shows the original and your translation.
   Grey text in the translation column means "not translated yet"; the game shows the original there.
2. **Edit:** double-click a translation, type, press **Enter**. Everything saves by itself.
3. **Reuse for free:** **Autoprepare…** fills what it can from earlier translations and the translation memory.
4. **Machine drafts (optional, costs DeepL characters):** **DeepL…** first shows what a run would cost.
   Drafts appear in their own column; take one with **Ctrl+Enter**, or tick rows and press **Accept drafts**.
5. **Check:** the **QA** button in the header counts problems in the whole project.
   Red errors (for example broken `[[...]]` markup) block export; amber warnings are advice.
6. **Review:** after the game updates, changed lines go to the **Review queue** (the **Show** filter).
7. **Export:** writes the game files into `export/`, ready for RPFM.

Useful helpers: **Global queue** (lines from all files at once, with search),
**Find and replace…** (change a word everywhere, with preview and undo), and the glossary.

## DeepL key

DeepL is optional. To use it, open **Settings**, paste your DeepL API key into **DeepL key** and press **Save key**.
The app checks the key with DeepL right away (free) and shows how many characters are left this month.
The key is kept in the computer's password store (Windows Credential Manager), not in the project, so it cannot end up in Git.

A `DEEPL_API_KEY` environment variable, or `DEEPL_API_KEY=...` in a `.env` file in the project folder, also works.
Spending limits per run, per day and per project are in `project.yaml` under `deepl:`.

## For developers

- `SPEC.md`: what is built, and the milestones; `DECISIONS.md`: every decision, newest first.
- `packages/core`: all rules, plain TypeScript with tests. `apps/desktop`: the app (React and Tauri).
  `packages/cli`: the `tw` command line (`node packages/cli/src/main.ts`).
- Checks: `npx -y pnpm@12.16.1 typecheck` and `npx -y pnpm@12.16.1 test`.
- Browser preview for development: `npx -y pnpm@12.16.1 dev:web` in `apps/desktop`, then
  http://localhost:1420. It serves the folder named by `TW_DEV_PROJECT` in `apps/desktop/.env.web.local`
  (default `data/`).
