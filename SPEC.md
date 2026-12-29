# Localization Editor — Project Specification

Nov 4, 2026 · @Maksym

## 1. Goal, constraints, how to use this spec

A free desktop app that lets one translator translate game text into a new language, or adapt and edit an existing translation into a reviewed, personal-style version, and spends paid machine translation only on explicit request.

Two use cases share one pipeline. **Adapting** starts from one or more existing translations (bases), which are imported, reviewed and corrected; it is the simpler case. **Translating into a new language** has no base, so drafts come from the translation memory and, on request, from DeepL, and a human edits and reviews them. When the source changes, the app finds which rows changed and which can stay (section 10).

**Mods in, mod out (M9).** For Total War games the translator picks installed mods, not files: the original (the game or a mod, which may be several packs), any reference translations and, if there is one, the existing translation mod. The app takes the text out, and after translation builds one pack that is ready to install.

**Non-goals.** Not a general pack editor: the app reads and writes only what a translation needs, and never changes an installed mod (RPFM stays the tool for everything else). Not a one-click automatic translator: machine output is only a draft that a human reviews. No server, no accounts, no hosting in v1.

**Hard constraints**

- Free and open source (MIT) stack; no paid service is required to run it.
- Works only on text files: TSV and CSV first, then PO, Lua, Skyrim XML.
- Languages are data: one source, any number of reference languages, one target. Nothing is hard-wired to English, Russian or Ukrainian.
- Untranslated rows fall back to the source text on export, so the game stays playable with partial translation.
- Paid API (DeepL) runs only on an explicit user action, behind a budget gate.
- Loading a new version of a source must show at once what changed and what can stay untouched.
- Project files are plain text and Git-friendly.

**Primary user:** one enthusiast. Teams later, through Git.

**Rules for Claude Code**

1. Build one milestone at a time (section 11). Do not build ahead.
2. Keep `packages/core` pure TypeScript: no UI, no Tauri imports, fully unit-tested. UI and shell stay thin.
3. Write round-trip tests before any adapter code.
4. Log every decision in `DECISIONS.md`. Ask before changing sections 3 to 5.
5. Items marked unverified in section 12 are checked in M0 before relying on them.

## 2. Stack

Tauri 2 shell, React and TypeScript UI, AG Grid Community for the table, a pure-TypeScript core, and SQLite only as a rebuildable index.

| Layer | Choice | Why, and what stays swappable |
| --- | --- | --- |
| Shell | Tauri 2 (Rust, system webview) | Small install, scoped file access, HTTP from Rust avoids browser CORS. Electron is the fallback if Rust becomes a burden |
| UI | React, TypeScript, Vite, Tailwind, shadcn/ui | All free (MIT), large ecosystem |
| Grid | AG Grid Community | Virtualization and cell editing built in. TanStack Table is the swap if styling needs outgrow it |
| State | Zustand | Minimal boilerplate |
| Core | `packages/core`, pure TypeScript | Models, adapters, pipeline, TM, QA. Tested with Vitest, no UI or Tauri imports |
| Storage | Plain files are the source of truth. SQLite (FTS5) is a derived index for TM and search | Index can be deleted and rebuilt from files |
| Machine translation | Provider interface, DeepL first | Other providers optional, nothing else is required |
| Local matching | String similarity only, no ML models | Nothing to install |
| Interface language | Message catalogs, one file per language, English as default and fallback | Ukrainian is the first translation; a new language is a new catalog file, with no runtime translation service |

**Repo layout (assumption):** pnpm monorepo with `packages/core`, `apps/desktop`, `fixtures/`, `DECISIONS.md`.

## 3. Data model and languages

Every row is a Unit keyed by `key`; languages are configured per project and attach to columns by role.

