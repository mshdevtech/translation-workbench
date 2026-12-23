// The cell editor's text (M8 item 5). Game text writes a line break as the two characters `\n`;
// the editor shows real line breaks, and core's editTarget turns them back into `\n` on save.
// A text that already holds a real line break is shown as it is, so nothing changes by opening it.

export function toEditor(text: string): string {
  return /\r|\n/.test(text) ? text : text.replaceAll('\\n', '\n');
}

/** What Enter does in the editor: save, save as reviewed (Ctrl), a new line (Shift), or nothing special. */
export function editorKey(e: { key: string; shiftKey: boolean; ctrlKey: boolean; altKey: boolean; metaKey: boolean; isComposing?: boolean }): 'save' | 'review' | 'newline' | 'cancel' | undefined {
  if (e.isComposing) return undefined;
  if (e.key === 'Escape') return 'cancel';
  if (e.key !== 'Enter') return undefined;
  if (e.shiftKey) return 'newline';
  if (e.altKey) return undefined;
  if (e.ctrlKey || e.metaKey) return 'review';
  return 'save';
}

/** The box's text as game text, for DeepL: real line breaks become `\n`, as on save. */
export function fromEditor(text: string): string {
  return text.replace(/\r\n|\r|\n/g, '\\n');
}
