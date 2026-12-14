// Language packs for QA (SPEC §9), by id. A pack is chosen by the target language or by
// `pack:` in style.yaml. A new language adds a module here; the engine does not change.
import type { LanguagePack } from '../qa.ts';
import { ukPack } from './uk.ts';

export const PACKS: Record<string, LanguagePack> = { uk: ukPack };
