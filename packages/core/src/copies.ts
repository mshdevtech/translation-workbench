// Long texts whose "translation" is a copy of the original (§9 "Consistency"). An earlier translation
// often ships the original where nobody translated it, and such a row counts as translated. Short
// texts are left out: a name is often right as it is (the QA rule same-as-source lists those).
import type { Unit } from './model.ts';
import type { Project } from './project.ts';
import { blankMarkup } from './replace.ts';

/** From this many words (of three letters or more) a text is a sentence, not a name. */
const MIN_WORDS = 6;
const WORD = /\p{L}{3,}/gu;

/** True when the text is the original itself and long enough to need a translation. */
export function isLongCopy(source: string, text: string): boolean {
  return text !== '' && text.trim() === source.trim() && (blankMarkup(source).match(WORD) ?? []).length >= MIN_WORDS;
}

/** Copies the user has not decided about: not kept as is, and the QA finding not accepted. */
export function longCopies(project: Pick<Project, 'files'>): Unit[] {
  return project.files.flatMap((f) =>
    f.units.filter((u) => isLongCopy(u.source, u.target) && !u.flags.some((x) => x === 'keep-as-is' || x.startsWith('qa-ok:same-as-source:'))),
  );
}
