// Ukrainian language pack for QA, SPEC §9 (M4). Loaded when the target language is `uk` (or
// style.yaml says `pack: uk`). The generic engine (qa.ts) knows nothing about Ukrainian.
//
// - Russian-only letters (ы, э, ъ, ё) in the target: error.
// - Latin letters mixed into a Cyrillic word (look-alikes such as Latin "i" or "o"): error.
// - Apostrophe form inside Cyrillic words: a typographic or look-alike apostrophe where style.yaml
//   asks for another one (replaces the generic apostrophe rule): warning.
// - The owner's forbidden-word list (error), with the wanted replacement and the correct forms
//   the stem also catches (`allow`). style.yaml adds to it.
// - Endings, so that find and replace can tell the forms of a word from its relatives.
// - Style defaults: quotes «», dash —, ellipsis … (one character), apostrophe '.
import { wordsIn } from '../discover.ts';
import type { Inflection } from '../inflect.ts';
import type { LanguagePack } from '../qa.ts';
import { blankMarkup } from '../replace.ts';

const RUSSIAN_ONLY = /[ыэъёЫЭЪЁ]/gu;
const CYRILLIC = /\p{Script=Cyrillic}/u;
const LATIN = /\p{Script=Latin}/u;
/** Characters used as an apostrophe in Ukrainian text, right or wrong. */
const APOSTROPHE_LIKE = "'’ʼ‘`´′";

const words = (list: string) => list.split(' ').map((e) => (e === '-' ? '' : e));
const VERB = ['ати аю аєш ає аємо аєте ають ав ала ало али ай аймо айте аючи авши ано', 'яти яю яєш яє яємо яєте яють яв яла яло яли яй яймо яйте яючи явши яно', 'увати ую уєш ує уємо уєте ують ував увала увало ували уй уймо уйте уючи увавши овано', 'ити ю у иш ить имо ите ять ать ив ила ило или и іть імо ячи ачи ивши ено', 'іти ію ієш іє іємо ієте іють ів іла іло іли ій іймо ійте іючи івши'];
/** Endings of nouns ("-": none), adjectives and verbs. Each line is one way to inflect. */
const INFLECTION: Inflection = [
  {
    vowel: true,
    alike: ['а я', 'у ю', 'и і ї', 'о е є', 'ом ем єм', 'ою ею єю', 'ові еві єві', 'ів їв ей', 'ам ям', 'ами ями', 'ах ях', '- ь й'].map(words),
    endings: words('- а я у ю і ї и о е є ь й ом ем єм ою ею єю ові еві єві ів їв ей ам ям ами ями ах ях'),
  },
  ...[
    'ок ка ку ком кові ки ків кам ками ках',
    'ка ки ці ку кою ко ок кам ками ках',
    'га ги зі гу гою го г гам гами гах',
    'ха хи сі ху хою хо х хам хами хах',
    'ець ця цю цем цеві ці ців цям цями цях ьця ьцю ьцем ьцеві ьці ьців ьцям ьцями ьцях',
    'ень ня ню нем неві ні нів ням нями нях',
    'ння нню нням нні ннями ннях нь',
    'ття ттю ттям тті ттями ттях ть',
    'ість ості істю остей остям остями остях',
    'янин янина янину янином янинові янині яни ян янам янами янах',
    'ий а е і ого ому им ої ій у ою их ими ім',
    'ій я є і ього ьому ім ьої ю ьою іх іми',
    ...VERB,
    ...VERB.map((v) => v.split(' ').map((e) => `${e}ся`).join(' ')),
  ].map((v) => ({ endings: words(v) })),
];

export const ukPack: LanguagePack = {
  id: 'uk',
  inflection: INFLECTION,
  style: { quotes: '«»', dash: '—', ellipsis: '…', apostrophe: "'" },
  forbidden: [
    // "слідуючи" (following, the adverbial participle of "слідувати") is correct: not the calque.
    { word: 'слідуючий', use: 'наступний', allow: ['слідуючи'] },
    { word: 'приймати участь', use: 'брати участь' },
    { word: 'на протязі', use: 'протягом' },
    { word: 'в залежності від', use: 'залежно від' },
    { word: 'міроприємство', use: 'захід' },
    { word: 'получати', use: 'отримувати' },
  ],
  rules: [
    {
      id: 'uk.russian-letters',
      severity: 'warning',
      language: true,
      check(u) {
        const found = [...blankMarkup(u.target).matchAll(RUSSIAN_ONLY)].map((m) => m[0]);
        return found.length > 0 ? [{ letters: [...new Set(found)].join(' ') }] : [];
      },
    },
    {
      id: 'uk.mixed-script',
      severity: 'warning',
      language: true,
      check(u) {
        const words = wordsIn(u.target)
          .map((w) => w.text)
          .filter((w) => CYRILLIC.test(w) && LATIN.test(w));
        return [...new Set(words)].map((word) => ({ word }));
      },
    },
    {
      id: 'apostrophe',
      severity: 'warning',
      check(u, ctx) {
        const want = ctx.settings.apostrophe;
        if (!want) return [];
        const found = [...blankMarkup(u.target).matchAll(/(?<=\p{Script=Cyrillic})(.)(?=\p{Script=Cyrillic})/gu)]
          .map((m) => m[1]!)
          .filter((c) => APOSTROPHE_LIKE.includes(c) && c !== want);
        return found.length > 0 ? [{ found: [...new Set(found)].join(' '), expected: want }] : [];
      },
    },
  ],
};
