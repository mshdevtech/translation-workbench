# Decisions

Newest first. Each entry: date, milestone, decision or finding, evidence, status.
Status values: **decided** (within the spec), **proposed** (needs the owner's OK because it touches spec sections 3 to 5 or changes a stated fact), **open**.

---

## 2026-12-29 · Settle inconsistencies with AI (experimental)

**Status: decided** (owner's request; first of two steps, proofreading is the second and is not built).

- **The answer is a number and fragments to change, not a text.** It costs less, and what the model did not mean to change stays as it was. A fragment must occur exactly once, and the result must pass the QA rules; otherwise there is no proposal.
- **One model per run, no stand-ins**, unlike "Ask AI": mixed models would mix qualities and make the cost unknown. The run waits when Google names a time, and stops at the limit of the day.
- **Cost:** `aijobs.ts` estimates tokens, then corrects the estimate by its own ledger (Google's counts, thinking included). Prices are in the code with the date they were read. The limit is checked before each request with what is on its way; one answer is bounded by `maxOutputTokens`.
- **Answers are kept by task, model and question.** The note about the project is not part of the key, so a changed note does not make everything be paid for again; another model does ask again.
- **Never ticked:** uncertain answers and changes to rows the user has reviewed.
- `aijobs.ts` knows nothing about consistency, so translation and proofreading can use it.

## 2026-12-29 · Word forms by endings

**Status: decided** (owner's request: "найм" listed about 400 words, "найменший" and "найманці" among them).

- **A form shares a base with the word and differs in endings of one group** (a noun's, an adjective's, a verb's). The groups are data of the language pack, so the engine stays without language rules. The Ukrainian pack also allows і against о or е in the last syllable (набір, набору).
- **Only those forms are listed and ticked.** The words that merely begin the same way are counted under the list and shown on request; a ticked one is always shown. Before, everything that began with the typed word was ticked.
- **A suggested replacement takes the form the project already has** ("набору"), and only then puts one together. When the two words do not inflect alike it stays empty.
- This replaces "no language-specific rules" of M2d for the list; nothing is replaced without the user's ticks and preview.

## 2026-12-29 · Find on this page

**Status: decided** (owner's request: type a word anywhere, find it on the open page, highlight it).

- **A field always in the header**, so a search is one click and the word. It is another tool beside the search of each table, which filters rows; Ctrl+F stays with that one, and on pages without a table goes to this field.
- **Tables are searched through the grid**, because it draws only the rows on screen. A find there is a cell; a find elsewhere is a place in the text. Hidden columns are not searched.
- **CSS highlights, not marks in the page**, so React and the grid keep their own elements. A cell with a find is tinted too, since a long text is cut.
- Esc leaves the found cell selected, ready for Enter.

## 2026-12-29 · Find and replace: ticked word forms first, the preview in their place

**Status: decided** (owner's request).

- Ticked forms are always at the top of the list; an unticked one goes back to its place. With 400 forms the ones that matter were hard to find.
- The preview takes the place of the list of forms instead of appearing under it, where a long list hid it. "Back to word forms" returns with every tick and replacement kept.
- The line with the count and the button stays in view while a list scrolls.

## 2026-12-29 · Glossary terms in a reference's language; faster and portable AI questions

**Status: decided** (owner's request; the new column of section 4 was approved by the owner the same day).

- **`glossary.tsv` has an optional `lang` column.** Empty means the original, so existing files keep their meaning, and the column is written only once a term needs it. The language of a reference makes the term look into the row's references in that language (all of them, when there are several). The same word may appear once per language.
- **The target language is shown, not chosen:** a project translates into one language, so another one would never be checked.
- **A term of a reference also matches with other endings** (the stem matching of targets). The original stays exact. Without a dictionary this can find a related word too; the finding is a warning.
- **Gemini thinks at the level `low`.** Google's defaults are medium for Flash and high for Helium, which costs most of the wait. Flash-Lite and the 2.x models are sent no level, and a model that refuses the setting is asked without it.
- **A used-up limit (HTTP 429, 402) goes to the next Flash and Flash-Lite at once,** because Google sets the limits for each model. The user hears of it only when all are used up.
- **A Gemini app subscription does not pay for the API**, so the question can be copied as one text for any chat. There a proposal is asked for in a code block, since nothing reads the `<translation>` marks.
- "Copy key" in the editor became one icon that copies the key, the original and the references together. The key alone can still be copied from its column.

## 2026-12-29 · Ask AI: a conversation with Gemini about a row

**Status: decided** (owner's request: ask an AI, for example Gemini, about the accuracy of a translation and go on in a chat).

- **Beside the editor, not a page.** The question is about the text in the box, so the conversation opens next to it, and the click that opens it sends the first question. The row menu opens the same editor with it. Cards of differing translations have their own, which also sends the other translations.
- **What is sent:** key, file name, original (and the one before the last update), references with text, the translation as it stands in the box, the glossary terms of the row, the project's name and languages, and an optional note about the project. "What was sent" under a question shows the row's part word for word. Nothing is sent without a click.
- **The AI never writes to the project.** A proposal comes in a marked pair, so one click puts it in the box, where the usual checks mark lost codes; the user saves.
- **The default model is Google's alias `gemini-flash-latest`**, so the app does not go out of date with a model. Another one can be chosen from the list the key gives. The `generateContent` request is used: Google calls it the older of its two APIs but documents it for all current models.
- **An overloaded model** (HTTP 5xx, met by the owner on the first day) is asked twice more within 6 seconds, then the next Flash and Flash-Lite from the key's own list; the answer names the model that stood in, and it goes first for 10 minutes. Other failures (key, limit) are reported at once.
- **The key** is kept like the DeepL key, in the system keychain (or `GEMINI_API_KEY`), and stays on the Rust side, which allows two paths only. The project's `.env` works too.
- **No caps.** A question is a few hundred words sent by hand, unlike a DeepL run over thousands of rows. With a free key Google may use the texts to improve its products; Settings says so.
- Conversations live until the app closes. The note about the project is remembered on this computer, not in `project.yaml` (section 4 is unchanged).
- Escape inside the editor's own forms (glossary, conversation) no longer cancels the whole edit: the grid took the key first.

## 2026-12-29 · Backups

**Status: decided** (owner's request: by hand, before risky actions, and by time).

- **A zip for each backup, no new dependency.** The platform's CompressionStream packs it; any program opens it, so the work is safe even without this app. The owner's work is 19 MB on disk and 3.4 MB packed.
- **Work never lands on other originals.** The game texts change only with an update, so they are kept once per version and shared. Restoring a backup from before an update brings its texts back, and the update is offered again. References and the mod's own `pack/` files: references are included, `pack/` (26 MB of fonts and images, which the app does not change) and `export/` are not.
- **A change on screen is saved later than it is made**, so a big change takes the files it touches as they were, in memory, and the backup is written before the save.
- **An action that waits for its backup does not start when it fails.** A change in the table goes on (Undo still has it) and the failure is shown.
- DeepL runs are not backed up: they write drafts only. Taking 50 drafts or more is.
- Backups are on the same disk: they help against mistakes, not against a broken disk.
- `backups/` is added to the `.gitignore` of new projects; an older project keeps its own file.

## 2026-12-29 · Types of findings as buttons in Errors and advice

**Status: decided** (owner's request).

- One rule could be chosen before, but only at the end of the "Show" list, where the owner did not find it. The groups and the types of the chosen group are now two rows of buttons.
- A type counts rows, like the groups and the table; the list counted findings, so the numbers did not agree.
- "Not a mistake" for the ticked rows accepts only the findings shown: with a type chosen, the other findings of a row stay.

## 2026-12-28 · Find and replace marks the word in the original and the references

**Status: decided** (owner's request).

- **No dictionary and no service.** A word of the original counts as the counterpart when it is in the same rows as the replaced word and rarely elsewhere; for words seen in a few rows, mostly names, words that sound alike count too. Checked on 18 words of the owner's project: names and common nouns are found in nearly all rows that have them. It is a guess for the eye only: it changes nothing, and with no likely word nothing is marked.
- The list appears first and the marks follow, a few rows at a time: the first count of 94,600 rows takes about half a second for each language.
- A long text shows the part around the marked word.

## 2026-12-28 · Two names for two decisions; a quieter editor

**Status: decided** (owner's request).

- **"Keep the original" and "Not a mistake" are the only two names.** The first is about the translation: the game shows the original. The second is about a finding: the translation is right, stop asking. Before, "As is", "Keep as is", "Back to the original", "It should be so" and "Accept" named these two, and the first and the fourth sounded the same. QA findings and consistency use the same name. Stored flags (`keep-as-is`, `consistent-ok`, QA ones) do not change.
- **"Not a mistake" for many:** the ticked rows in the lists of rows; in the cards the whole list (what the search found), after a confirmation.
- **Long texts on the cards** show about 260 characters around the difference. The place in the original and the references is found by the number of the sentence, or by position when the sentences do not match, so it can be a little off; one click shows the whole text.
- **Editor:** "insert" and "DeepL" stand beside the text they use instead of two rows of buttons that repeat its name; "Fix" is there only when something can be fixed; keys are written on the buttons.
- A cell with buttons inside never showed its full text on hover, because the cut was looked for only one level deep.

## 2026-12-28 · Kept as is: one meaning everywhere, counted apart

**Status: decided** (owner's request).

- **"Keep as is" always means the game shows the original.** Before, the mark on a translated row left the translation in place, against its own help text. Now it takes the translation out, also as a quick button beside ✓, with Shift+F9. Several translations at once ask first; one says what it did, with Undo.
- **Progress = translated of the rows that need a translation.** Rows kept as is and rows with nothing to translate counted as done, which made the number look like translated text. They are now apart. About 3,700 rows of the owner's project that carry the mark and a copy of the original showed as "Inherited" and now show as kept; no stored data changes.
- **Export writes the original for a kept row** whatever the project's rule for empty rows is: the user decided about this row.
- Kept rows have no QA findings, and an accepted consistency difference no longer makes a file "need work".

## 2026-12-28 · Long texts still in the original

**Status: decided** (the owner asked for the list).

- A list in Consistency, with a button on step 5 of the checklist while it is not empty. Only texts of six words or more: shorter copies are mostly names, and QA lists them.
- **"To translate" empties the row** instead of adding a new status: every existing way to translate (editor, DeepL, step 5) then works on it. With the default rule for empty rows the exported text stays the same.
- **Autoprepare and the TM skip such copies,** or the next run would fill the row again with the same English text from the old translation.
- **Links to a row** open its file whatever the file list showed: before, a row of a Lua script opened the first text table, and in a large file the jump could come before the rows were there. The row flashes, the open file is always in the list, and Back returns to the same card.

## 2026-12-28 · Consistency; clearer mod updates

**Status: decided** (owner approved the three steps; sections 8 and 9 follow, sections 3 to 5 unchanged).

- **A view of its own, not QA rules.** A QA rule looks at one row; these compare rows. They would also add thousands of warnings to a list that already has many.
- **References decide what is likely a mistake.** In the owner's project 1,901 originals have several translations; for 859 of them the Russian reference differs as well ("Handgunners" of different nations), so those are in a list of their own, last. For terms inside sentences the same test, together with leaving copies of the original out, brought about 1,900 findings down to 87.
- **Cards for one original, the usual grid for single rows.** The owner disliked picking a group to see its row, so every original is settled on one page.
- **"It should be so"** marks the rarer translations and leaves the most frequent one as the measure, so a new, third translation is found again.
- **Speed:** the first comparison of 94,600 rows takes about a second; after an edit only the changed sets are compared again (about 12 ms).
- **Mod updates** said only dates. Now the message starts with what to do, and a new reference alone is no longer yellow.
- **Finding:** 1,074 long texts in the owner's project, mostly historical unit descriptions, are copies of the English original from the earlier translation. They count as translated; the rule "same as the original" lists them.

## 2026-12-23 · All rows as one list; the original in every preview

**Status: decided** (owner's request after trying the test build; section 8 follows).

- **All rows is one list by default.** Most groups had a single row, so each row took a click on its group first. Rows with the same original still stand next to each other, and "Group the same originals" brings the two tables back; the choice is remembered per project.
- **Previews show the original** of each row: matching rows, safe fixes, find and replace, and the examples of word forms. An old and a new translation alone do not say which one is right.

## 2026-12-23 · Fewer clicks: row buttons, F9, terms from a row

**Status: decided** (owner chose items 1 to 5 of the proposals; section 8 follows).

- **Buttons in the row under the pointer:** ✓ (reviewed) and As is in the translation, Take at the DeepL draft itself, so an empty translation can still be double-clicked. Only buttons that would change the row are shown.
- **F9** marks the focused row reviewed and moves on. Ctrl+Enter already takes the draft in the grid, and one key for both could replace a translation by mistake.
- **The file filter "To translate"** opens files with only their untranslated rows; leaving it shows all rows again.
- **Errors and advice** opens with the advice when there are no errors.
- **Fix the safe ones** in Project steps opens the same preview as Fix all; nothing is written before Apply.
- **A term from a row or the editor** goes through the same check as the Glossary view. In the editor the form is part of the editor, so the text in the box is kept.
- **Finding:** AG Grid applies its filters again whenever it gets new filter functions, and that closes an open editor. The functions are now the same at every render, and a refresh waits until the editor closes.

## 2026-12-23 · Daily work: same rows, drafts, quotes, glossary, names

**Status: decided** (owner approved the list of nine changes; section 7 step 7 and sections 8 and 9 follow).

- **Same original, same decision.** Only an identical original counts, not a similar one, so the offer is never a guess. It lies over the page: a table that moves after every edit makes the next click miss. In the owner's project 17,571 originals repeat, and 1,944 of them have different translations; those rows are listed but never chosen by themselves.
- **Rows with a waiting draft are not sent again.** The owner had 689 rows with paid drafts from Russian. With English chosen, the next run would have billed about 24,700 characters for the same rows. The DeepL page now leaves them out, unless a box is ticked. The command line is unchanged.
- **Drafts stay drafts.** A run still does not write into translations; "Take all drafts" does, in one undoable step, with the status Machine draft.
- **The estimate says how many rows fit** under the caps, counted with the same batches the run uses.
- **Keep-as-is** rows, placeholders and empty rows count as done everywhere. `n` is not recognised as a placeholder by itself (owner's choice).
- **Quotes.** Marks are paired first; a text whose marks do not pair is reported, never changed. The missing ones are restored only around a whole text or line, because inside a sentence nobody but the translator knows the place. In the owner's project 2,058 rows lost quotes, and 1,827 can be fixed safely.
- **Glossary editing** changes one line of `glossary.tsv` and keeps comments and other columns. If the file was changed outside the app, the change is refused and the list is read again.
- **Names.** Home, Translate, Global queue and QA became Project steps, Files, All rows, Errors and advice. "Lua scripts" left the navigation: the switch in Files does the same.

## 2026-12-23 · M9 step 4: install into the game; texts a script searches for

**Status: decided** (owner asked for both in the 0.4.0 release).

- **"Build and install…"** always builds first, so an old build is never installed. It asks, then copies the pack into the `data` folder of the game the original comes from.
- **Name.** A translation continued from the Workshop is installed as `<name>_test.pack`, because the published mod with the same file name may be installed too.
- **What it may write.** Only `export/*.pack` of the open project, only into `data`, never over a pack in the game's `manifest.txt`. Without that list nothing is written. A file that this project did not install is renamed to `<name>.pack.backup-<time>`, which the game does not load.
- **Not done:** turning the mod on in the launcher. Its list belongs to the launcher.
- **`script-text`.** `string.find` and `string.match` on text read from the screen are followed to the texts they search for. A table with the game's ids as keys is linked to the row with that id, the on-screen name if there are several; other texts to game texts that start with them. In the owner's project all linked rows match (184 region names, 47 crusade texts, the spy action).
- **Searched texts are always listed for translation,** also when no script shows them. A project made from nothing used to leave them out, so the script searched for the English words.
- **Not covered:** words a script replaces in a text (`number`, `faction1`). `number` is also an ordinary word, so a check would mostly be wrong.

## 2026-12-23 · "Reviewed" accepts warnings, not errors

**Status: decided** (owner's choice between this and keeping the two apart).

- **Why:** a person who marks a row reviewed has read it, so accepting each piece of advice as well was double work. A damaged code is easy to miss while reading, so errors still need their own accept.
- **Everywhere a row becomes reviewed by hand:** the editor, the status cell, the row menu, the Reviewed button, Accept in the diff view and Accept all shown. An import with status "reviewed" does not accept anything, because nobody read those rows.
- **Several rows at once** ask first, with the number of warnings, of language mistakes among them, and of rows whose errors stay.
- **Rows reviewed earlier** keep showing their warnings; ticking them and pressing Reviewed accepts those too.

## 2026-12-23 · Only damaged codes block export

**Status: decided** (owner request: a wrong letter or a style mistake cannot break the file, so it must not stop the build).

- **Errors now:** `tag-broken` (open, closed twice or cut, unless the original is the same), `placeholder-count` (`%n`, `%d`, `||`) and `placeholder-order`. How the game treats these cases was not tested; they block to be safe, and can be accepted.
- **Warnings now:** other colour, other link or a pair left out (`markup-count`, `markup-order`), the sign in `%+n`, forbidden words, Russian and mixed letters, an empty target.
- **Language mistakes** (`language: true` on a rule) have their own filter and come first among the warnings, or a few dozen of them would be lost among thousands of typography notes.
- **`<Empty>`, `<TAB>`, `<Esc>`** are the only `<...>` in MK1212 and are text. Only their brackets are codes now, so the word can be translated, replaced and sent to DeepL. Known HTML tags, `</...>` and `<color=...>` stay whole.
- **Accepted findings hold.** Flags made with the older single markup rule also cover the new rules, while the row's codes stay the same.
- **The Export page** says how many warnings are left, next to the button, and does not stop.

## 2026-12-22 · Findings show their place; the dash rule follows the original

**Status: decided** (owner request).

- **Dash.** The rule speaks only when the original has a long dash (– — ―, not a range of numbers). On MK1212 it gave 4,857 warnings, 3,357 of them on rows whose original has no dash at all.
- **Marks.** `issueMarks` in core gives the ranges. Codes of both texts are lined up in order, so the pair that is really missing is marked. Findings without a place (length, glossary, same as the original) have no marks; accepted findings are not marked.
- **In the editor's text box** the marks lie under the box, because a text box cannot colour its own text.
- **Changes of the original** are shown in the editor from `prevSource`. For text taken from a published mod the old original is unknown, so only markup differences can be shown.

## 2026-12-22 · M9: scripts list only what the player sees

**Status: decided** (owner request after a test in the game; changes the `lua` row of SPEC §5).

- **What went wrong in the game.** The population panel was empty. `mechanics_population_ui.lua` runs only if `GetStateText() == "Population of"`, and that game text is translated ("Населення м."). Comparisons were never rows, so the built script kept the English one and did nothing. The published mod had the comparison translated by hand.
- **Comparisons with the screen follow the game text by themselves.** On build and export the literal becomes the translation of the row with the same original text (the most used one, if there are several). It is listed only when no row of the project has that text. Checked in the pack built from a new project: all four comparisons hold the translated text. Not yet checked in the game.
- **Only strings that reach the screen are listed.** `luaflow.ts` follows strings to `SetStateText` and `SetTooltipText` through variables, table fields, `..`, arguments, results, loops and modules, over all scripts together. A mod without such calls is listed in full, because there is nothing to judge by. Measured on MK1212: of 12,820 strings that a published Russian or Ukrainian translation had changed, 12,594 are found to be shown; the other 226 are never used by a script, only logged, or used as code. Strings without a translation: 833 before, 215 now.
- **Strings the code decides by are protected** (121): compared with a string of the code, or used to look up a key. Example: `POPE_LIST[1].id = "Innocentius III"` is taken apart to count popes, so translating it breaks the numbering. These are written as in the original even if the published translation changed them.
- **No translated work is dropped:** a string that is not shown but has a translation stays listed.
- **Pairing by code, not by number.** `Check#4` or `LIST[3]` in a script made from another version is lined up by the code around the string and its colour codes; what cannot be told apart is left empty. It replaces the pairing by counts (`alignToSource`) and is used for references, the base and source updates. All order keys of the Russian mod are paired; six of the Ukrainian one are left out.
- **References.** A script's key counts only in that script: `main#1` of one file used to show up as the reference of another. A reference equal to the original is not shown.
- **Row numbers did not change,** so stored work keeps its keys. Text that used to be missed ("Faction", "County/Duchy", "[[/rgba]]\\n\\nEffects:") is numbered apart (`Check+#1`).
- **All scripts of the original are copied to `sources/`,** also those without text, because they may be the ones that show it.
- **Work from another project folder.** "Take translations from another project" on the Game mods page takes edited, accepted and machine rows, inherited rows where the new project has none, and the DeepL cache. A changed original goes to review.

## 2026-12-22 · M9 step 3: a "Game mods" page with three steps

**Status: decided** (owner feedback: the roles were unclear, submods got in through the suggestion, and Export was the wrong place). Replaces the role list and the name-based suggestion of the entry below.

- **Own page, right under Home.** Choosing mods is the start of the work; Export keeps only "Build mod". The new-project form uses the same three steps.
- **One question per step:** 1 Original, 2 Translation you continue (one, or none), 3 References. A mod chosen in one step is not offered in the others, and mods that look like a translation are not offered as an original. One that is chosen anyway gets a warning.
- **Grouping.** Three words that start the titles of two or more mods name a group; the initials count too (MK1212). A main part holds at least 25 % of the text files of the group's largest pack and is not called a submod. The rest are add-ons, folded away. Translations are known by words in the title or file name. These are hints for sorting only.
- **Suggestions compare files, never names:** they name originals whose text the chosen translation holds.
- **References of an existing project** can come from an installed mod. The project's reference of that language is used and its text replaced (the page says so first); a new language is added to `languages.reference`.
- **Changing the choice** does not remove files by itself. Source files from none of the chosen mods are counted, and "Keep only the chosen mods" takes them out as a source update does, so their translations go to `work/_obsolete/`.
- **Checked on a copy of the owner's project** in which the Russian mod had been imported as an original: 123,820 stray rows removed, 92,956 of 92,956 translations unchanged.

## 2026-12-22 · M9 step 3: choosing installed mods from a list

**Status: decided** (owner request: a translator should not need to know where pack files are).

- **Everything comes from files on the computer, no network.** Games: Steam's `appmanifest_*.acf` whose `data` folder holds packs. Mods: the Workshop folder and the game's `data` folder. Update dates: `appworkshop_<id>.acf`, which also tells when a newer version is not downloaded yet. Titles: the game launcher's `*-moddata.dat`; the file name when it does not know a mod.
- **Hidden by default:** packs without text and the game's own packs. The owner's mod needs only its own two packs: they cover 209 of the 218 text files of the published translation; the other nine are kept as they are.
- **Suggestions.** With a translation or reference chosen, the app suggests the mods that hold the files it translates (at least 5 % each); otherwise mods whose title starts with the same three words. Nothing is chosen without a click.
- **Load order** is worked out, not asked: the game's packs first, then by name, since the game lets the pack whose name sorts first win.
- **Updates.** `.cache/state.json` remembers the update date of each pack the project took. A newer installed one is shown on Home and at "Build mod"; "Take the installed version" is the ordinary §10 update with the packs as the new source, and replaces the references that `packs.references` names.
- **A new project from a published translation cannot tell which English lines changed before it was made**, because Steam keeps only the newest version. Measured on the owner's mod: 955 rows fewer than in the existing project, which has the older English. The form says so and points to the existing project.
- **Not supported:** encrypted packs and the PFH5 format of later games; they are listed as unreadable.

## 2026-12-22 · M9 step 2: "Build mod" for an existing project

**Status: decided** (within SPEC §4 "Mods"; places are written as `data:<game folder>/<pack>` and `workshop:<item id>/<pack>`).

- **Connecting never changes what is there.** Missing source files are added and filled by the ordinary first import (so rows whose English changed since the base's version go to review). Files that differ from the installed mod are only counted: that is a source update. All packs are read before anything is written.
- **Kept files.** Everything in the old mod without a source file in the project goes to `pack/`, also loc tables without an English original. Files already in `pack/` are not overwritten.
- **Left out of the build:** files without a translated row (the original's own file is then used), and source files without rows are not added to the project.
- **Line breaks.** A lone `\n` in a translated row becomes a real line break unless the source row has one too.
- **QA errors block the build**, as they block the export. The owner's published mod brings 92; they can be fixed, or accepted for the whole selection.
- **Shell.** Two read-only commands (`pack_size`, `pack_read`), only for `.pack` files, found through Steam's registry key and `libraryfolders.vdf`. `winreg` was already a dependency of Tauri.
- **Checked on a copy of the owner's project** with `local_en`, `1212compbuild_v2` and `1-1212scripts`: 153 files and 81,583 rows added, 79,532 rows filled, 695 for review; 176 of 176 existing work files unchanged; map, fonts and the other kept files byte-identical in the built pack; 905 old rows dropped, all without a key in the current English. RPFM lists the built pack. Not tried in the game yet.

## 2026-12-22 · M9 step 1: packs in, pack out

**Status: decided** (owner's request and design approval; SPEC §1, §4, §5 and §11 changed).

- **Why.** The translator should pick mods, not files. MK1212 keeps its English in two packs; the owner's project had only the 19 tables of `1-1212scripts.pack`, not the 162 of `1212compbuild_v2.pack`, so 169 Ukrainian tables had no source and were left out of the export.
- **Measured** (text tables only, published Ukrainian mod against the installed MK1212): 77,700 rows up to date, 181 with changed English, 2,973 without Ukrainian, about 900 no longer used.
- **No RPFM dependency.** Both formats are small and are read and written in core. RPFM is used only as an independent check during development.
- **Keep everything else.** The owner's mod holds a hand-made map image and fonts taken from the Russian translation. All files the app does not translate are kept in `pack/`. A mod made from scratch holds only translated files.
- **Line breaks.** RPFM writes a line break in TSV as two backslashes and `n`. The app keeps that form, so source hashes of existing projects do not change. One backslash and `n`, which the app's editor writes for a new line, stays literal in RPFM; three rows of the published mod have this fault. The build (step 2) turns both into a line break.
- **Order.** All 17 plain packs of the game and 64 of the 71 mod packs of this format are sorted by lower-case path; built packs are too.
- **Checked.** Five installed packs (the game's English, the MK1212 scripts, the Russian mod and both Ukrainian mods) are rebuilt byte for byte, with every loc table taken through TSV and back (`pack.corpus.test.ts`, skipped where the game is not installed). RPFM 4.7.4 lists all files of an updated and a from-scratch pack built by core, and extracts the same TSV. Not tried in the game yet.

## 2026-12-22 · After M8: accepted QA findings, Reviewed button, DeepL in the editor

**Status: decided** (owner's request; SPEC §8 and §9 changed, §3 to §5 unchanged).

- **False error, `Left%-click`.** The markup pattern read `%-c` as a format code. In the owner's files `%-` only occurs before a word (`Left%-click`, `25%-of`), where it is an escaped hyphen. `%-X` now counts as a code only when no letter follows.
- **Line breaks are a warning.** A different number of `\n` was a markup error and blocked export. It cannot break the game's codes, so it is its own rule, `line-breaks`, severity warning. The owner's credits row (75 breaks against 71) does miss three names and joins two lines, so the finding is worth showing.
- **Accepted findings** are stored as `qa-ok:<rule>:<hash>` in the existing `flags` column. §4 says QA flags are not stored: results still are not; this is the user's decision, like `keep-as-is`, and cannot be recomputed. App versions up to 0.3.0 drop the flag when they save the file.
- **Reviewed button** replaces "Accept selected", which did the same but only for rows in review. No confirmation: it is one undo step.
- **DeepL in the editor** works on any row, translated or not, because it only fills the text box. The result is typed in as one step, so Ctrl+Z in the box restores the old text. "Text in the box" sends no source language; the cache keys such texts under `auto`.

## 2026-12-16 · M8: UI polish, editing, translate helpers, updates

**Status: decided** (within §7, §8 and §10; SPEC §8 gained "Editing, help and upkeep"; §3 to §5 unchanged).

- **One tooltip.** `tooltip.tsx` replaces the CSS popups and AG Grid's tooltips. Placement is pure (`logic/placement.ts`, tested): below, above, right, left, then clamped. `Tip quiet` keeps the help text for screen readers (and for the no-literal-strings test) but shows no popup, so obvious controls lose the popup without losing their description.
- **Item 9, the Quality badge showed nothing in the app.** In Chromium AG Grid's own tooltip appeared but was placed past the right window edge; the WebView2 window clipped it entirely. The shared tooltip, placed by our code and clamped to the window, replaces it; the content (rule, severity, explanation, fix) is unchanged. Checked in the browser preview; the packaged-app check is left to the owner.
- **Item 8, ru_origin column missing for mkscript_ancillaries.** There is no auto-hide code: the owner's local storage had `columns.translate = ["ref:ru_origin"]`, a column hidden by hand earlier. `refs/ru_origin` holds only `text/localisation.loc.tsv` with vanilla keys, so mod files have 0 matches there. Fix: the Columns button says how many columns are hidden, and coverage is shown per file and per project with a note for 0.
- **Item 14, "Мекканський шарифат" in the ru column.** Data, not the app. `refs/ru` has «Мекканский шарифат» (Lua `mk1212_localisation_lists.lua` lines 277, 578 to 580, and `localisation.loc.tsv`); the base uk has «Мекканський шаріфат». The Global queue shows ru and base uk side by side for all 7 rows; the string «Мекканський шарифат» occurs nowhere in the project. The Russian and Ukrainian spellings differ by two letters.
- **One undo list.** All translation changes go through `changeRows` in the store (kinds edit, status, paste, fix, draft, reset, accept, keep, suggestion, mt). AG Grid's own cell undo is off. Ctrl+Z is ignored while typing in a field. Undo is per session; it is cleared by a reload, import or update.
- **Editor cancels by default.** Any end of editing other than Save or Enter keeps the old text (click outside, Esc, switching files). The popup re-clamps itself to the window on open and on resize.
- **DeepL for chosen rows.** `DeeplRunOptions.rows` (core, tested) plans exactly the chosen rows, including rows the TM could fill, because the user asked for those. Confirmation above 200 billable characters or for more than one row.
- **Cell range without AG Grid Enterprise.** A custom range (drag or Shift+click) painted with a cell class; copy uses the grid's formatted values.
- **Checklist never-green traps.** Autoprepare with nothing to fill records its run; review is done when nothing waits and nothing is left to fill; sources, base, autoprepare, review and export can be marked done or skipped by hand. Translate and QA stay strictly computed. Old `prepared.at` / `exported.at` local-storage values are moved into `.cache/state.json` on first open.
- **Reset project** lists only files under `.cache/` and `work/`, never anything matched by the protected list (tested); empty folders stay. The project name is the `game` field shown in the header.
- **Updates.** Tauri updater with a free minisign key (no certificate, no paid service). The private key lives outside the repo (`%USERPROFILE%\.tauri\translation-workbench-updater.key`, made on 2026-12-16); CI reads it from the `TAURI_SIGNING_PRIVATE_KEY` secret and builds update artifacts only there (`--config createUpdaterArtifacts`), so local builds need no key. Fallback: a Rust command asks the GitHub API for the newest release and the app opens its page. `releases/latest` ignores drafts, so updates appear once a release is published. Window size and position use `tauri-plugin-window-state`.
- **Not done:** tooltips inside the Find and replace and DeepL panels keep their M3b wording; the translate helper was not run against DeepL (no paid call was made); the update install path cannot be tried until a signed release exists.

## 2026-12-16 · M7 follow-up: base step, and projects without the older original

**Status: decided** (within §8 and §10).

- **Base step never done.** The checklist counted every file with no translated row as waiting for the first import. In a real project that is 76 empty Lua files and 29 Lua scripts the base has no file for, so the step stayed "needs attention" forever. It now counts only files with rows where the base has text (`filesBaseCanFill`, tested); the First import button uses the same count.
- **Shifted Lua rows in a project made with "New project".** The form had the older-original field, but only after choosing the base folder, with no word on why it matters; the owner's project was created without it. Without `versions` and `made_from`, the first import (run with the older app) copied 16 base rows by position into the wrong Lua rows, and the references stayed unpaired.
  - Owner's project repaired with the owner's OK: `versions/2025-08` copied from `data/`, `made_from: 2025-08` set, the 16 rows set to needs-review with a note. Backup in `mk1212-backup-2026-12-16`.
  - The form now explains the field (Lua lines are paired by order), shows a note while a base is chosen without the older original, and the version label defaults to `older`.
  - The load report warns when Lua rows could not be paired and the project has no older original, and says how to add it.
- **Lua: names in tables passed to functions are no longer text.** `find_uicomponent_by_table(root, {"sp_grand_campaign", "docker", "maps"})` gave rows `docker`, `maps`; translating them breaks the script. A string in a table with no name (a call argument, a local list) is now judged like code: one lowercase word is a name. Tables assigned to a named variable (`POP_CLASSES = {"noble"}`) keep their lowercase words as text. On the owner's mod this removes 66 rows, all internal names (UI elements `events`, `layout`, `docker`; states `loyal`, `timid`; agent types `priest`), and renumbers 24 order-keyed rows in 15 functions. The owner's work files were re-keyed once by text (one translated row moved, 13 rows for names dropped); other projects see renumbered rows as changed source in the review queue, never silently.
- **Still open:** Russian Lua files from a different version with the same number of lines per function (`mechanics_population_lists` `main#2`) cannot be detected.

## 2026-12-16 · M7 items 1 to 8: navigation and layout

**Status: decided** (within §8; SPEC §8 gained the subsection "Navigation and layout"; §3 to §5 unchanged).

- **Item 1, menu bar.** Commands are defined once (`Command` in `MenuBar.tsx`) and drive both the menus and the global shortcuts, so a menu entry and its shortcut cannot drift apart. Shortcuts are ignored while a modal dialog is open. The toolbar keeps QA, Find and replace, DeepL and Export.
- **Item 2, Global queue lost the reference columns. Root cause:** `QueuePanel` had its own hard-coded column list (file, key, source, target, status), written before references and bases existed, so it never showed them. **Fix:** one column builder (`useUnitColumns` in `columns.tsx`) for the Translate grid, the queue and the QA view. Hidden columns are stored per project and per view in local storage (`tw.p:<project>:columns.<view>`); the old global `tw.hiddenColumns` is read once as the Translate view's default.
- **Item 3, file list.** The default filter is Needs work: untranslated rows (except skipped and keep-as-is), rows to review, machine drafts, QA findings or flags. Files with no rows are hidden unless All files and Show empty are both on, so the default view never shows 0/0.
- **Item 4, checklist.** States are computed from the loaded project and QA, plus two stored dates (`prepared.at`, `exported.at`) and the last edit time; nothing new goes into the work files. The base step is "needs attention" when files were added after the first import (the Lua scripts in the test project).
- **Item 5, navigation.** History holds up to 100 places (view plus filter); changing only the filter of the current view replaces the entry rather than adding one.
- **Item 6, QA.** A custom AG Grid tooltip on the QA cell shows rule name, severity, message, explanation and the safe fix text. The QA view uses the shared columns, so references are visible.
- **Item 7, safe fixes.** Core `qafix.ts` (pure, tested): a fix is offered only if, after applying it, markup is identical, the rule passes and no other rule newly fails. Fixable rules: space-leading, space-trailing, space-double (only if the source has no double spaces), ellipsis, dash, apostrophe, forbidden (only the exact listed form with a single replacement, case kept) and uk.mixed-script (only when every Latin letter has a Cyrillic twin). Not fixable, so no menu entry: markup, empty, same-as-source, length, glossary, quotes, uk.russian-letters. Fixed rows become `edited`. A row that changed after the preview is skipped. Undo restores target, status, origin and flags of every row of the last fix.
- **Item 8, ".loc.tsv files missing". Root cause:** the file list is sorted by path, and the 156 Lua files under `campaigns/` and `lua_scripts/` sort before every `text/…` table, many of them 0/0. The text tables were loaded but pushed far down the list. **Fix:** the Text tables | Lua scripts switch with counts, Text tables chosen by default, empty files hidden; covered by `test/files.test.ts`.

- **Alt+Down / Alt+Up** (§8 Keyboard): next or previous row with a QA finding or a flag other than keep-as-is, in the grid's current order, wrapping round (`nextMatch`, `rowFlagged` in `logic/files.ts`, tested). Also in Check → Next/Previous flagged row.
- **Lua scripts in the left navigation:** an entry of its own that opens Translate with the Lua file list; Translate opens the text tables. Not a separate view with its own code: the file list and grid are the same.

**Not done in M7:**

- The Glossary view is read only; the glossary is edited in `glossary.tsv`.
- The `ChangeCampaignMenu` false pairing from item 0 stays open.

## 2026-12-15 · M7 item 0: Russian Lua text unrelated to the English

**Finding: (a) and (b) together, not (c).**

- **(b) is true:** the mod's Russian Lua in `refs/ru` was made from the **older** English, not from the current `sources/en`. In the files where they differ, the Russian scopes line up with `versions/2025-08`, not with the current source. The Ukrainian base was made from the same older version (`made_from: 2025-08`).
- **(a) is true because of (b):**
  - strings in Lua code are keyed by their function and order (`Add_Pope_Favour_Listeners#6`; decided in M6);
  - references and the base column were joined to the source **by plain key**, with no check that the order still means the same line;
  - when the new English added lines to a function, every later `#n` pointed at another line.

  First import already had a guard (`misaligned`), so the Ukrainian **target** stayed right. The **reference column** (and the base column) did not.
- **(c) is false:** where the order lines up, the Russian is a translation of the same English line.

**Measured on the real data:**

| What | Count |
| --- | --- |
| Lua files in `sources/en` | 156 |
| Russian Lua files in `refs/ru` | 63: 53 with an English file, 10 Russian-only (story_baghdad, story_conclave and others; never shown) |
| Russian rows sharing a key with the English | 12,683, of which 12,471 keyed by table path (stable) and 217 by order |
| Shifted rows | 16, in 3 files |

The shifted files:
- `mechanics_pope_favour.lua`: the scope `Add_Pope_Favour_Listeners` holds 9 strings in English now, 7 in 2025-08, and 7 in Russian and Ukrainian;
- `mechanics_pope_ui.lua`;
- `frontend_scripted.lua`.

Example before the fix, key `Add_Pope_Favour_Listeners#6`:
- the English row was "(X) - There is a Pope (the Apostolic See is vacant).";
- the Russian column showed "Результат: Получение …", which is the Russian for the **8th** line, "Effects: Recieve …".

**Fix** (`packages/core/src/align.ts`, used by `loadProject` for references and the base column):

1. Where a scope holds the same number of order keys in both files, the rows are joined by key, as before.
2. Where it does not, the app looks for an older version of the same file (`versions:` in `project.yaml`) whose scope holds as many lines as the other file. Row #i of the other file then goes to the current English line whose text equals line #i of that older English, each line used once, in order.
3. A row that can't be placed that way is left **empty and counted**, never shifted. The load report shows: "Lua lines in code whose order had shifted: paired by the older English: n, left empty: n".
- Order-keyed helpers moved from `update.ts` to `align.ts` and are shared, so first import and the columns use one rule.

**Result on the real data:**
- 9 Russian and 9 Ukrainian rows re-paired, and 8 of each left empty;
- in the example, #8 "Effects" now shows "Результат…", and the new lines #6 and #7 show no reference;
- the owner's translations (work files) are untouched, because the fix only changes what is loaded into the reference and base columns.

**Tests:** `test/align.test.ts` has 5 regression tests:
- shifted order paired by the older English;
- no older English → left out, never shifted;
- equal counts → by key;
- a repeated line is paired once per occurrence;
- an English line changed since the older version → left out.

**Found on the way, not fixed:** in `frontend_scripted.lua`, `ChangeCampaignMenu` has English rows "docker", "maps", "frame" and "hbar". These are UI component names passed as arguments, which the Lua text rules take for text. They export unchanged when untranslated. A later fix of the Lua text rules is open.

---

## 2026-12-15 · The DeepL key in Settings

- **At the owner's request, so users edit no files:** the DeepL key is entered in **Settings → DeepL key**. The section is there on the start screen too, so a key can be added before any project is open.
- **Storage:** the key is kept in the **system keychain** through the `keyring` crate (v3; Windows Credential Manager, macOS Keychain, Secret Service). It is stored under service `io.github.mshdevtech.translationworkbench` and user `deepl-api-key`. It is never kept in a project file, so it cannot be committed.
- **Where the key comes from,** in order: the `DEEPL_API_KEY` environment variable, then the keychain, then `.env` in the project folder. Settings says which one is used.
- **The page never receives the key:**
  - Rust commands `deepl_key_status`, `deepl_key_save` and `deepl_key_clear`; the status gives the source and only the last 4 characters;
  - **Save key** refuses an empty key or one with spaces;
  - after saving, the app checks the key with DeepL's free `/v2/usage` and shows the characters left this month, or DeepL's own refusal;
  - **Check key** repeats that check; **Remove key** deletes the keychain entry.
- **Dev twin:** `/__tw/deepl-key` keeps a saved key in memory only.
- **Checked:**
  - in the preview: a bad key was refused with DeepL's 403 message, and removing it fell back to the `.env` key;
  - against the real Windows Credential Manager: the ignored test `keychain_round_trip` writes, reads and deletes a throwaway entry, and passes. Run it with `cargo test -- --ignored keychain_round_trip`.
- **Text:** the README's DeepL section and the comment in a new `project.yaml` now point to Settings. `.env` still works.

---

## 2026-12-15 · Installer and releases

- **At the owner's request, so non-technical users need no command line:** the app is shipped as a Windows installer.
- **Local build** (`tauri build`, about a minute after the first build) makes two installers:
  - `Translation Workbench_0.1.0_x64-setup.exe` (NSIS, 3.2 MB), the one to give users;
  - `…_en-US.msi` (4.5 MB).

  The app runs in its own window through WebView2, which is part of Windows; no browser opens.
- **Release workflow** (`.github/workflows/release.yml`). On a version tag `v*`, or run by hand, it builds on `windows-latest` with tauri-action and attaches the installers to a **draft** release. The owner checks the draft and publishes it. The tag must match `version` in `tauri.conf.json`.
- **The installer is not signed.** Windows SmartScreen shows "Windows protected your PC" on the first run (More info → Run anyway). The release notes and the README say so. Signing needs a code-signing certificate, which is an owner decision with a yearly cost; open.

---

## 2026-12-15 · New project from the start screen (§8 setup)

- **At the owner's request:** creating a project no longer needs hand-made folders. The owner chose that the app copies the game text in, and that language codes are typed, with no guessing.
- **"New project…"** on the start screen opens a form. Only the first four fields are required:
  - the project folder;
  - the project name, filled in from the folder name;
  - the original language code and the original game text folder;
  - the translation language code.

  Optional: any number of references (name, language, folder), an existing translation, the older original it was made from with a version label, and the empty policy.
- **The order of the work:**
  1. Everything that can be checked is checked before the folder is made: the form's fields as codes (`newProject.*`), and the original folder (it must be readable and hold `.loc` or Lua files).
  2. The project folder must be **new or empty**. Rust's `create_project` and the dev server refuse a folder that holds files, so nothing is overwritten.
  3. Only files an adapter reads (`.loc.tsv`, `.lua`) are copied, keeping their paths, into `sources/<lang>`, `refs/<id>`, `bases/<target>` and `versions/<label>/sources/<lang>`. A mod extract's models and textures stay out.
  4. **Folders are detected:** each top folder gets the adapter of its files, and a folder that mixes formats is split one level deeper.
  5. The app writes `project.yaml` (with short comments, the version and base when given, and the default DeepL caps), `.gitignore` (`.cache/`, `.env`), `.gitattributes` (from the example) and `glossary.tsv` (header only). Then the project opens.
- **Checked in the app**, on the real data, read only:
  - the new project held 352 source files, 64 reference files, 241 base files and 341 version files: 66 MB of the 236 MB;
  - `project.yaml` read back as written, with the folders `campaigns` and `lua_scripts` (lua) and `text` (tw-loc-tsv);
  - First import then gave **93,463 of 96,938 lines translated** (`.loc` and Lua), with 130 changed and 529 renamed lines in review.
- **In the browser preview** there is no folder dialog, so paths are typed. In the desktop app, each folder field also has **Choose…**.
- **The literal-text check judges a template piece by piece,** so a path such as `` `versions/${id}/sources` `` is not taken for a phrase.

---

## 2026-12-15 · M6 part 1: the `lua` adapter

### Owner decisions (asked before the adapter was written; §5 changed with the owner's OK)

- **Which strings are rows: text-like strings anywhere.** That means:
  - table values and list items;
  - values assigned to a table field (`a.b = "…"`);
  - in code: a variable's value, a `..` piece, a return value, and a function argument containing spaces.

  It never covers table keys, indexes, comparisons, or code names (`mk_fact_x`, `FactionTurnStart`, paths).
  - **Why:** the owner's translator also translated about 130 strings in plain code, such as decision conditions and UI labels. Table assignments alone, as the spec first said, would have left them in English.
  - **Measured on the 47 Lua files where the English and Ukrainian strings line up:** 99.8% of what the translator changed is picked up, and 0.4% of the picked strings are not text (pack names, for example). Untranslated, those export unchanged.
- **Keys of strings in code:** the enclosing named function and the order there (`Byzantium_Reconquest_Check#4`; `main` for top-level code). Anonymous functions count in the function around them.
  - If the English text changes, the row goes to review with the old and new text.
  - Table values are keyed by their path (`REGIONS_NAMES_LOCALISATION.att_reg_x`, `achievement.name`, `LIST[3]`). A repeated path gets `#2`.
- **One lowercase word is text only as a table value or list item** ("noble", "peasant", "war"), never in code. It also must be a real word: letters only, at least 3.
  - **Found on the real files:** without the last condition, `lua_scripts/change_capital_binaries.lua` and `slots_binaries.lua` gave 24,000 rows of hex bytes (`"4d"`, `"ff"`). With it, the English source has **13,699 Lua rows**.

### Implementation and results

- **Parser:** luaparse 0.3.1 (MIT), run in its **Lua 5.2 mode**. Its Lua 5.1 mode rejects `break;`, which Lua 5.1 accepts and 22 of the mod's files use.
  - The file is read one character per byte, so parser positions are byte offsets.
  - Escapes that Lua 5.2 refuses are blanked for the parser only, same length. This lets a file like the Ukrainian `frontend_mp_campaign.lua` load: it has `\п`, a Cyrillic letter typed for `\n`, and QA reports it.
- **Row text** is the string's content as written, escapes included. So `\n` and `[[rgba:…]]` read exactly as in `.loc` files, and QA works the same way.
- **Writing back** replaces only the bytes inside a changed string. A quote that would end the string is escaped. A line break, a tab, or the closing bracket of a long string is refused.
  - Strings that already contain a real line break or tab are not rows, because a work file cannot store them.
- **Round trip:** all **425 Lua files** under `data/` (sources, references, base, version) are written back byte for byte (`lua-roundtrip.corpus.test.ts`). 12 unit tests cover the rules above.
- **First import for files added later.** `firstImport` now fills only files with nothing yet: no translated row, no note or flag, no obsolete row. On a new project that is every file, as before. Once a project has translations, it is the files added since, such as the Lua folders; files already worked on stay byte for byte, which is tested. The **First import…** button shows whenever such files exist.
- **Guard against wrong pairing.** In a few files the translator worked on different code than `versions/2025-08` (for example `mechanics_pope_favour.lua`: 421 strings in English, 238 in Ukrainian). An order-based key (`Check#4`) is imported only when its function holds the same number of such keys in the base as in the version. Otherwise those rows stay untranslated and are counted ("not paired").
- **On a copy of the real project, with the Lua folders added:**
  - **Import:** the first import brought in **12,660 Lua translations**. 3 are in review because their English changed since 2025-08, 9 were not paired, and 1,594 Lua strings have no translation yet. The `.loc` work files were byte-identical afterwards.
  - **Export:** all 156 Lua files export as valid Lua, with the same keys read back.
  - **QA found real mistakes in the Lua translation:** "Александr" twice, Russian "ы" in `kingdom_poland.lua`, the `\п` line breaks, and lines whose colour markup differs from the English.
  - **Known false alarm:** `"Left%-click"`, where `%-` is a Lua pattern escape, is read as a `%-c` placeholder.
- **To use it in a project:** add `{ path: campaigns, adapter: lua }` and `{ path: lua_scripts, adapter: lua }` under `folders:` in `project.yaml`, then run **First import…**.

---

## 2026-12-14 · README and the in-app guide for new users

- **At the owner's request, so that non-technical users can start:**
  - a short README, covering how to start the app, open a project, translate step by step, the DeepL key, and a short section for developers;
  - a "Getting started" guide in the app, in English and Ukrainian.
- **The guide** opens from a **Help** button on the start screen and in the project header. It opens by itself once, the first time a project is opened on a machine (`localStorage` `tw.guideSeen`).
  - It covers 8 plain steps: open, pick a file, translate, reuse for free, DeepL drafts, check, review, export.
  - It also shows what each status label means, reusing the status help texts, and a few handy keys.
  - Esc or Close closes it. All its text is in the catalogs, and the catalog tests cover its keys.
- **The DeepL key in the project folder must stay out of Git.** The desktop app reads it from `.env` in the project folder, so `examples/mk1212/.gitignore` now also excludes `.env`.
- **The owner put a new mod version into `data/sources` and `data/refs` by hand** (2026-12-14, about 21:43). The update flow did not run, but loading handles it:
  - 913 new rows (82,326 → 83,239) are untranslated;
  - 11 translated rows whose source changed went to review (`source-changed`, without the previous text);
  - 26 work rows whose keys left the source are kept as obsolete.

  The M2b acceptance counts (116 changed, 5 whitespace-only, …) belong to the previous source. Those two checks now run only when `sources/` has the 82,326 rows they were measured on, and are skipped with a note otherwise; the rest of the M2b file runs on any version.
- **The literal-text check now skips `t(...)` calls.** A translation key built with a template, such as `` t(`guide.step.${s}.title`) ``, is not interface text.

---

## 2026-12-14 · M5 DeepL: results and decisions

### Owner decisions for M5 (asked before building)

- **Caps:** 20,000 per run, 50,000 per day, 450,000 per project. Written into `data/project.yaml` under `deepl:` (`caps`), and also the app's defaults.
- **Default input language:** the Russian reference (`deepl.input: ru` in `data/project.yaml`). Rows without a Russian text fall back to the English source; this is an option per run. The app's own default is `source`, which suits any project.
- **DeepL glossary:** the existing "Default glossary" (ru→uk, 6 entries) is used **read-only**. `glossary.tsv` is English→Ukrainian, so it has nothing to sync into a ru→uk glossary, and §4 is not changed.
- **Paid calls:** I asked before the first paid call. Everything was built and tested against a fake DeepL first.

### Acceptance (§11): on the real project, ru→uk, with the Default glossary

| Check | Estimated | Billed (`billed_characters`) | `/v2/usage` change |
| --- | ---: | ---: | ---: |
| 100-row sample (95 distinct texts) | 2,746 | 2,746 | +2,746 |
| Full run with the cap per run lowered to 2,000 | 1,481 | 1,481 | +1,481 |
| Repeat over the 151 rows already translated | 0 | 0 | 0 |

- **The estimate equals the billed characters exactly** (difference 0) on 145 texts: trimmed masked text minus tag characters, per part between `||`.
- **A cap stops a run.** The capped run sent one batch of 50 texts (1,481 characters) and stopped before the batch that would cross 2,000: `stopped: cap-run`, with 483 texts left for a later run.
- **A repeated run costs nothing.** 145 texts were served from the cache, 0 were sent, and `/v2/usage` did not change.
- **Total spend for M5: 4,227 characters.** The account stands at 4,227 of 500,000.
- **Finding: `/v2/usage` lags behind a batch run.** Read right after the 100-row sample it showed 1,417; a few seconds later it showed 2,746. In M0, with single small requests, it looked immediate. The ledger therefore records DeepL's per-text `billed_characters` (as decided in M0), and `/v2/usage` is used only for the credit display and the account limit.
- **Finding: QA catches DeepL's own mistakes.** If all 113 drafts were accepted, QA would report 4 length warnings and 1 error: DeepL returned "Шведські хirdmanny" for "Шведские хирдманны", with Latin letters in a Cyrillic word.
- **Browser check** (a copy of the project, with the real cache):
  - the dry run in English and Ukrainian, from the source and from Russian with the glossary;
  - the sample confirmation, cancelled with nothing sent;
  - the DeepL draft column and the "DeepL draft waiting" filter (140 rows);
  - Ctrl+Enter took a draft, saved as `mt` / `deepl` in the work file;
  - "Accept drafts" for 2 ticked rows, with confirmation;
  - every control has its help popup.
- **Tests:** 610 core tests (17 for DeepL, against a fake DeepL that simulates retries, quota and dropped spaces), 16 desktop tests and 7 Rust tests pass. Typecheck is clean and the build works.

### Decisions (within §7)

1. **Structure.** `packages/core/src/deepl.ts` is pure: scope, segments, the dry run, caps, the cache, the ledger, drafts and accepting them. All network goes through a `DeeplTransport`, with one protocol adapter (`deeplHttpTransport`) over a host request function:
   - the app: one Rust command, `deepl_request`, using `reqwest` with rustls;
   - the browser preview: the dev server's `/__tw/deepl`;
   - the CLI: `fetch`.

   **The key never reaches the webview.** It is read from `DEEPL_API_KEY`, else from `.env` in the project folder (the CLI and the dev server also look in the repository's `.env`). Only these paths are allowed, in Rust and in Node alike: `GET /v2/usage`, `GET /v2/languages?type=source|target`, `GET /v3/glossaries`, `GET /v3/glossaries/{id}/entries?...`, and `POST /v2/translate`.
2. **Scope (§7 step 1).**
   - Rows are `untranslated` and not skipped by autoprepare, in all files or the file open in the grid.
   - Rows with an exact TM match are left out and counted (free with Autoprepare).
   - There is **one request per distinct text**; rows with the same text share it.
3. **Sending (§7 step 5).**
   - Each part between `||` is sent separately.
   - Markup is masked as tags and sent with `tag_handling=xml`, so tags are not billed.
   - **Whitespace and tags at the ends are kept out of the request** and put back afterwards: whitespace is billed, and edge tags (a closing colour tag, a trailing `\n`) come back exactly in place.
   - Parts with no letters are not sent.
   - The space next to a tag that DeepL drops (M0 finding 2) is repaired from the source.
   - `context` is not used: one value per request would apply to all 50 texts of a batch.
4. **Caps (§7 step 4).**
   - The caps per run, per day (UTC) and per project are counted from the ledger's billed characters. The account limit comes from `/v2/usage`.
   - They are **checked before every batch of up to 50 texts.** A batch that would cross a cap is not sent, and the run stops with its reason.
   - The dry run shows which limit will stop a run, and roughly where.
   - 429 and 5xx are retried 3 times (after 1 s, 2 s and 4 s). 456 (quota) stops the run.
   - Each batch is cached as soon as it returns, so **a stopped run resumes for free.**
   - Every run needs a confirmation in the app. The CLI sends only with `--run`.
5. **Supported pairs** come from `/v2/languages`. A pair DeepL lacks is reported in the dry run, and the run is disabled (core refuses it as well).
6. **Cache (§7 step 6).**
   - `.cache/deepl/cache.jsonl` is keyed by a hash of provider, language pair, glossary version and text.
   - The glossary version is the glossary id plus a hash of its entries, so editing the glossary re-translates only the affected language.
   - **Drafts are rebuilt from the cache on every load** (`attachDrafts`, latest translation per text). So `mt.deepl` needs **no new work-file column, and §4 is not changed**. Drafts are local to the machine, because `.cache/` is git-ignored; accepted drafts are in the work files.
7. **Ledger (§7 step 8).** `.cache/deepl/ledger.jsonl` holds one line per run: kind, the language pairs actually sent, rows, sent and cached texts, estimated and billed characters, and the stop reason. The app shows the last 10.
8. **Drafts and accepting (§7 step 7, §8).**
   - Drafts go to `mt.deepl` only. Taking a draft sets the target, status `mt` and origin `deepl`. `mt` rows never enter the TM, which was already true.
   - Drafts can be taken three ways: Ctrl+Enter on the focused row (not while editing), the draft panel's "Take" button, or "Accept drafts" for ticked rows (with confirmation).
   - The "DeepL draft" column appears in files that have drafts, and the "DeepL draft waiting" filter lists rows with a draft to take.
9. **`deepl:` in project.yaml** (§4 lists it as "deepl caps"):
   - `caps: { run, day, project }`;
   - `input` (`source` or a reference id);
   - `fallback_to_source`;
   - `glossary` (`auto`: the one glossary for the pair, `none`, or a glossary name).

   Bad values are reported as config codes.
10. **CLI:** `tw deepl <project>` runs a dry run. The options are `--input`, `--no-fallback`, `--file`, `--sample <n>`, `--cap-run <n>` (lower for one call), `--run` and `--ledger`. The acceptance runs above used it.

### Ukrainian terms used in the new interface text (for the owner's review)

| English | Ukrainian |
| --- | --- |
| DeepL draft | Чернетка DeepL |
| Accept drafts | Прийняти чернетки |
| Take (Ctrl+Enter) | Взяти (Ctrl+Enter) |
| DeepL draft waiting (filter) | Є чернетка DeepL |
| Estimate (no cost) | Оцінка (безкоштовно) |
| Sample / Run | Зразок / Запустити |
| Credit left | Залишок кредиту |
| Cap per run / day / project | Ліміт на запуск / денний ліміт / ліміт проєкту |
| Ledger | Журнал витрат |
| Translate from | Перекладати з |

---

## 2026-12-14 · Find and replace writes all or nothing

- **Finding.** While fixing the 8 rows with Latin letters in Cyrillic words, a replacement with a real line break (instead of the literal `\n` of game text) reached `applyReplace`.
  - Its 5th touched work file failed to serialize, after 4 files had already been written and snapshotted. No log entry was written, so that partial replace could not be undone from the app.
  - The 4 files were restored from the snapshot, checked byte for byte against it, and the orphan snapshot was removed. `data/` matched its state before the run.
- **Decision (decided).**
  - `applyReplace` now serializes every touched work file before it writes anything.
  - If one fails (a tab or line break the work file cannot store), nothing changes on disk or in memory: the units it had already changed are put back, and the error is raised.
  - A regression test covers it; it fails on the old code.
- **Done at the owner's request,** on the real project, through the logged replace (undoable). There were 8 rows in 5 files:
  - three look-alike letters ("Cформований", "Волоc" ×2, "Cкандинавські");
  - a stray Latin "l" ("завоюванняl", from "territorial");
  - the female name "Alexandra", spelled "Александr" ×2, now "Олександра" as the project spells it elsewhere;
  - a broken line break (`\n\ nУ` → `\n\nУ`).
- **Result:** no "Latin letters in a Cyrillic word" errors are left. Rows with QA errors fell from 101 to 94: 86 markup count and 8 Russian "э".
- **Tests:** 593 core tests and 16 desktop tests pass.

---

## 2026-12-14 · M4 follow-up: allowed forms for forbidden words

- **Finding.** On the real project, the stem of the forbidden word "слідуючий" also caught "слідуючи" in 10 rows. "Слідуючи" is the adverbial participle of "слідувати", which is correct, so all 10 were false errors that blocked export.
- **Decision (decided).**
  - A forbidden word can list `allow`: forms the stem catches but that are correct words. They are never flagged; case and spacing are ignored.
  - It works in `style.yaml` (`{ word: utilize, use: use, allow: [utility] }`) and in packs.
  - The Ukrainian pack now allows "слідуючи" for "слідуючий". A row with both forms still gets the error for the wrong one.
- **Also done at the owner's request,** on the real project (`data/`, through the M2c replace, logged and undoable): "в залежності від" → "залежно від" in 21 rows of 5 files.
- **Result:** rows with QA errors fell from 132 to 101, with no forbidden-word errors left. What is left: 86 markup count (mostly lost `[[url:...]]` links), 8 Latin letters in Cyrillic words, 8 Russian "э".
- **Tests:** 592 core tests and 16 desktop tests pass.

---

## 2026-12-14 · M4 QA, glossary, Global queue: results and decisions

### Acceptance (§11)

- **Planted-error fixtures are all detected.**
  - `packages/core/test/fixtures/qa-planted.ts` is a small English project with one planted problem per row: markup count (`%n` turned into `%+n`, lost `[[...]]`, lost `\n`, lost `||`), markup order, empty target on a translated row, target equal to source, leading, trailing and double spaces, length, a forbidden word in an inflected form and as an exact phrase, a missing glossary term (one word and a phrase), quotes, dash, ellipsis and apostrophe. It also has clean rows: an inflected glossary target, matching markup, `PLACEHOLDER`, and an untranslated row.
  - `qa.test.ts` checks every row's exact list of rules.
  - `qa-uk.test.ts` plants the Ukrainian cases: Russian letters, Latin letters inside Cyrillic words, apostrophe forms, the six forbidden words in inflected forms, and the sample style.
- **Export is blocked on errors.** `exportProject` refuses with `export.qaErrors` before it writes anything; with warnings only, it exports. In the app, Export shows the count and a "Show the rows with errors" button that opens the Global queue on those rows.
- **Glossary-driven replace on the reference mod** (`m4-acceptance.test.ts`, with `data/glossary.tsv`; the entry and the word are picked from the data).
  - The entry with the most translated rows has its term in 592 rows. The most frequent rendering in those rows has 4 forms: 417 hits in scope, against 719 in the whole project.
  - Preview equals applied, and no row outside the scope is touched. One undo restores byte-identical work files.
  - Checked in the browser as well (Governor → Намісник): 59 hits in 18 files, applied; QA warnings fell from 11,291 to 11,243; undo restored 18 work files byte for byte and the count went back to 11,291.
- **Real data** (the current project, 82,326 rows, Ukrainian pack). QA takes 1.2 s for the whole project.
  - **132 rows have errors**, which block export until they are fixed or the rules are relaxed in `style.yaml`: 86 markup count, mostly `[[url:...]]` links dropped from the target; 31 forbidden words (mostly "в залежності від"); 8 Latin letters inside Cyrillic words ("Cформований", "Волоc", "завоюванняl"); 8 Russian "э".
  - **About 11,300 rows have warnings:** 5,202 target equals source (many inherited rows still in English); 4,814 spaced hyphens as dashes; 1,023 "..."; 633 other quotes; about 775 missing glossary terms; 216 length; 66 apostrophes; a few spaces.
- **Browser check** (dev project, in Ukrainian):
  - the QA summary in the header;
  - export blocked with the button to the error rows;
  - the Global queue (427 groups, 642 rows for the review queue);
  - opening a queue row in its file, which focuses the row's target;
  - glossary highlights in the source and target columns;
  - the glossary-driven replace from choosing an entry to undo;
  - no sideways page scroll in the grid, queue and replace views.
- **Tests:** 590 core tests and 16 desktop tests pass, and the no-literal-strings check passes. Typecheck is clean.

### Decisions (within §6 step 8, §8 and §9)

1. **Rule engine.** It is language-neutral (`qa.ts`).
   - A rule returns one parameter set per problem, and the UI translates `qa.<rule id>`.
   - QA runs only on rows that are not `untranslated`. Results are computed on load and rechecked per file after each edit, and they are never written to work files.
   - Rules: `markup-count` and `markup-order` (error), `empty-target` (error), `same-as-source`, `space-leading`, `space-trailing`, `space-double`, `length`, `forbidden` (error), `glossary`, `quotes`, `dash`, `ellipsis`, `apostrophe`. All others are warnings, as in the §9 table.
   - Markup is the find-and-replace set: `[[...]]`, `%n`/`%d` with an optional sign, `<...>`, the literal `\n`, and `||`. Each token is compared exactly, as a multiset and then in order.
2. **Rule details** (choices the spec leaves open):
   - `same-as-source` skips `PLACEHOLDER` rows and rows without words.
   - The space rules flag only what the source does not have.
   - `length` compares visible characters (markup removed). It warns above **2.0×** the source, for sources of at least 10 characters. Both values are settable.
   - `dash` flags only dashes standing between spaces or at a line edge, so hyphens inside words and ranges are fine.
   - `quotes` flags quote characters that are not the configured ones.
   - Typography checks are off unless a pack or `style.yaml` sets them.
3. **Language packs** (`packs/`).
   - A pack is chosen by the target language, or by `pack:` in `style.yaml` (`none` turns packs off).
   - A pack brings rules (a rule with a generic id replaces the generic one), style defaults and forbidden words.
   - **Ukrainian pack** (`packs/uk.ts`):
     - Russian-only letters (ы, э, ъ, ё) are an error.
     - Latin letters inside a Cyrillic word are an error. Whole Latin words are fine.
     - The apostrophe inside Cyrillic words is checked, including look-alikes (` ´ ′ ‘ ’ ʼ), as a warning.
     - Style defaults: «», —, … (one character), and '.
   - **The owner's six forbidden words are built into the pack,** each with its replacement. `style.yaml` adds more. This keeps the defaults working without a file; the owner may prefer to move the list into `style.yaml` instead.
4. **Matching inflected forms without a dictionary** (`terms.ts`).
   - Terms are found as whole words with the find-and-replace boundaries (Unicode letters, an apostrophe inside a word, markup as a boundary), ignoring case.
   - **Glossary source terms match exactly.** Glossary targets and forbidden words use a **stem**: a word of 3 or more characters is matched by its first n−2 characters (at least 3) followed by any word characters. Words of 1 or 2 characters match exactly.
   - Example: "Провінція" also finds "провінції", and "Бойовий дух" finds "бойового духу".
   - It is a heuristic. A forbidden word can opt out with `exact: true`.
   - Found in the browser check: a 3-letter word first had to match exactly, so "бойового духу" was reported as missing "Бойовий дух". The stem rule now covers 3-letter words.
5. **`style.yaml` format** (§4: QA toggles, quote and dash style, forbidden words). It is documented in `style.ts` with English examples:
   - `pack`, `quotes` (2 characters, or 4 with the inner pair), `dash`, `ellipsis` (`…` or `...`), `apostrophe`;
   - `length_ratio`, `length_min_source`;
   - `rules` (`error`, `warning` or `off` per rule id);
   - `forbidden` (a word, or `{ word, use, exact }`).

   A broken `style.yaml` or `glossary.tsv` does not stop the project from opening: each problem becomes a load warning with the file name, and the file is left out.
6. **`glossary.tsv`** is read by header names (`source` and `target` required, `note` optional, any order; other columns are ignored). `#` lines and blank lines are skipped, and a duplicate source is refused with its line number.
   - **No new columns are needed for M4,** so §4 is not changed. Word forms come from the stem rule and from the word-form discovery of M2d.
7. **Glossary highlighting.**
   - Source terms are marked in the source column and the diff panel. The targets of those terms are marked in the target.
   - The popup shows the term, its translation and the note.
8. **Global queue.**
   - It shows rows from all files, filtered by the same filters as the Files view plus three new ones: QA errors, QA warnings and missing glossary term.
   - Rows are grouped by the normalized source (§6 step 4), largest group first.
   - Choosing a group lists its rows. A target can be edited there, or the row opened in its file.
   - **Search is an in-memory scan** of source, target and key in all files: case is ignored, and there is no index. On 82k rows it keeps up with typing. SQLite FTS5 (§2) can replace it later if projects grow.
   - Group edit (§8 "Editing") is not part of M4.
9. **Glossary-driven replace** is a third mode of Find and replace, built on M2c and M2d.
   - The user picks a glossary entry. The replace is then limited to rows whose source has the term: `ReplaceScope.sourceTerm`, kept in the replace log.
   - The replacement word is set to the glossary target with its first letter in lower case, so the replace keeps the case of each hit. Found in the browser check: as typed, "Намісник" would have stayed capitalized in mid-sentence.
   - The app suggests the current rendering: words frequent in rows that lack the glossary target and rare elsewhere. For Governor → Намісник on the real data, the first suggestion is "губернатор" (33 rows).
   - Forms, preview, apply, the log and undo are the M2c and M2d ones. A suggested form the user must check, such as an adjective, stays visible in the list.
10. **Export** runs QA itself (`assertExportable`), so the CLI and the app block the same way. The M2 acceptance test now edits rows without markup, because its plain test text would otherwise be a markup error.
11. **Help popups no longer widen the page.** A hidden popup takes no space (`display: none`), and the 300 ms delay is a CSS animation. Before, popups near the right edge made the page scroll sideways.

### Ukrainian terms used in the new interface text (for the owner's review)

| English | Ukrainian |
| --- | --- |
| Global queue | Глобальна черга |
| QA errors / warnings | Помилки якості / попередження |
| QA problems (panel) | Проблеми якості |
| QA (column) | Якість |
| Error / Warning | Помилка / Попередження |
| Glossary term missing (filter) | Немає терміна з глосарію |
| From glossary (replace mode) | З глосарію |
| Glossary term | Термін із глосарію |
| Current rendering? | Теперішній переклад? |
| Translations (queue column) | Переклади |
| Show the rows with errors | Показати рядки з помилками |

---

## 2026-11-09 · M3b interface language and help: results and decisions

### Acceptance (§11)

- **Switching to Ukrainian changes all visible text.** Checked in the browser (dev project, 196 files): start screen, header, file list, grid headers, the filter list, bulk buttons, column toggles, the AG Grid filter popup, autoprepare, find and replace with word forms, the import report, settings and the confirm dialog. Numbers follow the language (`1 090/1 090`, `40,2%`).
  - A script over the page's text and its `title`, `placeholder` and `aria-label` attributes found no English left, apart from data (file paths, keys, game text, language codes, the project name).
  - Switching back to English works at once, and the choice is remembered after a reload.
- **Every control has a help popup.** A browser check of the grid, replace, report, settings and dialog views found no `button`, `select`, `input` or `textarea` without `aria-describedby`, among 245 controls in the replace view alone. AG Grid's own controls inside the grid are the exception (see decision 7).
- **A missing key falls back to English.** This is unit-tested in `apps/desktop/test/i18n.test.ts`: a key that only `en` has is shown in English, with English plural rules; a key no catalog has shows the key itself.
- **The automated check passes.** `apps/desktop/test/no-literal-strings.test.ts`, with a self-test. See decision 10.
- **Tests:** 563 core tests and 16 desktop tests pass. Typecheck is clean in core, cli and desktop. The production build works.

### Decisions (within §2 and §8)

1. **Own helper, no library.** `apps/desktop/src/i18n/translate.ts` is about 80 lines, built on `Intl.PluralRules`, `Intl.NumberFormat` and `Intl.DateTimeFormat`.
   - A library such as i18next plus an ICU plugin would add dependencies for features we do not use.
   - **Catalogs:** flat JSON, one file per language (`en.json`, `uk.json`). An entry is a string or an object of plural forms keyed by the CLDR categories: English `one`/`other`; Ukrainian `one`/`few`/`many`/`other` (`other` covers fractions, such as "1,5 файлу").
   - Placeholders are `{name}`. Number parameters are formatted in the interface language.
   - **Lookup order:** the current language, then English (with English plural rules), then the key itself.
2. **Plural form follows `count` only.** A message with several numbers takes its plural form from `count`; the other numbers are written as "label: N", for example "rows: 5, files: 2", so Ukrainian never needs case agreement for them.
3. **Rich text** is limited to `<b>` and `<code>`, which `splitRich` turns into React elements. No HTML is injected.
4. **Core is language-neutral.**
   - Core returns `CoreMessage {code, params}`: `LoadReport.warnings`, replace skip and undo reasons (`stale`, `editedAfter`).
   - Core throws `CoreError(code, params, developerMessage)`, as do `FormatError` and `ProjectConfigError`, which carries one `issues` entry per problem.
   - The English `.message` stays for developers only: the CLI, logs and tests. **Interpretation:** "core must not contain interface text" is read as "no text the app shows". Removing the English developer messages too would make CLI and test failures unreadable.
   - Format errors no longer pass English fragments as parameters: `format.tabOrLineBreak` takes `{key, column}`, and `format.endsWithCr` takes `{key}`. The file format does not change.
   - The UI translates `core.<code>`. It puts the `file` and `line` parameters around the text (`core.at.*`), so no message repeats them.
   - The CLI prints load warnings as `code {params}`.
5. **Help popups.**
   - `Tip` is a CSS popup shown on hover and on keyboard focus, after a 300 ms delay. It is linked with `aria-describedby`. For a `<label>` around a checkbox or radio, the link goes on the input inside it.
   - Panels get a "?" button (`PanelHelp`). The toolbar `Button` requires a `help` prop.
   - Grid columns use AG Grid's `headerTooltip`. Stat tiles and table headers can take focus, so their popups work from the keyboard too.
6. **Options in a native `<select>` cannot show a popup.** The select's own popup explains it and the **current** option instead: for the row filter, a general sentence plus what the chosen filter shows. Each filter and status therefore has a help text (`help.filter.*`, `help.status.*`).
7. **AG Grid's own texts** come from the catalogs through `localeText` (`ag.*`: the filter popup, overlays, checkbox and pager labels).
   - The grid is remounted when the language changes, and an open editor is committed first, as on a file switch.
   - AG Grid's small header icons (filter menu, sort) have no popup of ours. The column's header popup covers the column.
8. **Language switch.** It is in a Settings popover, reachable from the start screen and the project header.
   - The choice is stored in `localStorage` (`tw.lang`), per machine, not in `project.yaml`, because it is a user preference and not project data. `<html lang>` follows it.
   - The native folder dialogs' titles are translated too.
9. **Status names are shown translated:** "Needs review", "Потребує перевірки". Files, flags and codes keep `needs-review` and so on. The grid's search box also matches the translated status name.
10. **Automated check** (`no-literal-strings.test.ts`, which parses every file in `src/` with @babel/parser, because TypeScript 7 has no JS compiler API). It fails on:
    - JSX text with a letter;
    - a letter in the literal value of a visible attribute (`title`, `placeholder`, `aria-label`, `alt`, `label`, `help`, `text`) or a column property (`headerName`, `headerTooltip`, …);
    - `{'…'}` or a template literal with a letter as a JSX child;
    - `new Error('…')` with a letter;
    - a phrase passed to any other call (string tests and logging excepted), which catches dialog titles;
    - `t('key')` with a key missing from `en.json`;
    - a control outside a `Tip`, a `Button` without `help`, or a column without `headerTooltip`.

    `i18n.test.ts` also checks that:
    - the Ukrainian catalog has exactly the English keys with the same `{params}`, and plural entries have the forms their language needs;
    - every key the UI builds at run time exists (statuses, filters, columns, `ag.*`);
    - every code that core and the UI produce has a `core.<code>` text. The codes are scanned from the sources.
11. **Shown as data, not translated:** file paths, keys, game text, language and reference ids, base names, the project name, and the detail of an unexpected error (OS or Rust text). The app name "Translation Workbench" is in the catalog but is the same in both languages, and the window title stays in `tauri.conf.json`.

### Ukrainian terms used (for the owner's review)

| English | Ukrainian |
| --- | --- |
| source | Оригінал |
| target | Переклад |
| key | Ключ |
| base | Базовий переклад (changed from "База" at the owner's request) |
| reference (language) | Довідкова мова |
| translation memory (TM) | Пам'ять перекладів (ПП) |
| review queue | Черга перевірки |
| fuzzy match / proposal | Нечіткий збіг |
| hit (find and replace) | Входження |
| word forms / stem | Словоформи / Основа |
| autoprepare | Автопідготовка |
| keep as is | Залишити як є |
| work file | Робочий файл |
| empty policy | Правило для порожніх |
| statuses: untranslated, inherited, mt, edited, reviewed, needs-review | Неперекладено, Успадковано, Машинна чернетка, Відредаговано, Перевірено, Потребує перевірки |

---

## 2026-11-05 · M3 autoprepare and TM: results and decisions

### Acceptance (§11)

- **Reference mod** (the 2025-08 en source, 81,180 rows). The autoprepare report equals the independent script, `test/fixtures/independent-m3-count.ts`, which imports nothing from `src/`.
  - **Skipped:** **3,729** empty or placeholder rows (28 empty or whitespace-only, 3,701 `PLACEHOLDER` in any case), plus 53 rows without words.
  - **Duplicates:** **42.5%** over all rows (46,651 distinct normalized texts), which is how §12 counts it; 39.8% over the rows that are not skipped. The report shows both.
- **Current project** (first import, then autoprepare). The report equals the script for skipped rows, groups, inherited, fuzzy for review, other translated, untranslated and billable characters.
  - **This run fills:** 559 rows from exact TM matches and 2 fuzzy proposals. 126 rows have a suggestion, 897 stay untranslated, and the billable total is 28,540 characters.
  - **Speed:** the whole plan takes about 1 s. No translated row is lost.
- **Benchmark (§6 step 7):** a full fuzzy pass over the 46,603 distinct texts of the reference mod takes **6.0 s**, under the 15 s budget. It finds 3,938 matches at 0.90 or above and 18,161 between 0.70 and 0.90.
  - **History:** the first version took 165 s. The fix numbers the keys by length, so each posting list is cut by binary search to the keys whose length can reach the minimum score, and shared trigrams are counted in a typed array.
- **Tests:** 558 core tests pass. Typecheck is clean.

### Decisions (within §6)

1. **Skip rules** are applied to the source:
   - empty or whitespace-only;
   - `PLACEHOLDER` in **any case** (the data has 2,782 lower-case `placeholder`);
   - no letter left once markup is removed;
   - the flag `keep-as-is`, a new stored flag the user sets in the grid ("Keep as is").

   Skipped rows are left out of every other count.
2. **Masking.** Markup becomes `<x id="n"/>`, the literal `\n` becomes `<br id="n"/>`, and `||` becomes `<sep id="n"/>`; unmasking restores them.
   - **Exact matches and grouping** use whitespace collapsed and text lower-cased, with markup kept **exactly as it is**, so a copied target's markup always fits.
   - **Fuzzy scoring** counts each tag as one character.
   - **Billable** = the trimmed masked text minus the tag characters, counted once per group of untranslated rows. A group is reported in the file of its first row, so per-file values add up to the total.
3. **TM.** It is built in memory from the project on each run. It holds `edited` and `reviewed` rows, plus `inherited` rows with origin `base:<name>` when that base has `tm: true`. It never holds `mt` rows, rows the TM itself filled, or empty targets.
   - When one source has several targets, the best ranked wins: reviewed, then edited, then base.
   - TMX and TSV export and import, and a persistent TM store, are **not in M3**.
4. **Order of filling,** for empty targets only, one lookup per group:
   1. the bases, in their `project.yaml` order, with `choose` when they disagree;
   2. an exact TM match: `inherited`, origin `tm`;
   3. a fuzzy match at or above `propose`: `needs-review`, origin `tm`, flag `fuzzy:<score>` (for example `fuzzy:0.96`), and `numbers-differ` when only digits differ. A fuzzy target is proposed only if its source has identical markup. Between `suggest` and `propose`, the match is a suggestion only, shown in the TM panel.
5. **Thresholds** are read from `project.yaml` as `tm: { propose, suggest, overlap_batch, overlap_lookup }`, with defaults 0.90, 0.70, 0.50 and 0.30, and are validated.
6. **Accepting** a row now also clears `fuzzy`, `numbers-differ` and `choose`. Using a TM suggestion sets `edited` with origin `tm`.
7. **The autoprepare module has no network code.** The UI plans first, without writing anything, and applies only on request.
8. **Not in M3:** the glossary (§6 step 8, which is M4), and the §6 step 1 fallback that joins a base by source text when its key is missing. Exact TM matches cover reuse by source text.

### UI, checked in the browser (2026-11-09; scratch copy of `data/` after a fresh first import with `tm: true`)

- **What was built:**
  - the "Autoprepare…" panel, which plans afresh each time it opens, shows the totals and a per-file report, and has "Apply";
  - grid filters "Fuzzy proposal", "Bases disagree", "Kept as is" and "Skipped by autoprepare", and a "Keep as is" toggle for selected rows;
  - a TM panel under the grid, for the focused row, with "Use";
  - a diff panel that names a fuzzy proposal and its score.
- **Plan:** the UI numbers equal the corpus test: 559 from exact TM matches, 2 fuzzy, 126 suggestions, 897 untranslated, 3,817 skipped, 28,540 billable.
- **Apply:** filled 561 rows in 10 files. On disk, 559 rows are `inherited` with origin `tm`, and 2 are `needs-review` with `fuzzy:0.91` and `fuzzy:0.96`. The header total went from 80,829 to 81,390.
- **Fuzzy row:** the panel showed "Fuzzy proposal from the translation memory, match 96%". The TM panel listed the 96% match and three weaker ones from base uk. Accept saved `reviewed` with the flags cleared.
- **Suggestion:** an untranslated row with a 73% match. "Use" saved it as `edited`, origin `tm`, and rows without a match of 70% or more show no panel.
- **Keep as is** on 2 rows stored the `keep-as-is` flag. The filters showed "Kept as is (2)" and "Skipped by autoprepare (2)".
- **Planning again filled 0 rows:** the run is idempotent. It counted 2 keep-as-is rows, 3,819 skipped, 894 untranslated and 80,159 TM entries (the 2 human rows added). Every difference from the first plan is accounted for.
- **Fixed during the check:**
  - the per-file table overflowed at narrow widths and now scrolls in its box;
  - reopening the panel showed the plan from before Apply and now re-plans;
  - the fuzzy panel's "previous → new" label now reads "Source".
- **Observation:** fuzzy suggestions on very short names are character-based and often weak (for example a 6-letter name matching a different 4-letter name at 0.80). They are suggestions only, never written, but a minimum length for suggestions may be worth deciding later.

---

## 2026-11-05 · M2d word-form discovery, language-neutral find and replace, rename-accept fix, `tm` on bases

### Acceptance (§11)

The check is: "planted test with English forms (`chief`, `chiefs`, `chief's`, and `chiefdom` as a false positive the user unticks): all stem forms are listed with correct counts; applying the ticked forms matches the preview; one undo restores byte-identical work files". It passes three ways:

1. **Planted test** (`packages/core/test/m2d-acceptance.test.ts`; runs everywhere, CI too).
   - **The project:** 12 files hold chief (78 times, in three cases), chiefs (6), chief's (4) and chiefdom (4), plus `mischief` and forms inside `[[url:…]]` and `<…>`. The counts are computed inside the test, independently of the code under test.
   - **Listing:** discovery lists exactly those 4 forms, with those counts. `mischief` and the forms in markup are not listed.
   - **Ticking:** chiefdom is unticked. The replacements for chiefs and chief's come from the suggestion.
   - **Counts:** preview 88 hits, which equals the listed counts and the applied count. Afterwards only `chiefdom` (4) is left.
   - **Undo:** byte-identical.
2. **Real data** (same file, when `data/` exists). The test picks its word from the data: the most frequent long word that has at least 3 forms starting with it.
   - Rows whose target equals the source (copies such as `PLACEHOLDER`) are skipped when picking.
   - **Result:** 6 forms share the stem and 4 start with the word, giving 719 hits. Discovery takes 267 ms over the 82k rows. Apply, then undo, is byte-identical.
3. **In the UI** (browser pane, scratch copy of the imported project), with a frequent 9-letter target word chosen by a script:
   - "List forms" showed 6 forms with the same counts as the script (574, 108, 69, 26, 17, 11) and their case variants.
   - The 4 forms that start with the word were ticked, with suggested replacements. The 2 forms that only share the stem were unticked and empty.
   - I ticked one of those (17 hits) and typed its replacement by hand. The preview showed 736 hits, the sum of the 5 ticked counts, and applying gave 736 hits in 695 rows of 47 files.
   - Undo restored all 201 work files to their SHA-1 from before.

**Tests:** 539 core tests pass. Typecheck and the desktop build are clean.

### Decisions (within §8)

1. **The stem is the typed word minus its last character, never shorter than 3 characters** (a word of 3 or fewer characters is its own stem). The panel's − and + buttons shorten or lengthen it one character at a time and show the stem.
2. **What counts as a form.** A form is a whole word, cut with exactly the M2c word rule (Unicode letters, marks, digits and `_`, plus an apostrophe between letters), whose lower case starts with the stem.
   - Markup is skipped, keys are never searched, and untranslated rows are skipped. The M2c scope (files, statuses) applies.
   - So `chief's` is one form, and `mischief` is not listed for `chief`.
3. **The list.** Each form appears in lower case, with its occurrences, the rows it is in, the case variants seen with counts, and up to 3 examples with 40 characters of context. Forms are sorted by count, then alphabetically. Finding stays case-insensitive and the case of each hit is kept, as in M2c.
4. **Ticks and suggestions.**
   - Forms that start with the whole typed word are ticked to begin with. The user unticks false positives (`chiefdom`), and forms that only share the stem start unticked.
   - The suggested replacement is the replacement word plus the form's ending after the typed word (chiefs → warlords, chief's → warlord's). It is plain string work, offered only when the form starts with the typed word, and always editable. "Fill empty replacements" refills empty fields.
   - A form can be added by hand, for irregular forms that share no stem.
   - Every ticked form needs a replacement before the preview. The pairs then go through the same validation, preview, apply, log and undo as M2c.
5. **No dictionary and no language-specific code.** The code, UI and comments have no rules for any language. Suggestions are a string operation the user checks.

### Language neutrality (find and replace, M2c and M2d)

6. **What changed.** Every Ukrainian example in find and replace is now English: UI placeholders and help texts (`chief = warlord`, `warlord`, `e.g. units`), code comments in `replace.ts` and `discover.ts`, the unit and acceptance tests, and the examples in the M2c entry above.
7. **The one non-Latin test.** One test, labelled "technical: Unicode boundaries in a non-Latin script (Cyrillic)", stays in `replace.test.ts`. It is written with `\u` escapes, so the text does not read as an example anywhere.
8. **Real-data tests** pick their word from the data, so they hold no words of any language.
9. **Not changed.** Tests of other features still use Cyrillic strings as sample target text: references, bases, export, the work file's UTF-8 hash, and loc round trips. Say if those should become language-neutral too.

### Other fixes and additions

10. **The "Accept unchanged renames" shortcut** no longer sets `reviewed`, because no person reviewed those rows. It goes through `acceptUnchangedRename`, which:
    - restores the status the origin implies: `base:*` or `tm` → `inherited`, `manual` → `edited`, `deepl` → `mt`;
    - clears only the rename flag, and keeps `bulk-replace` if it is set;
    - refuses a row whose source text changed.

    The normal Accept button, and "Accept selected" and "Accept all shown", still set `reviewed`.
    - **UI check:** after a fresh first import of the scratch copy, the shortcut turned the 529 rows to `inherited` (`land_units`: 4,502 + 529 = 5,031 `inherited`, 0 `reviewed`), and the rows with a changed source stayed in the queue.
11. **`tm: true` on a base** (§4 and §6, as the owner already updated them).
    - The parser reads it as a boolean, defaults to `false`, and refuses anything other than `true` or `false`.
    - Unknown fields in a base are now errors too.
    - `data/project.yaml` and `examples/mk1212/project.yaml` show `tm: false` with a comment.
    - It is only parsed: the TM itself is M3.

---

## 2026-11-05 · M2c find and replace, bulk accept, close project: results and decisions

### Acceptance (§11)

The check is "one word with 6 forms replaced in 20 files; the preview count equals the applied count; keys and markup are untouched; one undo restores byte-identical work files". It passes three ways:

1. **Planted test** (`packages/core/test/m2c-acceptance.test.ts`; runs everywhere, CI too).
   - **The project:** 25 files, of which 20 hold one word in 6 forms in three cases, next to markup and in a row whose key contains the word. In M2d the test was rewritten in English: chief, chiefs, chief's, chieftain, chieftains, chieftain's.
   - **The traps:** longer words (mischief, chiefdom) and forms inside `[[url:…]]` and `<…>`.
   - **Counts:** preview 180 hits in exactly the 20 files, applied 180.
   - **Unchanged:** keys, and the markup of every row.
   - **Undo:** restores all 20 work files byte for byte.
2. **Real data** (same test file, when `data/` exists). After the first import of the reference mod, 6 forms of one target-language word gave **551 hits in 27 files**, found in 54 ms. Apply, then undo, restores the real work files byte for byte. (Since M2d the test picks its word from the data itself, so it holds no words of any language.)
3. **In the UI** (browser pane, scratch copy of the imported project):
   - **Preview:** 551 hits in 27 files, with context and the case of each hit kept.
   - **Apply:** with one hit unchecked, 550 hits were applied in 541 rows of 27 files. 541 rows were flagged `bulk-replace`, the unchecked hit was left alone, and there were 27 snapshots and 1 log entry.
   - **Undo:** all 201 work files matched their SHA-1 from before the apply, and the log recorded the undo.

**Tests:** 528 core tests pass. Typecheck and the desktop build are clean.

### Decisions (within §8)

1. **Word boundaries without `\b`.**
   - A word character is a Unicode letter, mark, digit or `_`. An apostrophe (`'`, `’`, `ʼ`) counts as part of the word when it sits between two letters, as in `chief's`.
   - A match must not be preceded or followed by a word character.
   - Finds may be phrases (`high chief`), and the longest find wins.
2. **Markup.** Markup is never matched. Before matching it is blanked to a separator of the same length, so offsets stay the same and markup works as a word boundary.
   - The patterns are `[[…]]`, `%n`/`%d` with an optional `+`/`-`, `<…>`, the literal two-character `\n`, and `||`.
   - Consequence: `\nchief` and `%dchief` match, while `[[url:chief]]` and `<chief>` do not.
   - A find that contains markup is refused.
3. **Case.** By default matching is case-insensitive, and the replacement takes the case of each hit:
   - all lower → as typed;
   - capitalised (or a single capital letter) → first letter upper;
   - all upper (two or more letters) → all upper;
   - mixed case → as typed.

   The option "Match case exactly" matches the find exactly and inserts the replacement as typed.
4. **Pairs** are written one per line as `find = replace` (also `=>`, `->`, `→`). Blank lines and `#` comments are allowed. The same find twice, ignoring case, is an error. Word forms are separate pairs (§8: no automatic inflection in v1).
5. **Scope.** The search can cover all files, the current file, or files whose path contains a text. On top of that it can be limited by row status. Rows with an empty target are never searched. Keys are never searched.
6. **Applying.** Only the checked hits are applied; a row can be partly replaced. A hit whose row changed after the preview is skipped and reported.
   - A changed row gets `bulk-replace`, which is stored in the flags column (added to the stored-flag list; no §4 change).
   - `reviewed` becomes `edited` (§8). Other statuses (`inherited`, `needs-review`, `edited`, `mt`) are kept, as are `prevSource`, `sourceHash` and the other flags. A row in review stays in review.
7. **`bulk-replace` is cleared** when the row is accepted, edited by hand, or given a status by hand, the same way as the review flags. The grid filter "Changed by find and replace" lists flagged rows.
8. **Log and undo** (`.cache/replace/`).
   - Each apply appends one JSON line to `log.jsonl`: id, time, pairs, options, scope, counts, the work files with a hash of their new bytes, and every changed row with its full previous work row.
   - It also saves the previous bytes of each touched work file under `.cache/replace/<id>/`.
   - **Undo** writes a snapshot back when the work file still has the bytes the apply wrote, which makes it byte-identical. If a file was edited since, undo reverts only the rows that still hold the replaced text, keeps the others, and reports them as conflicts.
   - An undo appends `{"undo": id}`; a second undo of the same entry is refused.
   - The panel lists the last 10 operations with an Undo button each.
   - The example project now has a `.gitignore` with `.cache/` (§4: derived data is git-ignored).
9. **Preview size.** The preview renders the first 400 hits, with "Show all". The selection always covers every hit, so applying never depends on what is on screen.

### Additions asked for in this step

10. **Bulk accept in the grid.**
    - The grid has a checkbox column, and the header checkbox selects only the filtered rows.
    - "Accept selected (n)" and "Accept all shown" act only on rows in review. They ask first, with the exact count.
    - Accepting is the M2b Accept rule: status `reviewed`, target unchanged, `prevSource` and review flags cleared, autosaved.
11. **"Accept unchanged renames (n)"**, in the header, across the whole project.
    - It covers rows in `needs-review` with a target, a `key-renamed` flag, an empty `prevSource` (the old key's text equals the new one), and no `source-changed` or `source-whitespace` flag. Rows whose source text changed are never included.
    - It asks first, with the count of rows and files.
    - On the imported reference mod it covers **529 rows in 1 file** (`land_units`). An independent script confirmed that all 529 have the same en text under the old and new key.
    - After accepting, `land_units` still holds 107 rows in review, all with a changed source (`prevSource` set).
    - **Changed in M2d (owner):** in M2c the shortcut set `reviewed`. It now restores the status the origin implies (`inherited` for a base), because nobody reviewed these rows. See the M2d entry.
12. **"Close project"** in the header saves pending edits, closes the project and returns to the start screen, where another project can be opened. Tested: close, reopen, state intact.

---

## 2026-11-05 · M2b import and source update: results and decisions

### Acceptance

**1. Real data: the first import of `bases/uk` against `versions/2025-08`, then the update to the current en.** Run three ways: the corpus test, `tw import`, and the UI.

| Case | Expected by the owner | Result |
| --- | ---: | ---: |
| changed → needs-review | 116 | **116** |
| whitespace-only, status kept | 5 | **5** |
| key-renamed → needs-review | 531 | **529** |
| removed → `work/_obsolete/` | 348 | **348** |
| new → untranslated | about 1,494 | **1,496** |
| unchanged | | 80,180 |
| imported from the base | | 81,177 (3 base rows are empty) |

- **Why 529 and not 531.**
  - 531 is the number of key pairs that match by key parts.
  - 2 of them are the `mkscript_dilemmas …_islam_hajj` keys, whose new key gained the stray CR. The parts signature ignores whitespace around the key, so they do match.
  - In `bases/uk` both rows have an **empty text**. They were never translated.
  - §10 step 4 says the renamed row "keeps its target", and there is no target to keep, so they become new untranslated rows.
  - So 529 + 1,496 = 531 + 1,494. The rule is applied as written.
  - **Decided by the owner (2026-11-05):** 529 stands. A key match with no target to carry is a new untranslated row, not a rename.
- **Afterwards:**
  - the review queue holds 645 rows (116 + 529);
  - every work file has the 8-column header;
  - `work/_obsolete/` holds 348 rows in 4 files;
  - no row was detected as changed outside the app.
- **Speed:** 3.2 s in the CLI, 6.3 s in the test (it also loads `data/` twice).

**2. §11's own check: a simulated new source.**
- The test plants changes in `abilities` of the imported project: 3 changed, 1 whitespace-only, 1 renamed (parts reordered), 2 removed and 2 new.
- Result:
  - the counts are exact;
  - every other row, and every other work file (`names` was checked byte for byte), is unchanged;
  - only the 4 planted rows joined the queue;
  - `sources/en` was replaced with the new version.
- A second identical update changes no byte.

**3. In the UI** (browser pane, dev mode, scratch copy of `data/`):
- "First import…" showed the counts above.
- The "Review queue" filter in `land_units` showed 637 rows.
- The diff panel shows the old key of a renamed row, and a word diff of a changed row, for example ~~French~~ Chevaliers (Early).
- Accept removed the row from the queue and saved it as `reviewed`, with `prevSource` and flags cleared.
- "Update source…" with a planted new release reported 1 changed, 1 new and 1 removed, and replaced `sources/en`.

**Tests:** 505 core tests and 5 Rust unit tests pass. Typecheck, desktop build and `cargo build` are clean.

### Decisions (within §4 and §10)

1. **One planner for both flows.** `planUpdate` in `packages/core/src/update.ts` takes the old source text, the work state and the new source. The first import first joins the base to its `made_from` source, then calls the same planner to reach the current source (§10 step 3).
2. **Comparison.** A row's source changed when its stored `sourceHash` differs from the hash of the new text (§10 step 1). Untranslated rows have no stored hash; for them the old and new text are compared. A change to an untranslated row is counted (`changedUntranslated`) and needs no review.
3. **A row still in review keeps its `prevSource`** when it changes again: that is the text its target was made for. It gets `source-whitespace` only if the whole pending change is whitespace.
4. **A second rename** records the key the row had just before this update.
5. **Key renames** (§10 step 4) are applied in both places:
   - in the join of the first import, between base keys and source keys;
   - in every update, between removed and new keys in the same file.

   The parts signature ignores whitespace around a key (a stray CR).
6. **Obsolete rows** go to `work/_obsolete/<path>.work.tsv`, the literal path from §10, in the work-file format, merged by key with any rows already there. Removed keys with no target and no note are dropped and counted.
7. **Replacing `sources/`.** The update writes the work files first, then copies the new version into `sources/<lang>/` and deletes files that are not in it. Nothing is archived (variant B). If a run stops between the two steps, the load-time check below catches the mismatch.
8. **Load-time check.** A translated row whose stored hash does not match the current source goes to `needs-review` with the runtime flag `source-changed`, which is never stored. This covers a `sources/` replaced outside the app. The report counts these rows.
9. **The first import refuses to run** on a project that already has translations or obsolete rows. It writes every work file.
10. **Accepting a row** follows rule 1 of the flags entry: editing the target or setting a status by hand accepts the row, and so does the Accept button (`reviewed`). Accepting clears `prevSource`, `key-renamed`, `source-whitespace` and `source-changed`, and sets `sourceHash` to the current source.
11. **`Unit.prevSource` added to the core model.** It is the in-memory side of the §4 column. **Approved by the owner (2026-11-05) and applied to §3:** the field table now has the row "`prevSource` | Source text before the last update changed it; empty otherwise, cleared when the row is accepted".
12. **Shell and backend.**
    - `ProjectFs` gained `remove`.
    - The Rust side gained `remove_file` and a read-only "external folder" (`open_external`, `list_external`, `read_external`) for the new source version. It must be outside the project, and its paths are confined like the project's.
    - In dev mode the new source comes from `TW_DEV_NEW_SOURCE`.
13. **UI.**
    - **Header:** "First import…", with a base picker and the "mark as reviewed" option of §10 step 1, and "Update source…".
    - **Run report:** shows the counts after a run.
    - **Grid:** a status filter with the review queue, source changed, key renamed, whitespace-only and every status, with counts; plus a "Change" column.
    - **Diff panel:** below the grid, for a row in review, with an Accept button.
    - **File list:** shows how many rows of each file are in the review queue.

---

## 2026-11-05 · M2b: storing pipeline flags in the work file (approved by the owner: proposal A, applied to §4)

**Problem.** §4's work file has 7 columns: `key target status origin sourceHash note prevSource`. M2b must store `key-renamed:<old key>` (§10 step 4), and the whitespace-only rule (M2 entry) adds `source-whitespace`. Neither can be recomputed after an update:
- the old key is gone from the source;
- `sourceHash` already points to the new text.

M3 will need the same thing for `choose`, `fuzzy` and `numbers-differ` (§6).

**Proposal A (recommended): an 8th column, `flags`, at the end.**
- **Format.** The column holds flags separated by a space, each either `name` or `name:value`, for example `key-renamed:land_units_onscreen_name_mk_rus_naval_t1_ushkuinik`.
- **Escaping.** A value is percent-encoded only for space, `%`, tab, CR and LF. On the current data nothing is ever encoded: none of the 244,686 keys in en, en_old and uk contains a space, `,`, `;`, `|` or `=`. The rule exists so that other formats (PO, Lua) can never break the column.
- **Order.** Flags are written in a fixed order, so the same state always gives the same bytes and Git diffs stay small.
- **Scope.** Only flags that cannot be recomputed are stored. They come from the pipeline: `key-renamed:*` and `source-whitespace` now, and `choose`, `fuzzy` and `numbers-differ` in M3. QA flags (§9) are recomputed on load and never written.
- **Clearing.** The flags of a review are cleared together with `prevSource` when the row is accepted (see below).
- **Old work files.** A work file with the old 6-column header (M2) still reads, as empty `prevSource` and `flags`. The next save writes 8 columns.
- **Why.** It is general, so M3 adds flags without another format change, and it keeps `note` free for the user.

**Proposal B: a `prevKey` column instead.** `key-renamed` becomes "prevKey is not empty", and `source-whitespace` is derived from `prevSource` and the source. It has no free-form list. The cost is that every later pipeline flag (M3) needs its own column or a format change.

**Edit to §4 if A is approved.** In the work-file paragraph, the columns become `key`, `target`, `status`, `origin`, `sourceHash`, `note`, `prevSource`, `flags`, followed by this sentence: "`flags` holds pipeline flags that cannot be recomputed, separated by spaces, each `name` or `name:value`; QA flags are not stored."

**Two related rules I will follow unless you object (within §10, no spec change):**
1. **Accepting a row in review.** Editing the target of a `needs-review` row, or setting its status by hand, counts as accepting it. This clears `prevSource`, `key-renamed` and `source-whitespace`. There is also an explicit "Accept" action, which sets `reviewed` without changing the text.
2. **`prevSource` for the special cases.**
   - A whitespace-only row gets `prevSource`, because its source did change (§4), and keeps its status, so it stays out of the queue.
   - A renamed row gets `prevSource` from the old key's text only when that text differs from the new source.

---

## 2026-11-04 · M2 editor MVP: decisions and results

### Acceptance (§11)

The M2 acceptance check is "open the reference mod, edit 10 rows, export; the diff against the original shows only those 10 rows". It passes in two ways:

1. **Automated test** (`packages/core/test/m2-acceptance.corpus.test.ts`).
   - It loads `data/` with the user's own `work/` and `export/` hidden, edits 10 rows in 10 files, saves the work files, reloads and exports. All writes go to a temp folder.
   - Result: 186 files are byte-identical to `sources/en`, and in the 10 edited files exactly the 10 edited rows differ.
2. **In the real UI** (browser pane, dev mode, against a scratch copy of `data/`).
   - 10 edits across 7 files: 4 in one file, with Enter to commit and move on, and 6 by double-click in 6 other files, switching files right after each edit.
   - Results:
     - 7 work files with 10 `edited` rows;
     - Export wrote 196 files, 189 of them byte-identical;
     - exactly 10 lines differ, the 10 edits;
     - a page reload restored the edits from the work files.

- **Load time:** the whole project (196 files, 82,326 units, 2 combined references of 121k and 92k rows, the uk base) loads in about 0.6 s, in Node and in the UI.
- **Tests:** 480 core tests pass, and 4 Rust unit tests cover path confinement, header decoding and directory walking. Core typechecks with no DOM or Node types. The Tauri shell builds (`cargo build`, 51 s from cold). It was not launched as a native window in this session; the UI was checked in the browser through the dev backend.
- **CI.** CI has no `data/project.yaml`, so it skips the acceptance test and runs it only where the data exists. CI now also builds the desktop frontend.

### Decisions (decided, within the spec)

1. **`project.yaml`** (`packages/core/src/config.ts`).
   - Every field from §4 is parsed and validated, and all problems are reported at once.
   - Unknown top-level fields are errors. This catches typos.
   - Ids become folder names, so they are limited to `[A-Za-z0-9_.-]`. Paths must stay inside the project.
   - YAML reads `2025` as a number and `2025-08` as a string; both become text.
   - `tm` and `deepl` are kept as read, for their own milestones.
   - A sample is in `examples/mk1212/project.yaml`, and the working copy is `data/project.yaml` (git-ignored).
2. **`fill-reference`** uses `empty_reference` if set, otherwise the first reference. Where that reference has no text, it falls back to the source, so the game never shows an empty string by accident.
3. **Folders.** `folders: [{ path, adapter }]` is relative to each language folder. A file is read when it is under a declared path and the adapter detects it. Other files (here 323 `.lua`, `.txt` and `.xml` in `sources/en`) are listed in the report as "no adapter yet". They are not exported.
4. **Joining in M2.**
   - References join by exact key. A reference file at a source path joins that file. Any other file is a combined file, split through the key index of the source set (§4), and an ambiguous key fills every file that has it.
   - Bases fill only the `bases` column. Copying a base into `target` is the first import (§10), which is M2b.
   - Empty reference and base texts are "no text" (§3).
   - On `data/`: `ru` attaches 78,091 rows (43,101 not in the source, 35 ambiguous), `ru_origin` attaches 51,007, and the uk base matches 80,300 by exact key (879 keys not in the source; see the renames above).
5. **Work files.**
   - A work file holds every key of its source file (owner, answer 4) and is written only for files that have been edited.
   - Rows whose key has left the source are kept and written back. They are reported, not dropped. M2b moves them to `_obsolete/`.
   - Stray CRs inside keys (the 2 `islam_hajj` keys) are kept exactly as they are. Only a CR that would end a line is refused.
   - `.loc.tsv` counts as one extension: `text/db/names.loc.tsv` → `work/uk/text/db/names.work.tsv`.
6. **Editing rules (core, `editTarget`).**
   - A real line break typed into a target becomes the literal `\n` that game text uses, and a tab becomes a space.
   - An edit sets `edited`, origin `manual` and `sourceHash` of the current source. Clearing the target makes the row `untranslated`.
   - The status can be set by hand to `edited`, `reviewed` or `needs-review`, and only when the target is not empty.
7. **Export.**
   - Output goes to `export/<path>`, with the source envelope and in source order, so an untouched file is byte-identical to its source.
   - A row is translated by status, not by comparing its text with the source (§3).
8. **Desktop shell (Tauri 2).**
   - The Rust side has 4 commands: `open_project`, `list_files`, `read_file` (raw bytes) and `write_file` (raw body, path in a header).
   - They are confined to the folder the user opened, refuse absolute paths, `..` and drive prefixes, and write atomically.
   - Capabilities: `core:default`, `dialog:allow-open`, and `core:window:allow-destroy` so the window can close after a final autosave.
9. **Dev mode in a browser.** `npm run dev:web` serves one project folder through the Vite dev server (`dev-fs-plugin.ts`), with the same `ProjectFs` contract and path rules as the Rust side.
   - It exists only in `--mode web`, so it is never in a build.
   - It lets the real UI be checked in a browser, which is how the acceptance check above was run.
   - The root comes from `TW_DEV_PROJECT`, in the environment or in a git-ignored `.env.web.local`, and defaults to `data/`.
10. **UI.**
    - The file list shows translated and total counts per file. The grid columns are key, source, one per reference, one per base, target and status, and every column except target can be toggled.
    - Empty targets show the source as grey ghost text. A literal `\n` is shown as a dim ↵.
    - Ctrl+F searches the current file. Enter opens the editor, and Enter while editing commits and moves down. Undo and redo use AG Grid's per-grid cell undo.
    - Autosave runs 600 ms after an edit, on file switch, before export and on window close.
    - shadcn/ui is not used yet: a few Tailwind elements were enough. It comes in when a real component (dialog, menu) is needed.
11. **AG Grid 36.2.0, not 36.3.0.** 36.3.0, the version M0 tested, was published on 2026-11-04 and is rejected by pnpm 12's minimum-release-age policy. I did not add an exception. 36.2.0 (2026-09-16) has the same API for everything used here.
12. **Bug found and fixed in the browser check.** 3 of 10 edits were exported but never autosaved, because AG Grid does not fire `cellValueChanged` for a commit that happens while the grid is being torn down on a file switch. The file is now marked dirty from the value setter itself, which runs on every committed value, and an open editor is committed before the grid unmounts. The re-run saved all 10.

### Open (owner)

- ~~**`csv-generic` adapter.** §5 listed it under milestone M2, but §11's M2 deliverable and acceptance test did not mention it.~~ **Decided by the owner (2026-11-04):** it moves to M6, in the §5 table and in the M6 row of §11, with the other adapters. M2 does not build it.

### Note for M2b: whitespace-only source changes (decided, with one storage question)

On the current data there are 5 such rows between `2025-08` and the current en. Four of them are double spaces added or removed in `land_units` names, e.g. `Spiesser··(Early)` → `Spiesser·(Early)`. The fifth is the stray CR in `…unlawful_territory`.

**Rule:**
- **What counts as whitespace-only.** The old and new source texts differ, but are equal after collapsing every run of whitespace to one space and trimming both ends. Whitespace here means space, tab, CR, NBSP and other Unicode spaces.
- **`\n` is not whitespace.** The literal two-character `\n` is markup, a line break in the game, so a change in it is a real change.
- **Effect on the row.** The row keeps its status and target, its `sourceHash` is updated to the new source, and it gets the flag `source-whitespace`.
- **Queue and report.** The row stays out of the work queue. The load-time report counts it separately from "changed": on this data 116 changed and 5 whitespace-only, instead of 121 changed.
- **QA.** The target text is never rewritten. If leading or trailing spaces matter, the QA rule "leading, trailing or double spaces" (§9, M4) compares the target with the new source.

**Why:** these changes do not alter what the translator has to write, and sending them to review would cost attention for nothing. The flag keeps them visible.

**Storage (proposed, touches §10, needs the owner's OK).**
- The comparison needs the old source text, not just its hash. The first import has it, from the `made_from` version.
- For later updates, the update flow would keep the replaced `sources/` as a new `versions/<id>/` instead of discarding it. The diff view in §10 step 5 needs the old text too, so it is needed anyway.

---

## 2026-11-04 · Analysis: previous versions `sources/en_old` and `refs/ru_old`

This was an analysis only. I used throwaway scripts in the scratchpad and changed no repo code.
Where a file could not be read, the scripts normalized its line endings first (see 1a).

### 1. `tw check`, and how to split `ru_old`

**a. Round trip**

| Folder | Files | Rows | Line endings | Result |
| --- | ---: | ---: | --- | --- |
| `sources/en_old` | 188 | 81,180 | 187 LF, 1 CRLF | OK |
| `refs/ru_old` | 371 | 369,835 | 368 CRLF, 2 LF | **1 failed** |

- The failing file is `mk1212/text/db/character_skills.loc.tsv`. Line 634 holds one bare LF in a CRLF file, so two rows are joined: `…mk_skill_assassin_opportunism	"Кот из дома - мыши идут убивать.	true\n…mk_skill_assassin_practice	…`. The text also has an unclosed `"`.
- This is a data defect. The adapter rejects the file as it should, since a round trip of a mixed file is not defined.
- Per the recommendation below, this file is not needed.

**b. What each part is.** Comparison is by key and exact text against current `ru` (mod) and `ru_origin` (vanilla).

| Part | File date | Rows | `mk_` keys (Cyrillic) | Matches | What it is |
| --- | --- | ---: | --- | --- | --- |
| `localisation/localisation.loc.tsv` | 2025-06-27 | 91,735 | 0 | `ru_origin`: 91,735 keys, 91,734 same text | **Vanilla Russian**, combined. An older copy of `ru_origin`. |
| `localisation/localisation_mk1212.loc.tsv` | 2025-06-27 | 119,557 | 16,404 (15,153) | `ru`: 119,404 keys, 118,219 same text. 0 rows with Ukrainian letters. | **The mod's Russian**, combined (vanilla plus mod). An older copy of `ru`. |
| `mk1212/` (188 tables) | 2025-08-11 | 80,290 | 16,103 (14,894) | Same 188 table names as en_old, and in 185 of them the same key set. | A per-table working copy, **partly Ukrainian**: 1,727 rows with Ukrainian-only letters (e.g. `Глава III: Піднесення імперії`) and 16,726 rows equal to `bases/uk`. Where it differs from the combined mod file (5,771 rows), current `ru` never agrees with it, and agrees with the combined file in 5,699. |
| `origin/` (181 tables) | 2025-07-01 | 79,539 | 16,219 (**5**) | 32,481 rows equal to en_old text | The mod's tables filled with vanilla Russian where vanilla has the key, and English elsewhere. Derived data, not a translation. |

**Recommended split**

- `refs/ru_old/` ← `localisation/localisation_mk1212.loc.tsv`, the mod's Russian.
- `refs/ru_origin_old/` ← `localisation/localisation.loc.tsv`, vanilla Russian.
- `mk1212/` and `origin/` are not imported as references. `mk1212/` mixes Russian and Ukrainian, and `origin/` is mostly English for mod rows. Keep them outside the project, or under `.cache/` if they are wanted for research.

**Caveats**

- The combined mod file is dated 2025-06-27, earlier than en_old (2025-08-09). It lacks 3,410 en_old keys, 294 of them `PLACEHOLDER`, mostly in `land_units` 1,117, `factions` 753 and `start_pos_regions` 372.
- So `ru_old` is close to the en_old version but not the same version. That is enough for a reference column. It should not be used to detect changes.

### 2. `bases/uk` against `sources/en_old`

- **All 81,180 uk keys exist in en_old, in the same table, by exact key.** No table is short.
- en_old has the same 188 files and 81,180 rows as the uk base, so **en_old is exactly the source version the uk base was made from**.
- All of the remaining gap is found in en_old, in the same table.
  - The gap is **879**, not 877: the 2 `mkscript_dilemmas` `…_islam_hajj` keys are clean in en_old and gained a stray CR in en. The earlier count stripped the CR.
  - Per table: `land_units` 737, `naval_units` 97, `unit_description_short_texts` 41, `mkscript_dilemmas` 2, `mkscript_effect_bundles` 2.

### 3. `en_old` → `en` by (table, key)

**Total: 80,180 unchanged, 121 changed, 2,025 new, 879 removed.** 20 of 196 tables are touched, and 8 of them are new tables. No table was removed. Of the 121 changed rows, 5 differ only in whitespace.

| Table | Unchanged | Changed | New | Removed |
| --- | ---: | ---: | ---: | ---: |
| `land_units` | 4,498 | 112 | 796 | 737 |
| `subtitles` (new table) | 0 | 0 | 357 | 0 |
| `battle_script_advice_strings` (new table) | 0 | 0 | 276 | 0 |
| `naval_units` | 124 | 0 | 137 | 97 |
| `political_parties` | 1,673 | 3 | 194 | 0 |
| `unit_description_short_texts` | 1,570 | 0 | 49 | 41 |
| `experience_triggers` (new table) | 0 | 0 | 78 | 0 |
| `regions_sea` (new table) | 0 | 0 | 60 | 0 |
| `multiplayer_faction_descriptions` (new table) | 0 | 0 | 40 | 0 |
| `factions` | 8,405 | 0 | 13 | 0 |
| `campaigns` | 6 | 2 | 4 | 0 |
| `empires` (new table) | 0 | 0 | 6 | 0 |
| `mkscript_dilemmas` | 40 | 0 | 4 | 2 |
| `diplomacy_strings` | 2,574 | 1 | 4 | 0 |
| `mkscript_cdir_events_dilemma_choice_details` | 102 | 0 | 4 | 0 |
| `mkscript_effect_bundles` | 343 | 1 | 0 | 2 |
| `mkscript_message_event_text` | 337 | 0 | 2 | 0 |
| `mission_text` | 1,975 | 1 | 0 | 0 |
| `start_pos_factions` | 887 | 1 | 0 | 0 |
| `unit_description_gameplay_texts` (new table) | 0 | 0 | 1 | 0 |
| **Total** | **80,180** | **121** | **2,025** | **879** |

**Matching renamed keys.**
- Matching the 879 removed keys by key parts (the rule decided above) gives 531 unique matches: the earlier 529 plus the 2 CR keys.
- Matching by identical old/new en text gives 311 unique matches, and 278 are ambiguous because names like "Dromund" repeat.
- Both rules agree on 277 rows, and 314 match by neither.
- So key parts stay the primary rule. An exact en text match can confirm a match. It is too ambiguous to be the only rule.

### 4. `ru_old` → `ru`, and `ru_origin_old` → `ru_origin`

The combined files were split into tables through the en ∪ en_old key index. Keys in no table are shown as `(no table)`.

- **`ru_old` (mod) → `ru`: 118,219 unchanged, 1,185 changed, 1,804 new, 153 removed.**
  - 38 of 154 tables are touched.
  - The largest changes: `building_culture_variants` 435 changed; `land_units` 397 changed, 796 new, 153 removed; `political_parties` 194 new; `naval_units` 137 new; `unit_description_short_texts` 66 changed, 49 new; `technologies` 41 changed; `mkscript_cdir_events_dilemma_choice_details` 37 changed; `effects` 35 changed; `quotes` 33 changed.
  - `(no table)` holds 41,776 unchanged, 9 changed and 591 new.
  - **Current `ru` keeps renamed keys.** It still has the old naval keys, such as `…mk_rus_naval_t1_ushkuinik`, beside the new ones, and only 153 keys were removed. The combined game file seems to accumulate keys. It is not a clean snapshot.
- **`ru_origin_old` (vanilla) → `ru_origin`: 91,734 unchanged, 1 changed (`uied_component_texts`), 11 new (all `(no table)`), 0 removed.** Vanilla Russian is effectively frozen.

### 5. Declaring a previous source version (approved by the owner on 2026-11-04 and applied to §4 and §10)

§10 "First import" now uses `made_from`, and the key-parts rename rule is part of the first import and of every update. The data folders were moved to the `versions/2025-08/` layout below. The parts of `ru_old` that are not used (`mk1212/`, `origin/`) moved to `data/.cache/ru_old_unused/`.

**Problem.** The uk base matches en_old exactly, not en.
- Importing it straight against en loses 879 rows to `_obsolete/`, of which 531 can be recovered by key parts.
- It also marks nothing as changed, because without the old source the 121 changed en rows cannot be told apart.
- §10 "First import" step 3 already allows this: import against the older source, then update.

**Proposed `project.yaml`**

```yaml
languages:
  source: en
  reference: [{ id: ru, lang: ru }, { id: ru_origin, lang: ru }]
  target: uk
versions:                       # older versions, oldest first; the current one is sources/ and refs/
  - id: 2025-08                 # free label, used in reports and in `origin`/flags
    sources: { en: versions/2025-08/sources/en }
    refs:                       # optional: only for the old/new reference columns in the diff view
      ru: versions/2025-08/refs/ru
      ru_origin: versions/2025-08/refs/ru_origin
bases:
  - name: uk
    folder: bases/uk
    made_from: 2025-08          # the source version this base was translated against; omitted = current
```

**Proposed §4 layout addition**

```text
  versions/<id>/sources/<lang>/   an older source version, immutable, used by the first import
  versions/<id>/refs/<ref-id>/    optional older references, for display only
```

**First import with `made_from`:**
1. Join the base to the source of its `made_from` version by exact key. On this data that is 81,180 of 81,180.
2. Set `sourceHash` from that old source.
3. Run the §10 update flow from that version to the current `sources/`:
   - unchanged rows stay `inherited`;
   - changed rows become `needs-review` (121);
   - rows whose key was renamed are matched by key parts and become `needs-review` with the flag `key-renamed` (531);
   - the rest go to `work/_obsolete/` (348);
   - new keys stay `untranslated` (2,025, minus the 531 matched).
4. Report these counts at load time.

**Why a `versions/` folder and not `sources/en_old`.**
- `sources/<lang>/` stays one folder per language for the current version, as §4 says, so a project never has two "en" sources.
- A version can hold several languages and references together, and more versions can be added later for a series of updates.
- After the first import, `versions/` is not needed for daily work.

**Folder moves if approved.** `data/sources/en_old` → `data/versions/2025-08/sources/en`, `localisation_mk1212.loc.tsv` → `data/versions/2025-08/refs/ru/text/localisation.loc.tsv`, and `localisation.loc.tsv` → `data/versions/2025-08/refs/ru_origin/text/localisation.loc.tsv`. With the current folder names, the same paths go into `project.yaml` unchanged, so the layout is a convention, not a requirement.

---

## 2026-11-04 · M1 follow-up 2: complete en source, remaining gap is key renames

The owner re-extracted the mod's en files. `sources/en` now has 196 loc files, with 82,326 rows and 82,290 distinct keys.

- `tw check` on all four folders: 386 files, 376,460 rows, 385 LF and 1 CRLF, round trip OK. The suite passes, 451 tests. The 3 stray-CR warnings are unchanged.
- Join, en against uk: 241 files on both sides. 8 loc tables and 270 other text files are only in en. **0 files are only in uk.**
- The en index has 36 ambiguous keys: vanilla tables and their `mkscript_*` copies.

| Ref, mapped through en | Mapped | Ambiguous | Unmapped |
| --- | ---: | ---: | ---: |
| `ru` (121,208 rows) | 78,106 | 36 | 43,102 |
| `ru_origin` (91,746 rows) | 51,021 | 33 | 40,725 |

**The gap of 28,352 uk keys with no en text is now down to 877**, all in 4 tables:

| Table | uk-only keys | en-only keys | Same key, parts reordered |
| --- | ---: | ---: | ---: |
| `land_units` | 737 | 796 | 529 (e.g. uk `mk_rus_naval_t1_ushkuinik`, en `mk_naval_rus_t1_ushkuinik`) |
| `naval_units` | 97 | 137 | 0 (ships renamed, e.g. uk `mk_oar_dromon_*`, en `mk_ship_t1_oar_dromon_*`) |
| `unit_description_short_texts` | 41 | 49 | 0 (same ship renames) |
| `mkscript_effect_bundles` | 2 | 0 | 0 (`reform_8`, `reform_9` no longer in en) |

- **Finding.** The uk base was made against an older mod version, in which the naval units had different keys.
- In 529 cases the old key has the same `_`-separated parts as exactly one new key, and no case matches more than one. The remaining 348 are real renames or removals.
- Under the first-import flow (§10), all 877 have no source key and go to `work/_obsolete/`, and the matching new en keys start `untranslated`.
- **Decided by the owner (2026-11-04), for M2b.** The first import also matches keys whose parts are only reordered.
  - Scope: a base key with no exact source key is matched to a source key in the same file when their `_`-separated parts are the same multiset.
  - Uniqueness: the match is used only if it is unique in both directions, meaning one base key and one source key, both otherwise unmatched.
  - Result: such a row imports its target with status `needs-review`, origin `base:<name>`, and the flag `key-renamed:<old key>`.
  - Everything else without a source key goes to `work/_obsolete/`, and those rows can be offered as suggestions for the new keys.
  - Expected on the current data: 529 matched, 348 to `_obsolete/`. The M2b acceptance test should check these counts.
  - This refines step 2 of the first-import flow in §10, so §10 is updated in M2b.

---

## 2026-11-04 · M1 follow-up: updated data, stray CRs, owner answers before M2

**Data update.** The owner added the mod's own en files and a vanilla ru reference.

| Folder | Loc files | Rows | Other text files |
| --- | ---: | ---: | --- |
| `sources/en` | 190 (was 171) | 54,936 | 155 `.lua`, 2 `.xml`, 1 `.html`, 1 `.txt` |
| `bases/uk` | 188 | 81,180 | 53 `.lua` |
| `refs/ru` (mod ru, combined) | 1 | 121,208 | 63 `.lua` |
| `refs/ru_origin` (vanilla ru, combined) | 1 | 91,746 | 1 `.xml` |

- `tw check` on all four folders reports 380 files, 349,070 rows, 379 LF and 1 CRLF, round trip OK.
- Join, en against uk:
  - 235 files on both sides.
  - Only in en: 8 loc tables, unchanged from before, plus 106 text files with no adapter yet.
  - Only in uk: 6 loc tables (`f2p_*` ×3, `names_royalty`, `old_fertility_levels`, `vo_unit_texts`).
- The en source set now has **11 ambiguous keys**: `mkscript_prologue_chapters`/`prologue_chapters` 6, `mkscript_uied_component_texts`/`uied_component_texts` 5. The corpus test now checks invariants instead of "no ambiguity".
- The combined refs, mapped through the en index:

| Ref | Rows | Mapped | Ambiguous | Unmapped | en keys with no ref row |
| --- | ---: | ---: | ---: | ---: | ---: |
| `ru` | 121,208 | 49,874 | 11 | 71,334 | 5,051 |
| `ru_origin` | 91,746 | 49,991 | 11 | 41,755 | 4,934 |

- `ru` and `ru_origin` share 90,132 keys, and 86,211 of those have identical text. 31,076 keys are only in `ru` and 1,614 only in `ru_origin`.

**Finding (open, owner).** **28,352 uk keys exist in no en file.** In `factions`, en has 2,703 rows and uk has 8,405. The figures for the other big tables are `names` 5,809 vs 10,930, `land_units` 1,117 vs 5,347 and `building_culture_variants` 1,538 vs 5,370, and 49 more tables have smaller gaps. 28,194 of those keys are in the mod's ru file. Most are mod content (`mk_*` keys). Either the mod's en text for them was not extracted, or these rows have no en original. With en as the only source, these rows have no source text and would drop out of the project.

**Stray CR (decided, within §5).** `sources/en` has 3 CR characters inside lines, in an LF file. Two are at the end of a key (`dilemmas_localised_*_mk_dilemma_islam_hajj\r` in `mkscript_dilemmas`) and one is at the end of a text (`..._unlawful_territory` in `mkscript_effect_bundles`). The first version of the reader rejected these files as mixed line endings. Now:
- A CR inside a line is data. It is kept and round-trips.
- Only a real line ending of the other kind is an error.
- The writer refuses a value that would make an LF line end in CR.
- `findStrayCr` lists such rows, and `tw check` prints them as `WARN`.

The keys are kept exactly as they are, CR included. The uk copy of `mkscript_dilemmas` is CRLF, so in uk the CR becomes part of the line ending and the key has no CR. As a result, those 2 keys do not join en to uk by exact key. M2 should flag them and leave them alone. Fixing them is a matter for the source data.

**Owner answers for M2**

1. "The original" in the M2 acceptance test is the en source, meaning vanilla en plus the mod's own en files. An export with `fill-source` and 10 edited rows must differ from `sources/en` in exactly those 10 rows (decided).
2. The missing tables were an extraction gap and are fixed. The key-level gap above is still open.
3. Work file name: `work/<target>/<path>.work.tsv`, for example `work/uk/text/db/names.work.tsv`. This keeps work files from being detected as game files (decided by the owner; §4 wording to be updated in M2).
4. Work files keep **one row per key, for all keys**, as §4 already says. The grid always shows every source row and filters by status, whatever the storage holds (decided by the owner).
5. `data/` is the development project. `project.yaml` goes there, and a sample is committed (decided).
6. `refs/ru_origin` (vanilla ru) beside `refs/ru` (mod ru): see the proposal below.

**Decided by the owner (2026-11-04), applied to §3 and §4 and to `Reference` and `Unit.refs` in `model.ts`.** §4 now also records the work-file name from answer 3 and "every key" from answer 4. §3 defined `refs` as a "map lang to text" and §4 uses `refs/<lang>/`. Two references in the same language would collide. The proposal is to give each reference an **id** (its folder name) and declare its language in `project.yaml`:
- `reference: [{ id: ru, lang: ru }, { id: ru_origin, lang: ru }]`;
- `Unit.refs` keyed by reference id;
- the folder stays `refs/<id>/`.

With that change, `ru_origin` can keep its name.

---

## 2026-11-04 · M1 core and `tw-loc-tsv` adapter: implementation decisions and results

**Results**

- The round-trip tests were written first and run against stubs: 398 tests failed. The adapter was written after that.
- The suite now passes: 421 tests in 5 files, about 1.7 s. Each `.loc.tsv` file is checked three ways: as it is on disk, as an LF copy and as a CRLF copy, with the copies made in memory. The corpus is `data/sources/en` (171 files), `data/bases/uk` (188), the combined `data/refs/ru/text/localisation.loc.tsv` (1, 20.7 MB) and `fixtures/` (6).
- `tw check data/sources/en data/bases/uk data/refs/ru` reported 360 files, 255,814 rows, 359 LF and 1 CRLF, round trip OK. The CRLF file is `bases/uk/text/db/mkscript_dilemmas.loc.tsv`. It is the only CRLF file, and no file mixes the two line endings.
- The §12 figures were confirmed by a test: 188 files and 81,180 rows in `bases/uk`.
- Join report from `tw join data/sources/en data/bases/uk`: 163 files on both sides.
  - Only in en (8): `battle_script_advice_strings`, `battlefield_buildings`, `empires`, `experience_triggers`, `multiplayer_faction_descriptions`, `regions_sea`, `subtitles`, `unit_description_gameplay_texts`.
  - Only in uk: 25 loc tables (`mkscript_*` ×19, `f2p_*` ×3, `names_royalty`, `old_fertility_levels`, `vo_unit_texts`) and 53 `.lua` files, which have no adapter until M6.
  - Ignored as non-text: 34 files in uk (31 `.cuf`, 1 `.png`, 2 `*.rpfm_reserved.*`).

**Decisions (decided, within the spec)**

1. **Layout.** This is a pnpm workspace. `packages/core` holds the models, the adapter contract, `tw-loc-tsv`, the work file, the key index and the join report. `packages/cli` holds the `tw` command, which only reads files and calls core. `apps/desktop` is not created yet; it belongs to M2.
2. **Toolchain.** TypeScript 7.0, Vitest 5.1, Node 24 and pnpm 12.16.1. pnpm is pinned in `packageManager`. Corepack's pnpm cache is broken on this machine, so I ran pnpm through `npx pnpm@12.16.1`. The CLI runs `.ts` directly through Node's built-in type stripping. That is why the code is restricted to erasable syntax (`erasableSyntaxOnly`), and there is no build step.
3. **Core purity is checked by the compiler.** `packages/core/tsconfig.json` has `types: []` and `lib: ES2023`, so an import of `node:*` or a DOM call fails the typecheck. Only `TextEncoder` and `TextDecoder` are declared, in `src/globals.d.ts`. Tests use a separate tsconfig that includes Node types.
4. **Adapter rows.** A row is `{ key, text, extra }`. `extra` holds every column after `text` by name, so for loc tables it holds `tooltip`. This is the `extra` field from §3.
5. **`tw-loc-tsv` envelope.** It holds the header columns, line 2 verbatim, the line ending (`lf` or `crlf`), whether there is a BOM, and whether the file ends with a newline. The reader is strict, so it can never silently fail to round-trip a file. It throws `FormatError`, with the line number, on any of these:
   - invalid UTF-8;
   - mixed line endings or a stray CR;
   - a row with the wrong number of columns, including an empty line;
   - a header that does not start with `key<TAB>text`;
   - a line 2 that does not start with `#Loc;`.

   The writer refuses tabs and line breaks inside values.
6. **Work file (§4).** It has the header line `key target status origin sourceHash note`. Values are written verbatim, with no quoting or escaping, because game text already writes line breaks as the two characters `\n`. A tab or a real line break in a value is therefore refused on write. Rows are sorted by UTF-16 code unit, which gives the same order on every machine and in every locale. Duplicate keys, an unknown `status` or `origin`, and leftover merge conflict markers (§10) are read errors. The writer always writes LF. The reader also accepts CRLF, because an autocrlf checkout produces it. Which rows go into a work file is decided in M2.
7. **`sourceHash`** is FNV-1a 64 over the UTF-8 bytes, written as 16 hex digits. It is pure TS. Hashing all 81,180 rows takes 0.36 s. It only has to detect a changed source for one key, so a cryptographic hash is not needed.
8. **Join report.** A pure function in core compares two lists of relative paths. Non-text files (`.cuf`, `.png`, `*.rpfm_reserved.*`) are listed separately and never count as "only on one side". Other text files, such as `.lua`, are reported, and the CLI marks them "no adapter yet".
9. **CI** (`.github/workflows/ci.yml`). The workflow clones the public reference mod into `data/bases/uk` and runs typecheck and tests with `TW_REQUIRE_DATA=1`, then `tw check`. Corpus suites skip when their folder is missing. `bases/uk` is the exception: with `TW_REQUIRE_DATA=1` it must exist, or the run fails. The en and ru folders are not public, so CI covers them only when they are provided. The repository has no git remote yet, so CI has never run.

---

## 2026-11-04 · M1 pre-code check: combined reference file `data/refs/ru/text/localisation.loc.tsv`

Checked with a throwaway script (scratchpad, not in the repo) before any code for the combined file.
Data: `data/sources/en` (171 loc files, 53,426 rows), `data/bases/uk` (188 loc files, 81,180 rows), the ru file (1 file, 121,208 rows).

**Format.** Same `tw-loc-tsv` shape as the per-file tables: header `key text tooltip`, line 2 `#Loc;1;text/localisation.loc` plus two empty columns, 3 columns on every row, LF, no BOM, trailing newline. So it is read by the same adapter.

**Are its keys globally unique?**

| Check | Result |
| --- | --- |
| Duplicate keys inside the ru file | **0** (121,208 rows, 121,208 distinct keys) |
| en: keys that occur in more than one table | **0** |
| uk: keys that occur in more than one table | 36 |
| en ∪ uk: keys whose table differs (ambiguous) | **48**, all pairs of a vanilla table and its mod copy: `fertility_levels`/`old_fertility_levels` 34, `prologue_chapters`/`mkscript_prologue_chapters` 6, `uied_component_texts`/`mkscript_uied_component_texts` 5, `effect_bundles`/`mkscript_effect_bundles` 2, `effects`/`mkscript_effects` 1 |

So the combined file itself has unique keys, and the source set (en) maps every key to exactly one table. Ambiguity appears only if base tables are added to the index.

**Can they be mapped to the per-file tables?**

| Index built from | ru keys mapped | ambiguous | unmapped |
| --- | ---: | ---: | ---: |
| source set (en) only, as §4 says | **48,378** (39.9%) | 0 | 72,830 |
| en ∪ uk | 78,060 (64.4%) | 48 | 43,148 |

- 29,682 ru keys exist only in uk tables, mostly the 25 tables that exist only in uk (`mkscript_*`, `f2p_*`, `names_royalty`, `old_fertility_levels`, `vo_unit_texts`).
- Most unmapped keys are vanilla game strings the mod never ships: `vo_context` 29,680, `vo_campaign` 5,684, `ui_component` 3,148, then a long tail.
- 5,048 en keys and 3,550 uk keys have no ru row. 16 ru rows have empty text, and §3 treats those as "no translation".
- The key prefix is the table stem in 98% of mapped keys (76,570 of 78,060). That is not reliable enough to map by prefix, so the mapping is by key only.
- The ru order is not grouped by table (327 table switches), so it cannot be split by position either.

**Decision (decided, within §4).** The combined file is read with `tw-loc-tsv`. Core splits it through a key index built from a list of tables. The caller passes the source set, as §4 says. Each ref row goes to every table that holds its key. A key with more than one table is flagged `ambiguous`, and a key with no table is flagged `unmapped`. The index takes any set of tables, so adding the bases to it later is a one-line change in the caller.

**Open (owner).** The en source set lacks 25 tables that the uk mod ships, and 8 en tables have no uk file (see the M1 join report). If the en folder is meant to be the complete source for the mod, it is missing the mod's own `mkscript_*` tables. With en alone, 29,682 ru rows that do match uk tables stay unmapped.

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
