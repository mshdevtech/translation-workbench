# Decisions

Newest first. Each entry: date, milestone, decision or finding, evidence, status.
Status values: **decided** (within the spec), **proposed** (needs the owner's OK because it touches spec sections 3 to 5 or changes a stated fact), **open**.

---

## 2026-11-04 · Owner decisions on M0 proposals 1 to 4

All four are resolved. `SPEC.md` is updated:

1. **§5 line endings (decided):** the `tw-loc-tsv` envelope records LF or CRLF and `write` reproduces it. The round-trip CI test runs on LF and CRLF copies. The new-project template writes a `.gitattributes` file. The BOM fact is recorded as "none".
2. **§6 step 7 fuzzy retrieval (decided):** an in-memory trigram index in `packages/core`, with 50% overlap for the batch pass and 30% for a single-row lookup. The full-pass budget is 15 s. FTS5 trigram is for search only.
3. **§12 DeepL limit (decided):** the limit is read from `/v2/usage`. The current key is Free API with 500k. In §7, "free Developer plan" now reads "free plan".

4. **DeepL glossary direction (decided by the owner):** keep **RU→UK** as the single synced glossary. M5 reuses the existing "Default glossary" (v3, `ru>uk`, 6 entries, created 2025-08-07) rather than replacing it, and syncs `glossary.tsv` entries for that direction into it. Runs with EN as the input language get no DeepL glossary and rely on QA glossary checks (§7).

---

## 2026-11-04 · M0 addendum: Tauri smoke test

Rust was installed through `winget install Rustlang.Rustup`, which gave rustc/cargo 1.99.1 on the `stable-x86_64-pc-windows-msvc` toolchain.
I built a throwaway Tauri app: Tauri 2 with `@tauri-apps/cli` 2.12.4, `reqwest` 0.12 (rustls) and `rusqlite` 0.37 with `bundled`.
It wraps the same AG Grid page with 5,000 rows from `names.loc`.
A debug build from a cold cache took 1 min 05 s.
The page ran a self-test on load and wrote its results to a file through a Tauri command.

| Check | Result |
| --- | --- |
| DeepL from the Rust side | **Works.** `/v2/usage` returned 200 (231 ms). `/v2/translate` with `tag_handling=xml` returned 200 (256 ms), and 17 characters were billed for "Morale increased." with 2 tags. |
| DeepL direct from the webview | **Blocked** (`TypeError: Failed to fetch`). This confirms §7: all DeepL traffic goes through Rust commands. |
| FTS5 trigram through bundled `rusqlite` | **Works**, on SQLite 3.50.2. The trigram `MATCH` and `LIKE` substring tests both hit. |
| Webview engine | WebView2, Edge 156 |
| Grid editing in the webview | The cell editor opened, the value was committed and the status became `edited`. 200 edits took 5 ms. A bulk update of all 5,000 rows took 37 ms. The quick filter took 18 ms. The JS heap was 18 MB. |
| Scroll, 400 px per frame | median 6.1 ms, p95 7.6 ms, max 12.4 ms per frame (39 DOM rows) |
| Scroll, 3,000 px per frame | median 7.1 ms, p95 12.2 ms, max 17.4 ms per frame (29 DOM rows) |

- **Decisions:** the Rust SQLite driver is `rusqlite` with `bundled`, or `tauri-plugin-sql`, which uses `sqlx` with bundled `libsqlite3-sys` and is decided in M2. The Rust HTTP client is `reqwest` with rustls.
- This closes the open M0 items 4, 5 (Rust driver) and 7 (webview and scroll). Skyrim (item 9) stays deferred to M6.
- **M0 verdict: GO on the stack.** Owner decisions 1 to 4 below are still pending. Item 5 (install Rust) is done.
- DeepL spend for all of M0 is now 295 characters.

---

## 2026-11-04 · M0 spike results

Spike code was throwaway and lived outside the repo (session scratchpad). Measurements were taken on an
Intel i9-13900HX, 32 GB RAM, Windows 11, Node 24.2.0, with the browser pane at Chromium 152.
The data was the reference mod `mshdevtech/mk1212ad_ukrainization` (shallow clone at HEAD) plus `fixtures/`.

### Summary: go or no-go

**Conditional GO on the stack.** Every item that could be tested is either confirmed or has a workaround.
Two items are still open:

1. **Tauri itself was not built.** Rust/cargo is not installed on this machine (MSVC Build Tools 14.44 and WebView2 156 are present).
   So these could not be run: a DeepL call from the Rust side, AG Grid inside the Tauri webview, and FTS5 through the Rust SQLite driver.
   The pieces were each verified on an equivalent path (see below). A 30-minute Tauri smoke test after installing `rustup` closes this item.
2. **Skyrim missing-string behaviour.** This cannot be tested without the game and is relevant only in M6. It is deferred to M6.

**Fuzzy-pass time budget: 15 s worst case** for a full pass over the whole reference mod (46,862 unique normalized texts, each matched against all others).
Measured: 12.7 s. Typical autoprepare runs query only untranslated rows against the TM, so they will be far below this.

### 1. DeepL usage endpoint (verified)

- `GET /v2/usage` works with the key in `.env` and returns `{character_count, character_limit}`.
- The counter updates **immediately**: the delta read 4 s after each request equalled the billed count in all 5 tests.
- `show_billed_characters=true` on `/v2/translate` returns `billed_characters` per text. It matched the usage delta exactly in all 5 tests.
  **Decision:** the ledger records `billed_characters` from the response as the "reported" figure. `/v2/usage` is used for the remaining-credit display and the dry-run share.
- **Spec discrepancy (proposed fix to §12):** the key is a `:fx` key (`api-free.deepl.com`) with `character_limit = 500,000`.
  It is not the "Developer plan, 1 million one-time" that §12 describes.
  The budget gate must read the limit from `/v2/usage` and must not hard-code a plan size. I suggest rewording §12 to "limit read from `/v2/usage`; this account: 500k".
- Spend for all M0 tests: 278 characters.

### 2. Tag billing and `context` billing (verified)

All runs were EN to UK, with `show_billed_characters`:

| Case | Input chars | Billed |
| --- | ---: | ---: |
| plain text | 52 | 52 |
| same + 3 trailing spaces | 55 | 55 (whitespace is billed, confirms §12) |
| 3 `<x id="n"/>` tags, no `tag_handling` | 76 | 76 |
| same, `tag_handling=xml` | 76 | **43** (all 33 tag chars free, confirms §12) |
| plain + `context` (73 chars) | 52 | **52** (`context` is **not billed**) |

- **Decision:** the M5 dry-run estimate is the length of the trimmed text minus the masked tag characters.
  `context` can be sent freely. It visibly improved the output in the test ("проти кочівників" instead of "у боротьбі з кочівниками").
- **Finding for M5 and QA:** with `tag_handling=xml`, DeepL dropped the space after a self-closing tag
  (`<x id="3"/> for` became `<x id="3"/>для`). Unmasking needs a whitespace-around-tags repair step, or a QA warning that compares spacing next to tags with the source.

### 3. Glossary support for the target language (verified)

- `GET /v2/languages?type=target` lists `UK` (Ukrainian, no formality) and `RU`. Sources include `EN`, `RU` and `UK`.
- `GET /v2/glossary-language-pairs` includes `en>uk`, `ru>uk` and `uk>en`, among 992 pairs.
- **Finding:** the account already has one v3 glossary, "Default glossary", with a `ru>uk` dictionary of 6 entries, created 2025-08-07.
  If this plan is limited to one glossary, that slot is taken. M5 must either reuse or replace it (with confirmation) or switch it to `en>uk`. **Open:** which direction is the main one? The owner decides.

### 4. DeepL from the Tauri Rust side (partly verified)

- Calls made outside the browser, from Node `fetch`, succeed with no CORS involvement, so the server-to-server path works.
- **Not run:** an actual `reqwest` / `tauri-plugin-http` call from a Tauri binary, because Rust is not installed. Status: **open**. It will be closed by the Tauri smoke test.

### 5. SQLite FTS5 trigram per driver (verified, one by source only)

| Driver | SQLite | FTS5 trigram |
| --- | --- | --- |
| `node:sqlite` (Node 24 built-in) | 3.50.0 | yes |
| `better-sqlite3` 11 | 3.49.2 | yes |
| `sql.js` (WASM, would run in the webview) | 3.54.0 | **no**, the build has no `fts5` module |
| `rusqlite` / `sqlx` with bundled `libsqlite3-sys` (used by `tauri-plugin-sql`) | 3.54.1 bundled | yes **by source**: `build.rs` passes `-DSQLITE_ENABLE_FTS5` in bundled mode, and `sqlx-sqlite` enables `bundled` by default. Not executed. |

- **Decision:** the SQLite index never runs in the webview. In the desktop app it sits on the Rust side (bundled `libsqlite3-sys`).
  In the Node CLI and in tests it uses `node:sqlite` or `better-sqlite3`. Core talks to the index through an interface, which keeps core free of Tauri and SQLite imports.

### 6. Fuzzy-match speed on ~80,000 rows (verified)

Data: 188 files, 81,180 rows, 46,862 unique normalized texts (masked markup, collapsed whitespace, lowercase). The average length is 71 characters and the longest is 2,782.
Scoring is `1 - levenshtein / maxLen` (`fastest-levenshtein`), with a length-ratio prefilter.
The benchmark runs each unique text as a query against all the others:

| Candidate retrieval | Per query | Full pass (46,862 queries) | ≥0.90 found | 0.70–0.90 found |
| --- | ---: | ---: | ---: | ---: |
| FTS5 trigram, `OR` of up to 40 trigrams, `ORDER BY rank LIMIT 30` | 13.6 ms | ~640 s (projected from 3,000 queries) | 312 / 3k | 1,072 / 3k |
| In-memory trigram inverted index, at least 50% trigram overlap | 0.27 ms | **12.7 s** | 4,499 | 16,009 |
| In-memory trigram inverted index, at least 30% trigram overlap | 0.86 ms | 40.4 s | 4,499 | 17,251 |

Index build time is about 0.3 s in each case. The in-memory index uses about 240 MB RSS for the whole process.

- **Proposed change to §6 step 7** (not in §3–5, but it changes the stated method): use an **in-memory trigram index in `packages/core`** (pure TS, testable) to retrieve fuzzy candidates, with a 50% overlap cutoff.
  It finds every ≥0.90 match that the 30% cutoff finds, loses about 7% of 0.70–0.90 suggestions, and is about 50 times faster than ranked FTS5.
  FTS5 trigram stays for **full-text search** (substring `MATCH`/`LIKE`), where it is exact and fast. The side-panel lookup for a single row can use 30% overlap, since a single query costs under 1 ms.
- **Time budget:** a full fuzzy pass must finish in ≤15 s on the reference mod on this machine. M3 adds a benchmark test that fails above that.

### 7. AG Grid editing 5,000 rows (verified in Chromium; the Tauri webview is still open)

AG Grid Community 36.3.0 with `ag-grid-react` 36.3.0, React 18.3.1 and Vite 6. The test ran in the app's built-in Chromium 152 browser pane.
WebView2 on this machine is Edge 156, the same engine family.

| Operation | 5,000 rows | 81,180 rows |
| --- | ---: | ---: |
| `ensureIndexVisible` to last row | 8 ms | 14 ms |
| 200 `setDataValue` edits | 4 ms | – |
| bulk `applyTransaction` update of every row | 39 ms | 778 ms |
| quick filter | 24 ms | 147 ms |
| JS heap | 29 MB | 63 MB |

- Keyboard editing was tested by hand: double-click opens the editor, typing and pressing Enter commits, `onCellValueChanged` updates the status, and the focus moves down.
  Ghost text (the source shown in grey when the target is empty) works through a cell renderer.
- Scroll frame timing was **not measured**, because the pane was hidden and `requestAnimationFrame` was paused. This is folded into the Tauri smoke test.
- **Decision:** AG Grid Community is good enough for the Files view (≤11k rows per file) and also for a Global queue over all 81k rows.

### 8. BOM in the TSV files (verified)

- **No BOM** in any of the 188 files, checked in the git index and in the working tree.
- **Finding, which affects §5 round-trip (proposed):** the repository stores LF (`git ls-files --eol` shows `i/lf` for all 188 files).
  This machine has global `core.autocrlf=true`, though, so every **working-tree** copy is **CRLF** (`w/crlf`).
  Files that RPFM or the user opens from a checkout will be CRLF. If the adapter writes LF there, git sees no change but the bytes on disk differ.
  Proposed:
  1. The `tw-loc-tsv` envelope records the line ending it read (LF or CRLF), and `write` reproduces it. Byte-identical round trip then holds for both.
  2. The new-project template writes a `.gitattributes` (`*.tsv -text`, or `eol=lf`) so that work files stay LF as §4 requires, whatever the user's git config.
  3. The round-trip CI test runs on both an LF copy and a CRLF copy of the sample.
- Other format facts confirmed: all 81,180 rows have exactly 3 columns. Line 2 is `#Loc;...` in all files. At least one text starts with `"`, which confirms that no-quote parsing is required.

### 9. Skyrim: missing string in a language table (open, deferred to M6)

- This could not be tested: it needs the game and xTranslator. It only matters for the `skyrim` adapter in M6. Check it then, before any adapter code.

### Owner decisions needed before M1

1. Approve the §5 change: preserve line endings per file and ship a `.gitattributes` template (finding 8).
2. Approve the §6 change: in-memory trigram retrieval for fuzzy TM, with FTS5 for search only (finding 6).
3. Approve the §12 wording: read the DeepL limit from `/v2/usage`; this key is Free API, 500k (finding 1).
4. Decide the main glossary direction for the single DeepL glossary slot (finding 3).
5. ~~Install Rust (`rustup`, MSVC toolchain) so that the Tauri smoke test can close findings 4, 5 (Rust driver) and 7 (webview, scroll).~~ Done. See the addendum above.
