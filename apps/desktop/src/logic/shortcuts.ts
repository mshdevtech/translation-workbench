// Keyboard shortcuts of the menu bar (M7 item 1), written as shown in the menu: "Ctrl+Shift+D",
// "Alt+Left", "F8", "Ctrl+,". Ctrl also matches the Command key on a Mac.

export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

const NAMES: Record<string, string> = { left: 'arrowleft', right: 'arrowright', up: 'arrowup', down: 'arrowdown', esc: 'escape' };

export function matches(shortcut: string, e: KeyLike): boolean {
  const parts = shortcut.split('+').map((p) => p.trim().toLowerCase());
  // "Ctrl++" would split into an empty last part: the key is "+".
  const key = parts.at(-1) === '' ? '+' : parts.at(-1)!;
  const mods = new Set(parts.slice(0, -1));
  const want = NAMES[key] ?? key;
  return (
    e.key.toLowerCase() === want &&
    (e.ctrlKey || e.metaKey) === mods.has('ctrl') &&
    e.shiftKey === mods.has('shift') &&
    e.altKey === mods.has('alt')
  );
}
