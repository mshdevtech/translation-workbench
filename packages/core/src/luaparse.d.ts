// Minimal types for luaparse 0.3 (it ships none). Only what the lua adapter uses.
declare module 'luaparse' {
  interface ParseOptions {
    ranges?: boolean;
    luaVersion?: '5.1' | '5.2' | '5.3' | 'LuaJIT';
    encodingMode?: 'none' | 'pseudo-latin1' | 'x-user-defined';
    comments?: boolean;
    scope?: boolean;
    /** Returns the parser with its `lex` instead of a tree. */
    wait?: boolean;
  }
  const luaparse: { parse(code: string, options?: ParseOptions): unknown };
  export default luaparse;
}
