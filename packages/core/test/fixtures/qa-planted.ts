// M4 acceptance fixture (SPEC §11: "planted-error fixtures are all detected"). A small project
// with one planted problem per row for the generic QA engine, and the exact issues expected.
// English only (the generic engine is language-neutral; the Ukrainian pack has its own test).
// Target language `en-GB`: no language pack applies, style.yaml sets the typography.
import { sourceHash } from '../../src/index.ts';

const loc = (rows: string[]) => ['key\ttext\ttooltip', '#Loc;1;text/db/qa.loc\t\t', ...rows].join('\n') + '\n';
const WORK = 'key\ttarget\tstatus\torigin\tsourceHash\tnote\tprevSource\tflags';

interface Planted {
  key: string;
  source: string;
  target: string;
  status?: string;
  /** Expected rule ids, in rule order; [] means clean. */
  expect: string[];
}

export const PLANTED: Planted[] = [
  { key: 'ok', source: 'The chief rides at dawn.', target: 'The warlord rides at dawn.', expect: [] },
  { key: 'ok-inflected', source: 'Every chief agrees.', target: 'All the warlords agree.', expect: [] },
  { key: 'ok-markup', source: '[[col:red]]Iron[[/col]] %n men\\nmarch', target: '[[col:red]]Steel[[/col]] %n troops\\nadvance', expect: [] },
  { key: 'ok-placeholder', source: 'PLACEHOLDER', target: 'PLACEHOLDER', expect: [] },
  { key: 'untranslated', source: 'He said "go"...', target: '', status: 'untranslated', expect: [] },
  { key: 'markup-plus', source: 'Gain %n gold', target: 'Earn %+n gold', expect: ['markup-count'] },
  { key: 'markup-lost', source: '[[col:red]]Iron[[/col]] walls', target: 'Steel walls', expect: ['markup-count'] },
  { key: 'markup-break', source: 'One line\\nTwo lines', target: 'One row Two rows', expect: ['line-breaks'] },
  { key: 'markup-separator', source: 'Title||Description', target: 'Heading and text', expect: ['placeholder-count'] },
  { key: 'markup-order', source: '%n of %d soldiers', target: '%d soldiers: %n', expect: ['placeholder-order'] },
  { key: 'markup-open', source: '[[col:red]]Iron[[/col]] walls', target: '[[col:red]]Steel walls', expect: ['tag-broken'] },
  { key: 'markup-moved', source: '[[a:1]]One[[/a]] [[b:1]]two[[/b]]', target: '[[b:1]]Two[[/b]] [[a:1]]one[[/a]]', expect: ['markup-order'] },
  { key: 'ok-angle', source: '<Empty>', target: '<Nothing here>', expect: [] },
  { key: 'empty-target', source: 'Iron men', target: '', status: 'reviewed', expect: ['empty-target'] },
  { key: 'same-as-source', source: 'Ravenna harbour', target: 'Ravenna harbour', expect: ['same-as-source'] },
  { key: 'space-leading', source: 'Iron men', target: ' Steel troops', expect: ['space-leading'] },
  { key: 'space-trailing', source: 'Iron men', target: 'Steel troops ', expect: ['space-trailing'] },
  { key: 'space-double', source: 'Iron men', target: 'Steel  troops', expect: ['space-double'] },
  { key: 'length', source: 'A short sentence', target: 'A sentence that has grown far longer than the source text', expect: ['length'] },
  { key: 'forbidden-form', source: 'They used the roads', target: 'They utilized the roads', expect: ['forbidden'] },
  { key: 'forbidden-phrase', source: 'Go there and fight to win', target: 'Go there in order to win', expect: ['forbidden'] },
  { key: 'glossary', source: 'The chief rides at dawn.', target: 'The leader rides at dawn.', expect: ['glossary'] },
  { key: 'glossary-phrase', source: 'Public order rises.', target: 'Order rises.', expect: ['glossary'] },
  { key: 'quotes', source: 'He said “go”', target: 'He said "go"', expect: ['quotes'] },
  { key: 'dash', source: 'Iron — men', target: 'Steel - troops', expect: ['dash'] },
  { key: 'ellipsis', source: 'Wait…', target: 'Hold on...', expect: ['ellipsis'] },
  { key: 'apostrophe', source: 'The king’s men', target: "The ruler's troops", expect: ['apostrophe'] },
];

export const PLANTED_STYLE = `# Generic engine fixture (English).
quotes: "“”"
dash: "—"
ellipsis: "…"
apostrophe: "’"
length_ratio: 1.5
forbidden:
  - { word: utilize, use: use }
  - { word: in order to, use: to, exact: true }
`;

export const PLANTED_GLOSSARY = 'source\ttarget\tnote\nChief\tWarlord\ttitle\nPublic order\tCivic peace\tstat\n';

/** The project files; `style` and `extraRows` let a test vary the fixture. */
export function plantedFiles(options: { style?: string; rows?: Planted[] } = {}): Record<string, string> {
  const rows = options.rows ?? PLANTED;
  const work = rows
    .filter((r) => (r.status ?? 'edited') !== 'untranslated')
    .map((r) => `${r.key}\t${r.target}\t${r.status ?? 'edited'}\tmanual\t${sourceHash(r.source)}\t\t\t`)
    .sort();
  return {
    'project.yaml': 'game: t\nlanguages: { source: en, target: en-GB }\nfolders: [{ path: text, adapter: tw-loc-tsv }]\n',
    'sources/en/text/db/qa.loc.tsv': loc(rows.map((r) => `${r.key}\t${r.source}\t`)),
    'work/en-GB/text/db/qa.work.tsv': [WORK, ...work, ''].join('\n'),
    'style.yaml': options.style ?? PLANTED_STYLE,
    'glossary.tsv': PLANTED_GLOSSARY,
  };
}