**Language roles** (BCP-47 codes): `source` (exactly 1), `reference` (0 to n), `target` (1). Each reference has an id (its folder name under `refs/`) and a language, so two references may share a language, for example `ru` (the mod's Russian) and `ru_origin` (the vanilla Russian). Imported columns take a role: `source`, `reference:<id>`, `base:<name>` (an existing translation), `mt:<provider>`, `target`.

| Field | Meaning |
| --- | --- |
| `key` | Stable id from the game file |
| `file` | Origin file, used to split output back |
| `source` | Original text |
| `refs` | Map reference id to text; each id's language is declared in `project.yaml` |
| `bases` | Map name to text, from existing translations |
| `mt` | Map provider to machine draft |
| `target` | The user's translation. Empty means untranslated |
| `status` | `untranslated`, `inherited`, `mt`, `edited`, `reviewed`, `needs-review` |
| `origin` | Where target came from: `base:<name>`, `tm`, `deepl`, `manual` |
| `sourceHash` | Hash of source when target was set or inherited |
| `prevSource` | Source text before the last update changed it; empty otherwise, cleared when the row is accepted |
| `flags` | QA and pipeline flags |
| `note` | Free text |
| `extra` | Format-specific columns kept for export, such as `tooltip` |

**Rules**

- An untranslated target is stored empty. Export fills it by the project `empty_policy`: `fill-source` (default), `keep-empty`, or `fill-reference`. The policy is set per game.
- Whether a row is translated comes from `status`, never from comparing target with source, because names and terms may legitimately equal the source.
- Fallback text never enters the translation memory.
- Rows with the same normalized source form a group, used for group editing.
- An empty string in a reference or base file means no translation, not a translation.

## 4. Project layout on disk

One folder per project; sources are immutable, work files are small and diff-friendly, derived data is git-ignored.

```text
project/
  project.yaml        game adapter, languages, folders, policies, caps, credits
  sources/<lang>/     original files, replaced wholesale on update
  refs/<id>/          references, one folder per reference id (a single combined file is allowed)
  versions/<id>/sources/<lang>/   an older source version, immutable, used by the first import
  versions/<id>/refs/<ref-id>/    optional older references, for display in the diff view only
  bases/<name>/       existing translations used as a starting point
  work/<target>/      one work file per source file
  glossary.tsv        source, target, note, lang (optional: language of the term; empty is the original's)
  style.yaml          QA toggles, quote and dash style, forbidden words
  pack/               files of the translation mod that the app does not translate (fonts, images), kept as they are
  export/             game-format output, and the built mod (.pack)
  .cache/             derived index, DeepL cache, ledger (git-ignored)
```

**Work file:** `work/<target>/<path>.work.tsv`, where `<path>` is the source file's path without its extension (for example `work/uk/text/db/names.work.tsv`), so that work files are never taken for game files. TSV, UTF-8, LF, one row per key for every key of the source file, sorted by key, columns `key`, `target`, `status`, `origin`, `sourceHash`, `note`, `prevSource`, `flags`. `prevSource` holds the previous source text of a row whose source changed at the last update; it is empty otherwise and is cleared when the row is accepted. `flags` holds pipeline flags that cannot be recomputed, separated by spaces, each `name` or `name:value`; QA flags are not stored. Source text is not duplicated, which keeps Git diffs to the edited rows.

**`project.yaml` fields:** `game`, `languages` (`source`, `reference[]` as `{ id, lang }`, `target`), `folders` with an adapter per folder, `versions` (older source versions, oldest first), `bases` (each with `name`, `folder`, an optional `made_from` and an optional `tm` flag), `empty_policy`, `tm` thresholds, `deepl` caps, `credits` (authors and licences of every base).

**Older source versions:** `sources/` and `refs/` always hold the current version. An older version is declared with a free label as its id, its source folders and, optionally, its reference folders. `made_from` on a base names the version that base was translated against; when it is omitted, the base is taken to match the current version. The folder paths in `project.yaml` are free; the `versions/<id>/` layout above is the convention.

```yaml
versions:
  - id: 2025-08
    sources: { en: versions/2025-08/sources/en }
    refs: { ru: versions/2025-08/refs/ru, ru_origin: versions/2025-08/refs/ru_origin }
bases:
  - name: uk
    folder: bases/uk
    made_from: 2025-08
```

**Bases and the translation memory:** `tm: true` on a base makes its translations part of the TM, with origin `base:<name>`, while its rows keep the status `inherited`. The default is `false`.

**Mods (M9):** `packs` in `project.yaml` names the packs a project was made from. A place is `data:<game folder>/<pack>` (a game's `data` folder in Steam), `workshop:<item id>/<pack>` or `file:<path>`, so the project works on another computer. `sources/`, `refs/` and `bases/` keep the layout above and are filled from these packs.

```yaml
packs:
  source: ["workshop:1429109380/1212compbuild_v2.pack", "workshop:1934544571/1-1212scripts.pack"]
  references: { ru: ["workshop:2197042366/mk1212_russian.pack"] }
  target: "workshop:3514900256/MK1212AD_Ukrainization.pack"
```

- **Several source packs** act as in the game: a later pack replaces a file of the same path.
- **Continuing a translation** (`target` is set): every file of that pack that the app does not translate goes to `pack/` once and into every build. A translated file is always built from the current source.
- **From scratch** (no `target`): the build holds only the translated files. The translator can add fonts or images later by putting them in `pack/` under their path in the mod.
- **A file without any translated row** is left out of the build, so the game uses the original's own file.

**Combined reference file:** its keys are mapped to files through an index built from the source set. Keys missing from the source set are flagged.

## 5. Adapters and file formats

An adapter reads a file into rows plus an envelope (header and metadata lines), and writes them back so untouched files are byte-identical.

```text
Adapter { id, detect(path), read(file) -> { envelope, rows }, write(envelope, rows) -> bytes }
```

| Adapter | Milestone | Notes |
| --- | --- | --- |
| `tw-loc-tsv` | M1 | Total War loc tables, details below |
| `csv-generic` | M6 | Column mapping dialog, language suggestions from content |
| `po` | M6 | Standard GNU PO |
| `lua` | M6 | Text-like strings anywhere: table values and list items (keyed by path, such as `TABLE.key` or `LIST[3]`), and strings in code (keyed by the enclosing function and their order, such as `Check#4`). Never keys, indexes, comparisons or code names. **A project lists only the strings that reach the screen** (M9): they are followed through all scripts of the mod to the calls that show text; a string the code compares or looks up by is never listed or changed; a string that already has a translation stays listed. A comparison with text read from the screen gets the translation of that game text when the mod is built. Strings of two versions of a script are paired by the code around them, and a reference that repeats the original shows no text. Use a real Lua parser and write back by byte offsets, never regex rewrite. Keep comments and `PLACEHOLDER` values |
| `skyrim` | M6 | Via xTranslator XML first. STRINGS and ESP later |

**`tw-loc-tsv`, measured on the reference mod**

- Three columns: `key`, `text`, `tooltip`, separated by tabs. Line 1 is the header `key text tooltip`.
- Line 2 is metadata: `#Loc;1;text/db/<name>.loc` plus two empty columns. Preserve it exactly.
- UTF-8 without BOM (checked on all 188 files), no quoting. Parse in no-quote mode.
- Line endings are LF in the repository, but a checkout with `core.autocrlf=true` turns them into CRLF. The envelope records the line ending it read, and `write` reproduces it.
- Line breaks inside text are written by RPFM as two backslashes and `n` (`\\n` in the file); a hand-made `\n` with one backslash also occurs. Building a mod turns both into a line break (M9).
- Markup to protect: `[[col:...]]...[[/col]]`, `[[url:...]]...[[/url]]`, `%n`, `%d`, `<p>`, and `||` as a title and description separator.
- `PLACEHOLDER` marks strings that must not be translated.

**Packs and binary loc tables (M9), measured on Attila and its Workshop mods**

- **Pack:** `PFH4`, little-endian: a 28-byte header, the pack's dependencies, an index of size and path per file, then the files' bytes in index order. Every pack of the game is sorted by lower-case path; built packs are sorted the same way. Encrypted packs and other versions (such as `PFH5`) are refused with a clear message.
- **Loc table:** `FF FE`, `LOC`, a zero byte, version 1, the row count, then per row the key and the text (UTF-16LE with a 16-bit length) and one true/false byte, which is the `tooltip` column.
- A pack may hold gigabytes: only its index and the text files are read.
- The round-trip requirement below also holds for packs and binary loc tables.

**Round-trip requirement:** reading then writing any fixture file without edits yields identical bytes. This holds for both LF and CRLF copies. It runs in CI on a sample of the reference repository, in both line-ending forms.

**Line endings in projects:** the new-project template writes a `.gitattributes` file so that work files stay LF (section 4) whatever the user's git settings are.

## 6. Autoprepare pipeline and translation memory

One free, offline action that fills what can be reused and reports what is left. It never calls a paid API.

1. **Load and join** sources, references and bases by key. If a key is missing, fall back to an exact source-text match.
2. **Skip** empty rows, `PLACEHOLDER`, rows with only tags, numbers or punctuation, and rows marked keep-as-is. Skipped rows are excluded from counts and from machine translation.
3. **Mask** markup into tags such as `<x id="1"/>`, `\n` into a break tag, and treat `||` as a segment separator.
4. **Group** rows whose normalized source is identical.
5. **Inherit** the target from the best base, in the configured priority. If two bases differ, flag `choose`.
6. **TM exact:** same source in the TM fills an empty target, status `inherited`, origin `tm`.
7. **TM fuzzy:** retrieve candidates through an in-memory trigram index in `packages/core`, keeping candidates that share at least 50% of the query's trigrams (30% for a single-row lookup in the side panel). Score them by normalized edit-distance ratio. A full pass over the reference mod must finish within 15 s. FTS5 trigram is used for full-text search, not for fuzzy ranking. At 0.90 and above, propose as target with flag `fuzzy`. From 0.70 to 0.90, show as a suggestion only. If only digits differ, add flag `numbers-differ`. Never overwrite a non-empty target.
8. **Glossary:** flag rows where a source term occurs and its glossary target does not. A term with a `lang` is looked for in the references in that language instead of the original.
9. **Report** per file and in total: inherited, fuzzy for review, untranslated, skipped, and the billable characters a machine run would need.

**TM rules**

- Rows with status `edited` or `reviewed` enter the TM. Rows with status `inherited` enter it only when their base is marked `tm: true` in `project.yaml`; their origin stays `base:<name>`.
- Machine-only text and fallback text never enter it.
- Entries are keyed by language pair, and carry project, file, date and origin.
- The TM is exported and imported as TMX or TSV so it can be shared through Git.
- Normalization for matching: masked markup, collapsed whitespace, lowercase. Display keeps the original.

## 7. DeepL module and spend control

DeepL runs only when the user starts it, only on rows still untranslated after autoprepare, and always behind a dry run and a budget cap.

1. **Scope:** a file, a filter or a selection. Default is untranslated, not skipped, one row per group.
2. **Input language:** per run, the source or a reference language.
3. **Dry run (no cost):** rows, billable characters after skip, grouping, TM and masking, share of the remaining credit read from the usage endpoint, and an overage estimate. A sample mode translates 20 rows first.
4. **Budget gate:** caps per run, per day and per project. A cap is a hard stop. Every run needs confirmation.
5. **Request:** `tag_handling=xml` so masked tags are not billed, whitespace trimmed (whitespace is billed), batches with backoff, split on `||`. A quota error (456) stops the run and leaves it resumable.
6. **Cache** every response by hash of provider, language pair, text and glossary version. Never pay twice for the same text.
7. **Output** goes to `mt.deepl` only. The user accepts it into `target`, by keyboard, in bulk, or all waiting drafts at once from the DeepL page. A row whose draft waits is left out of the next run unless the user ticks otherwise: from another input language it would be billed again.
8. **Ledger:** append-only log of time, rows, estimated and reported billed characters.

**Constraints to design around**

- The free plan allows one glossary and one style rule list, so sync a single glossary for the main language direction, which is RU→UK (the existing account glossary is reused). Other directions rely on QA.
- Supported pairs come from the API language list. The button is disabled for unsupported pairs.
- Per-key character limits are a second guard. Extra keys in one account do not add credit.
- The optional `context` parameter is unverified for billing; test in M0.
- With no base translation, DeepL is the main draft source, so the dry run also shows how much of the whole project the remaining credit covers.
- DeepL blocks direct browser calls (HTTP 403 on CORS), so all calls go from the Rust side. A web build needs its own proxy.

## 8. Editor UX

Two views over one data model: Files for per-file work, All rows for cross-file tasks (called the Global queue in older notes).

**Views**

- **Files** (default): file list with progress, then the grid for the chosen file.
- **All rows** (the global queue): rows from all files filtered by status or flag, in one list with the same buttons, menu and keys as every other table of rows. Rows with the same original stand next to each other. A switch groups them by identical source instead: the rows of the chosen group are then a table below, with a height the user can change. Includes full-text search across the project.

**Grid columns** (toggleable): key (collapsed), source, references, bases, machine drafts, target, status chip, flags. When the target is empty it shows the source as grey ghost text, which is what will ship.

**Editing**

- **Group edit:** after an edit, a review, keep-as-is or a draft taken, the other rows with exactly the same original are offered the same in one click (Ctrl+Shift+Enter), without a dialog. Rows without a translation, or with the one the changed row had, are chosen; rows translated differently are listed but not chosen. One undo step.
- **Rows that need no translation** (keep-as-is, placeholders, empty) have their own status label and are not in the untranslated filter or file list. The progress counts only rows that need a translation; the rows kept as is are counted apart, in the header, in the file list and on the translate step.
- **Back to the original** (a button in the row, the editor and the row menu, Shift+F9) takes the translation out and marks the row keep-as-is in one undoable step.
- Masked tags appear as chips that cannot be deleted by accident.
- Length gauge against the source, in characters or display width per language.
- Glossary hits highlighted. The Glossary view adds, changes and deletes terms; each change is written to `glossary.tsv` at once, and the other lines of the file stay as they are. A term can also be added from the row menu and from the editor, with the selected words filled in. A term is in the language of the original or of a reference; the language of translation is the project's. Side panel with fuzzy matches, other bases and machine drafts.
- Autosave to work files. Undo and redo per file.
- **Find and replace across the project** (M2c, M2d). It searches the target text of all files or of a filtered set. Matching is by whole word with Unicode-aware boundaries, so any script works, and the replacement keeps the case (`Chief` to `Warlord`, `chief` to `warlord`, `CHIEF` to `WARLORD`). Word forms are given as pairs (`chiefs` to `warlords`), and every form is found. Keys and markup (`[[...]]`, `%n`, `<...>`, `\n`) are never changed. A preview lists each hit with context and a checkbox, and applying the selection is one undoable operation. Changed rows get the flag `bulk-replace`, and a `reviewed` row becomes `edited` so the change stays visible.
- **Word-form discovery** (M2d). The user types one word, and the app lists every distinct word in the target text that shares its stem (the word without its last characters; the length of the stem is adjustable), with counts and example contexts. The user ticks the forms that really belong to the word, types a replacement for each, and applies them in one operation with the same preview, log and undo as M2c. By default only the forms of the word itself are listed and ticked, told from its relatives by the endings in the language pack (without a pack: up to two more characters); the other words with the stem are one click away. No dictionary is used: the user supplies the correct forms (a suggestion prefers a form the project already has), and irregular forms that share no stem can be added by hand. Automatic inflection is not part of v1.

**Navigation and layout** (M7)

- **Menu bar** File, Edit, Translate, Check, View, Help. Every command is in a menu with its shortcut shown; the toolbar keeps only QA (with counts), Find and replace, DeepL and Export.
- **Left navigation** for the views: Project steps, Files (text tables and Lua scripts), All rows, Errors and advice (QA), Consistency (§9), Glossary, then Autoprepare, DeepL, Find and replace, then Game mods (M9: which installed mods are the original, the translation to continue and the references), Export and Settings. A breadcrumb (project › view › file or filter) shows where you are. Back and Forward (Alt+Left, Alt+Right) walk the history of views and filters. Ctrl+1 to Ctrl+6 open the main views. Alt+Down and Alt+Up jump to the next or previous row with a QA finding or a flag (keep-as-is does not count), wrapping round.
- **Home** is the project's start page: a collapsible checklist of seven steps (import sources, import base, autoprepare, review suggestions, translate, QA, export). Each step's state (to do, done, needs attention, not needed) is computed from the project, with one button that opens the right place.
- **File list:** a header explains it; a switch chooses **Text tables** or **Lua scripts** with counts; by default only files that need work are listed, with translated/total; a filter (To translate, Needs work, Has flags, All files; each with its count), a search, and empty files (0/0) only on request.
- **Columns:** one column set is shared by Files, All rows and Errors and advice, so references and bases appear in all of them. Columns are shown or hidden with a Columns button or by right-clicking a header, remembered per project and per view; the target is always shown.
- **QA view:** every row with a finding, filtered by errors, language mistakes, warnings or one type of finding, each a button with its number of rows. Hovering the QA cell shows the rule, severity, explanation and the safe fix, if there is one.
- **Previews** of a change to several rows (matching rows, safe fixes, find and replace) show the original of each row above its old and new translation.
- **Mod updates:** Home first says whether the user has to do anything. Only a new version of the original asks for action; a new reference is optional and changes only the hints.
- **Safe fixes:** right-click a row for Fix this row, or fix every finding of one rule in the selection or in the file or list. Bulk fixes always show a preview with the count first. Each fix action is one undoable step (Edit → Undo last fix, Ctrl+Alt+Z). Only rules with a mechanical fix that is checked to change nothing else offer one: spaces at the ends, double spaces, ellipsis, dash, apostrophe, the exact listed form of a forbidden word, and Latin look-alike letters in Cyrillic words.

**Editing, help and upkeep** (M8)

- **Help popups:** one shared tooltip for the whole app, grid cells included. It opens after about 700 ms, never over the element under the pointer (below it, else above, else beside it, with a gap), stays inside the window and wraps at about 320 px. Obvious menu items, toolbar buttons and navigation entries have no popup; their help text stays available to screen readers. A truncated cell shows its full text in a compact scrollable popup (about 360 px wide).
- **Wrap text:** per column in the column menu, or for all columns; remembered per project and view. Rows grow to fit; heights are measured only for rows on screen.
- **Cell editor:** the translation opens in a popup under the cell with the original and every reference that has text above the box. Enter saves and moves on, Ctrl+Enter also marks the row reviewed, Shift+Enter starts a new line, Esc or a click outside cancels. Cancel is left of Save. The same editor serves text tables and Lua scripts. It shows the row's key and file, and what changed in the original when the previous text is known. Buttons put the original or a reference in the box, and apply the row's safe fixes to it; nothing is written before Save.
- **Places of problems:** the grid, its tooltips, the diff view and the cell editor mark where a finding sits: missing codes in the original, extra or wrong ones in the translation. In the editor the marks follow the typing, and hovering a mark or the legend says what is wrong.
- **Row menu** (right click): copy cell, row(s) as tab-separated text, key, original or a reference; paste the original or a reference into the translation (free); Translate from… (DeepL, below); take the DeepL draft; the safe fixes; Mark reviewed; Keep as is; Reset row; Add to glossary. The row under the pointer has buttons for the frequent ones: ✓ (reviewed), As is, and Take at the DeepL draft. The menu, the buttons for the ticked rows and the keys are the same in every table of rows. Ctrl+C copies a dragged or Shift+clicked cell range, else the selected rows, else the cell. Every change to a translation, from the editor, the menu, fixes, drafts or bulk actions, is one step of a single undo list (Ctrl+Z, up to 100 steps per session).
- **Translate from…:** for untranslated rows, from the row menu or a small button in an empty target cell. Input is the original or any reference the row has. It uses the DeepL module with its cache, caps and ledger; more than one row, or more than 200 billable characters, shows the cost and asks first. The result is a machine draft in the target. DeepL is never called without that click.
- **Fix all…** (Check menu, QA view, row menu): a preview of every safe fix in the project, list or file, with a checkbox per row and per rule, counts, Select all and Select none; Apply selected is one undo step.
- **References with no match:** a reference column is never hidden by the app. The file header lists each reference's coverage (rows with text / rows) and explains an empty one; Home shows the same per project.
- **Resizable panels:** the navigation and the file list have drag handles (double-click or Home resets, arrow keys move); widths are remembered per project within fixed limits.
- **Project state:** `.cache/state.json` holds when autoprepare and export last ran and the checklist steps the user marked done or skipped (steps that cannot be fully computed: sources, base, autoprepare, review, export). Autoprepare records its run even when it fills nothing and always ends with a result panel and the next steps.
- **Reset project** (Tools): clears caches, the DeepL cache and ledger, the project state or all work, listing every file and its size first. Work and DeepL need the project name typed; work is backed up first (see Backups) unless unticked. sources/, refs/, bases/, versions/, backups/, project.yaml, the glossary and the style file are never touched.
- **Backups** (left navigation, File menu): a list of saved states of the project, each with its date, reason and size. A backup is a zip in `backups/` with `work/`, `project.yaml`, the glossary and the style file; the game texts it belongs to (sources, references, bases, versions) are in one archive per version that backups share. One is made by hand, with an optional name, and automatically: when a changed project is opened, every 30 minutes of work, and before Find and replace, a bulk fix, autoprepare, first import, source update, connecting mods, carrying work over, reset, and any change of 50 rows or more. An action that waits for its backup does not start when the backup fails. Automatic ones are thinned to the newest 20 and the last of each day for 30 days; those made by hand or before a reset stay. Restore first counts what would change with examples, then backs the present state up and puts all of it back. Automatic backups can be turned off per project.
- **Ask AI** (editor, row menu, cards in Consistency): a conversation with Gemini about one row, beside the editor. The first question is sent by the click that opens it, with the key, file name, original, references, current translation and glossary terms; the user can ask on. A proposed translation goes into the box with one click and is saved only by the user. The key is entered in Settings or where it is first needed, and is kept like the DeepL key. The model can be chosen; a short note about the project is sent with every question. The same question can be copied as one text for another chat, without a key and without sending anything.
- **Window:** the title names the project and view; size and position are remembered. Menus, popups and dialogs stay inside the window; dialogs keep Tab inside and put the primary button on the right.
- **Updates:** Help → Check for updates… and a quiet check on start (Settings can turn it off). The Tauri updater installs a release signed with the project's free minisign key from GitHub Releases (`latest.json`); if that fails the app only says a newer version exists and opens its release page. The version shows in Help and Settings.

**After M8:** every row grid has a Reviewed button for the ticked rows. The translation editor can ask DeepL for its text whatever the row's status: from the source, a reference, or the text in the box (DeepL detects the language). The result only goes into the box; cache, caps, ledger and the cost question for long texts apply.

**Keyboard:** Enter accepts and moves on, Ctrl+Enter takes the selected base or draft, F9 marks the row reviewed and moves on, Alt+Down jumps to the next flagged row, Ctrl+F searches (filters the open table). **Find on this page** (a field in the header, Ctrl+Shift+F) finds a word in any view and highlights it without filtering; in a table it looks in every row and scrolls to the find.

**Progress:** translated versus fallback counts per file and overall.

**Interface language and help.** The app's own text lives in message catalogs, one file per interface language, with English as the default and the fallback for missing keys. Ukrainian is the first translation. A language switch sits in the settings. Every button, filter, column and panel has a short help popup that says what it does and what it changes; the help texts live in the same catalogs. No user-visible string is written directly in the code.

**Setup dialogs:** languages and roles, column mapping with language suggestions (letter heuristic for Ukrainian versus Russian, a general detector optional), empty policy.

## 9. QA rules

QA runs only on rows whose status is not `untranslated`, and an error blocks export while a warning does not. Only damaged codes are errors; mistakes of the language and style are advice.

| Rule | Severity |
| --- | --- |
| A tag that is not closed, closed twice or cut (`[[...]]`, `<b>`), unless the original has the same | error |
| Number or order of values (`%n`, `%d`), or number of `\|\|`, differs from source; `%-` before a word (`Left%-click`) is an escaped hyphen, not a value | error |
| Whole tags differ or are in another order (another colour, a link left out), or the sign of a value (`%+n`). In `<Empty>` or `<TAB>` the word is text to translate | warning |
| Number of line breaks (`\n`) differs from source | warning |
| Empty target on a row marked translated | warning |
| Target equals source on a row marked translated | warning |
| Leading, trailing or double spaces | warning |
| Length above the configured ratio of source | warning |
| Forbidden word from `style.yaml` | warning, listed first |
| Glossary term missing in target | warning |
| A script searches the text on the screen for one of its own texts, and the translations differ (`script-text`) | warning |
| The original has quotes and the translation has fewer or none (`quotes-missing`). The safe fix puts them back only when the whole text or line is quoted | warning |
| The same quotes inside each other: outside the first pair of the style («…»), inside the second („…“) | warning |
| Quote, dash, ellipsis or apostrophe style differs from `style.yaml` (dash: only when the original has a long dash) | warning |

**Accepted findings.** The user can accept any finding except an empty target, from the QA panel or the row menu (one row or the selection, all rules or one). An accepted finding does not count and does not block export. It is stored in the work file as the flag `qa-ok:<rule>:<hash>`, where the hash covers what the rule found and the source text, so a changed source or a different finding asks again. Accepted findings have their own filter and can be taken back. Marking a row reviewed accepts its warnings, never its errors; for several rows the app first says how many.

**Consistency.** A view of its own compares the whole translation with itself. It is free, works offline (except the AI below) and is advice only: it never blocks export and is not part of the QA counts. It finds:

- the same original with different translations, sorted into one word, different text, only case or punctuation, and places where a reference differs too (most likely on purpose);
- another number than the original has (a number left out or written in words is not reported);
- originals that differ only in a number while the translation is worded in another way;
- a term (a short original of 1 to 3 words in capitals) that sentences usually translate one way, translated in another way in some of them. A reference that does not use the term either, a copy of the original, a longer name around the term and glossary terms are left out.

- long texts (six words or more) whose translation is a copy of the original. The user sends them to be translated, which empties the row, or keeps them as is. Autoprepare and the TM do not use such a copy as a translation.

For one original the user takes one translation for all its rows, writes another one, or says "not a mistake" (one original, the ticked rows, or the whole list at once). Long texts show the part where the translations differ and the same place in the original. That decision is stored on the row as the flag `consistent-ok:<kind>:<hash>`; the hash covers the original, the translation and the finding, so a change of any of them asks again. Every action is one undo step.

**Settle with AI (experimental).** Gemini goes through the differences and says which translation should stay, that the difference is right, or which fragments to correct. The answers are proposals: the certain ones are ticked, those about a row the user has reviewed never are, and only Apply changes rows, as one undo step. An answer that does not fit the question or would damage codes is not offered. **AI jobs:** several questions go in one request to one model; rows with the same texts are one question; each answer is kept in `.cache/ai/` and never paid for twice. The cost is shown before a run (corrected by what earlier requests cost), and a limit in dollars is checked before each request. Resetting the caches does not remove the answers.

**Language packs.** Rules specific to a target language load as a pack. The Ukrainian pack checks apostrophe form, flags Russian-only letters (ы, э, ъ, ё) and Latin letters mixed into Cyrillic words (warnings, listed first), and applies the user's own forbidden-word list. Other languages use the universal rules or ship their own pack.

**Baseline from real data.** In the user's earlier translation, placeholder mistakes were rare: `%n` in 2 of 2,882 rows, `[[...]]` in 14 of 633, `||` in 11 of 644. QA still catches real cases, for example `%n` turned into `%+n`.

## 10. Updates, diff and team workflow

A new source version sends only changed and new rows back to the queue; teamwork runs through Git, with no server in v1.

**First import of an existing translation**

1. Load the base and the source version it was made from: its `made_from` version, or the current source when `made_from` is omitted. For every key present in both, set `target` from the base, `status` to `inherited` (the user may choose `reviewed` for the whole import), `origin` to `base:<name>`, and `sourceHash` from that source.
2. Rows with no match in the base stay `untranslated`. Base keys with no source key go to `work/_obsolete/`.
3. If `made_from` names an older version, run the update flow below from that version to the current `sources/`, so changed rows become `needs-review` and the load-time report shows the counts.
4. Key renames: a key with no counterpart is matched to a key in the same file whose `_`-separated parts are the same multiset, if that match is unique in both directions. The row keeps its target with status `needs-review` and flag `key-renamed:<old key>`. This applies in the first import and in every update.
5. Limit: without `made_from`, whether the base matches the current source exactly is unknown, and changed source rows cannot be detected.

**Update flow**

1. Compare the stored `sourceHash` of every row with the hash of the new source. For each row whose source changed, copy the old text from the current `sources/` into `prevSource`, then replace `sources/` with the new version and update `sourceHash`. The replaced `sources/` is not archived; `versions/` is used by the first import only.
2. Changed source with a non-empty target becomes `needs-review`.
3. New keys become `untranslated`. Removed keys move to `work/_obsolete/`.
4. Show a report at load time with the counts of each case: unchanged, changed, new, removed. Unchanged rows stay out of the work queue. Key changes fall back to matching by source text.
5. The diff view shows `prevSource` and the new source with a word diff beside the target.

**Team**

- One work file per source file, one row per line, sorted by key, so Git merges cleanly. Split work between people by file.
- Status and note live on the row. The app warns on leftover conflict markers.
- TM export and import (TMX or TSV) shares memory through the repository.
- An optional PO export can feed Weblate later. It is not required.

**Credits.** Every base translation is listed in `credits` with author and licence. The export README prints them. Check the permission terms of each community translation before using it as a base.

## 11. Milestones

Twelve milestones in order; each ends with an acceptance check that must pass before the next starts.

| Milestone | Deliverable | Acceptance |
| --- | --- | --- |
| M0 Spike | Verify the unknowns in section 12 with throwaway code: DeepL usage endpoint, tag billing, glossary support for the target language, Tauri with AG Grid editing 5,000 rows, SQLite FTS5 trigram, fuzzy-match speed on 80,000 rows | Results written to `DECISIONS.md`; go or no-go on the stack; time budget for fuzzy pass set |
| M1 Core and loc adapter | Monorepo, core models, `tw-loc-tsv` adapter, work-file format, CLI `check <dir>` | Byte-identical round trip on all 188 reference files, tests green in CI |
| M2 Editor MVP | `project.yaml`, import of sources, references and bases by key, Files view, grid with statuses, autosave, ghost text, export with `empty_policy` | Open the reference mod, edit 10 rows, export; the diff against the original shows only those 10 rows |
| M2b Import and source update | First import of an existing translation, source update flow with the load-time report, status filter and the diff view (old and new source with word diff) in the Files view | Import the reference mod against the current sources. Then load a simulated new source with planted changed, new and removed keys: the report counts are exact, unchanged rows stay untouched and out of the queue, and work files differ only on the changed rows |
| M2c Find and replace across files | Project-wide find and replace on target text with word forms, case rules, a preview with per-hit selection, one-step undo and a log of applied replacements in `.cache/` | Planted test: one word with 6 forms replaced in 20 files; the preview count equals the applied count; keys and markup are untouched; one undo restores byte-identical work files |
| M2d Word-form discovery | Type one word, list the word forms that share its stem in the target text with counts and contexts, a replacement field per ticked form, the same preview, apply and undo as M2c. No language-specific rules in the code, and English-only examples in the UI text, tests and docs | Planted test with English forms (for example `chief`, `chiefs`, `chief's`, and `chiefdom` as a false positive the user unticks): all stem forms are listed with correct counts; applying the ticked forms matches the preview; one undo restores byte-identical work files |
| M3 Autoprepare and TM | Skip rules, masking, grouping, exact and fuzzy TM (including bases marked `tm: true`), report | Report counts match an independent script on the reference mod (3,729 placeholder or empty rows skipped, about 42% duplicate rows grouped) |
| M3b Interface language and help | All interface text moved into message catalogs (English and Ukrainian), a language switch, a help popup on every control, and an automated check that no user-visible string is left in the code | Switching to Ukrainian changes all visible text; every control has a help popup; a missing key falls back to English; the automated check passes |
| M4 QA, glossary, Global queue | Rule engine with the Ukrainian pack, glossary highlighting, cross-file queue, glossary-driven bulk replace (builds on M2c) | Planted-error fixtures are all detected; export is blocked on errors |
| M5 DeepL | Dry run, caps, cache, ledger, sample mode, accept-into-target | Estimated characters compared with reported usage on a 100-row sample and the difference recorded; a cap stops a run; a repeated run costs nothing |
| M9 Mods in, mod out | In this order: (1) pack and binary loc reading and writing in core; (2) "Build mod" for an existing project, with the missing source packs added to it; (3) a new-project screen that finds the game and its mods through Steam; (4) notice changed packs, show what is new and changed, and "Install" after asking. Started before M6 on the owner's request | (1) Every loc table of the reference packs and the whole Ukrainian pack are rebuilt byte for byte, and RPFM opens a built pack. (2) The built mod shows the translation in the game and keeps every untranslated file of the old one. (3) A project is made from installed mods without touching a file by hand. (4) A changed source pack shows exactly its new and changed rows |
| M6 More formats | `csv-generic`, `po`, `lua`, `skyrim` adapters one at a time; TM export and import as TMX or TSV (section 6) | Each new adapter passes the round-trip test; a TM exported and imported again is identical |

## 12. Reference facts, unverified items, open questions

Figures below were measured on the reference mod on 2026-11-04, or taken from the DeepL pages listed under Sources.

**Measured on the reference mod** ([mk1212ad\_ukrainization](https://github.com/mshdevtech/mk1212ad_ukrainization))

| Fact | Value |
| --- | --- |
| Loc files and rows | 188 TSV files, 81,180 data rows |
| Largest file | 10,930 rows (names.loc) |
| Duplicate rows | about 42%; about 47,000 unique texts |
| Characters in unique translatable texts | about 3.4 million (target-language side) |
| `PLACEHOLDER` or empty rows | 3,729 |
| Rows without any Cyrillic | about 9,000 (names, numbers or untranslated) |
| Lua files with translated strings | 53 (5 in lua\_scripts, 48 under campaigns) |

The author's earlier framework is [tsv\_translation\_framework](https://github.com/mshdevtech/tsv_translation_framework); its scripts (merge, validate, dedup, report, split of a combined file) map to features above.

**DeepL billing, as of 2026-11-04**

- The character limit is read from `/v2/usage` and never hard-coded. The current key is a DeepL API Free key (`:fx`, `api-free.deepl.com`) with a 500,000-character limit, measured in M0.
- Developer plan (per the DeepL pages, not used by the current key): 1 million characters, one time, no renewal, 1 API key, 1 glossary, 1 style rule list.
- Growth plan: $26 per month billed annually, 12 million characters per year, up to 10 keys, up to 2,000 glossaries. Overage is quoted as $25 or $27.50 per million depending on the source. Monthly billing for the API is not confirmed.
- With `tag_handling` set to `xml` or `html`, tag characters are not billed. Whitespace and line breaks are billed.

**Unverified, check in M0** (checked on 2026-11-04; results in `DECISIONS.md`. Only the Skyrim item is still open, deferred to M6)

- That DeepL calls made from the Tauri Rust side succeed. DeepL blocks browser calls (CORS), so the webview never calls it directly.
- Whether the `context` parameter is billed.
- Glossary support for the target language.
- SQLite trigram tokenizer availability in the chosen driver.
- Whether the TSV files carry a BOM.
- How Skyrim behaves when a string is missing from a language table.

**Open questions**

- Which existing Ukrainian translations of Skyrim and Attila will be used as bases, and in which format.
- The user's list of disliked words and style rules, which becomes the first `glossary.tsv` and `style.yaml`.
- Permission and licence terms of every community base.
- Whether `data/sources/en` is the mod's own English or the vanilla game's, and whether English text exists for the 25 tables that only the Ukrainian mod ships (`mkscript_*`, `f2p_*` and others). See `DECISIONS.md`, M1 pre-code check.

**Sources**

- [DeepL: usage count and billing](https://support.deepl.com/hc/en-us/articles/360020685720-Usage-count-and-billing-in-DeepL-API)
- [DeepL API Free page](https://support.deepl.com/hc/en-us/articles/360021200939-DeepL-API-Free)
- [DeepL pricing summary, eesel](https://www.eesel.ai/blog/deepl-pricing)

* [DeepL: CORS requests](https://developers.deepl.com/docs/best-practices/cors-requests)
