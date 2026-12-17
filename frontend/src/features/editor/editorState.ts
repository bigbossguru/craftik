/** Editor edits kept in the browser until "Сохранить": a list of operations with undo / redo.
 * Coordinates are PDF user space, as in the document structure from the server. */

export type Box = [number, number, number, number];

/** What the editor needs from a text span of the structure. */
export type SpanRef = {
  page: number;
  text: string;
  y: number;
  size: number;
  color: string;
  bold: boolean;
  italic: boolean;
  char_x: number[];
};

export type TextEdit = { kind: "text"; id: string; key: string; span: SpanRef; newText: string };
export type AddTextObject = {
  kind: "add_text";
  page: number;
  x: number;
  y: number;
  text: string;
  size: number;
  color: string;
  font: "sans" | "serif" | "mono";
  bold: boolean;
  italic: boolean;
};
export type AddImageObject = { kind: "add_image"; page: number; rect: Box; fileId: string; preview?: string };
export type DeleteImageObject = { kind: "delete_image"; page: number; xref: number; rect: Box };
export type PatchObject = { kind: "patch"; page: number; rect: Box; text: string; size?: number };
export type EditObject = AddTextObject | AddImageObject | DeleteImageObject | PatchObject;
export type Edit = TextEdit | (EditObject & { id: string });

export type EditorState = { edits: Edit[]; past: Edit[][]; future: Edit[][] };

export const empty: EditorState = { edits: [], past: [], future: [] };

const commit = (state: EditorState, edits: Edit[]): EditorState => ({
  edits,
  past: [...state.past, state.edits],
  future: [],
});

export const spanKey = (span: SpanRef) => `${span.page}:${span.char_x[0]}:${span.y}`;

/** Replace the whole text of a span; one operation per span however often it is edited. */
export function editText(state: EditorState, span: SpanRef, newText: string): EditorState {
  const key = spanKey(span);
  const index = state.edits.findIndex((e) => e.kind === "text" && e.key === key);
  const edits = state.edits.filter((_, i) => i !== index);
  if (newText !== span.text) {
    const id = index >= 0 ? state.edits[index].id : crypto.randomUUID();
    edits.splice(index >= 0 ? index : edits.length, 0, { kind: "text", id, key, span, newText });
  }
  return commit(state, edits);
}

export function addObject(state: EditorState, object: EditObject): EditorState {
  return commit(state, [...state.edits, { ...object, id: crypto.randomUUID() }]);
}

export function updateObject(state: EditorState, id: string, change: Partial<EditObject>): EditorState {
  return commit(
    state,
    state.edits.map((e) => (e.id === id && e.kind !== "text" ? ({ ...e, ...change } as Edit) : e)),
  );
}

export const moveObject = (state: EditorState, id: string, rect: Box) =>
  updateObject(state, id, { rect } as Partial<EditObject>);

export function removeEdit(state: EditorState, id: string): EditorState {
  return commit(state, state.edits.filter((e) => e.id !== id));
}

export function undo(state: EditorState): EditorState {
  if (!state.past.length) return state;
  return {
    edits: state.past[state.past.length - 1],
    past: state.past.slice(0, -1),
    future: [state.edits, ...state.future],
  };
}

export function redo(state: EditorState): EditorState {
  if (!state.future.length) return state;
  return { edits: state.future[0], past: [...state.past, state.edits], future: state.future.slice(1) };
}

const isWord = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);

/** The changed part of a line, widened to whole words (never empty). */
export function changedRange(oldText: string, newText: string) {
  let start = 0;
  while (start < oldText.length && start < newText.length && oldText[start] === newText[start]) start++;
  let tail = 0;
  while (
    tail < oldText.length - start &&
    tail < newText.length - start &&
    oldText[oldText.length - 1 - tail] === newText[newText.length - 1 - tail]
  )
    tail++;
  let end = oldText.length - tail;
  while (start > 0 && isWord(oldText[start - 1]) && (start === end || isWord(oldText[start]))) start--;
  while (end < oldText.length && isWord(oldText[end]) && isWord(oldText[end - 1])) end++;
  if (start === end) {
    if (start > 0) start--;
    else end++;
  }
  const after = oldText.length - end;
  return { start, end, text: newText.slice(start, newText.length - after) };
}

export function toRequest(state: EditorState) {
  return state.edits.map((e) => {
    switch (e.kind) {
      case "text": {
        const { start, end, text } = changedRange(e.span.text, e.newText);
        return {
          op: "replace_text" as const,
          page: e.span.page,
          x: e.span.char_x[start],
          y: e.span.y,
          old: e.span.text.slice(start, end),
          text,
        };
      }
      case "add_text": {
        const { kind: _, id: __, ...rest } = e;
        return { op: "add_text" as const, ...rest };
      }
      case "add_image":
        return { op: "add_image" as const, page: e.page, rect: e.rect, file_id: e.fileId };
      case "delete_image":
        return { op: "delete_image" as const, page: e.page, xref: e.xref };
      case "patch":
        return {
          op: "patch" as const,
          page: e.page,
          rect: e.rect,
          text: e.text,
          ...(e.size ? { size: e.size } : {}),
        };
    }
  });
}
