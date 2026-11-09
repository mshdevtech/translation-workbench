// M3b: core holds no interface text. What the UI shows comes from core as a code with parameters.
import { describe, expect, it } from 'vitest';
import {
  CoreError,
  FormatError,
  loadProject,
  messageOf,
  parsePairs,
  parseProjectYaml,
  ProjectConfigError,
  readWorkFile,
  twLocTsv,
} from '../src/index.ts';
import { MemFs } from './fs-helpers.ts';

const enc = (s: string) => new TextEncoder().encode(s);
const codeOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return messageOf(e);
  }
  return undefined;
};

describe('core messages are codes with parameters', () => {
  it('project.yaml problems come as codes, with the English text kept for developers', () => {
    try {
      parseProjectYaml('game: g\nlanguages: { source: en }\nfolders: []\ncolour: x\n');
      expect.unreachable();
    } catch (e) {
      const err = e as ProjectConfigError;
      expect(err).toBeInstanceOf(CoreError);
      expect(err.issues).toEqual(
        expect.arrayContaining([
          { code: 'config.unknownField', params: { field: 'colour' } },
          { code: 'config.invalidId', params: { field: 'languages.target' } },
          { code: 'config.emptyList', params: { field: 'folders' } },
        ]),
      );
      expect(err.problems.length).toBe(err.issues.length);
    }
  });

  it('file format errors carry a code, the line, and the file once located', () => {
    expect(codeOf(() => twLocTsv.read(enc('key\ttext\n#Loc;1;x\t\na\tb\tc\n')))).toEqual({ code: 'format.columns', params: { expected: 2, found: 3, line: 3 } });
    expect(codeOf(() => readWorkFile(enc('nope\n')))).toMatchObject({ code: 'format.workHeader', params: { line: 1 } });
    const located = new FormatError('format.notUtf8', {}, 'not valid UTF-8').inFile('text/db/a.loc.tsv');
    expect(messageOf(located)).toEqual({ code: 'format.notUtf8', params: { file: 'text/db/a.loc.tsv' } });
  });

  it('find-and-replace pair errors carry the line', () => {
    expect(codeOf(() => parsePairs('a = b\nnot a pair'))).toEqual({ code: 'replace.pairFormat', params: { line: 2 } });
  });

  it('load warnings are codes, and a missing project.yaml is a code too', async () => {
    const p = await loadProject(
      new MemFs({
        'project.yaml': 'game: g\nlanguages: { source: en, target: xx }\nfolders: [{ path: text, adapter: tw-loc-tsv }]\nbases: [{ name: b }]\n',
      }),
    );
    expect(p.report.warnings).toEqual([{ code: 'load.noWorkFiles', params: { base: 'b' } }]);
    await expect(loadProject(new MemFs({}))).rejects.toMatchObject({ code: 'project.noYaml' });
  });

  it('an unknown error becomes error.unexpected with its text as a detail', () => {
    expect(messageOf(new Error('boom'))).toEqual({ code: 'error.unexpected', params: { detail: 'boom' } });
  });
});
