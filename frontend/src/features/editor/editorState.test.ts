import { describe, expect, it } from "vitest";
import { addObject, editText, empty, moveObject, redo, toRequest, undo, type SpanRef } from "./editorState";

/** A span like Word writes it: a whole line with padding spaces; one char = 6 pt. */
const span = (text: string, y = 700): SpanRef => ({
  page: 0,
  text,
  y,
  size: 12,
  color: "#000000",
  bold: false,
  italic: false,
  char_x: Array.from({ length: text.length + 1 }, (_, i) => 90 + i * 6),
});

describe("editor state", () => {
  it("turns an edited line into the changed words only", () => {
    const line = span("г. Москва      16.12.2026  ");
    const s = editText(empty, line, "г. Москва      17.12.2026  ");
    // Whole tokens (a date, a sum): never half in the document's font and half in a
    // substitute, and the new value stays one piece of text for search and copy.
    expect(toRequest(s)).toEqual([
      { op: "replace_text", page: 0, x: 90 + 15 * 6, y: 700, old: "16.12.2026", text: "17.12.2026" },
    ]);
  });

  it("widens an insertion to the surrounding word or one neighbouring character", () => {
    expect(toRequest(editText(empty, span("ab"), "aXb"))).toEqual([
      { op: "replace_text", page: 0, x: 90, y: 700, old: "ab", text: "aXb" },
    ]);
    expect(toRequest(editText(empty, span("a b"), "a  b"))).toEqual([
      { op: "replace_text", page: 0, x: 90 + 6, y: 700, old: " ", text: "  " },
    ]);
  });

  it("keeps one operation per span however often it is edited", () => {
    const line = span("Иванова И. И.");
    let s = editText(empty, line, "Петрова И. И.");
    s = editText(s, line, "Сидорова И. И.");
    expect(toRequest(s)).toEqual([
      { op: "replace_text", page: 0, x: 90, y: 700, old: "Иванова", text: "Сидорова" },
    ]);
    expect(toRequest(editText(s, line, "Иванова И. И."))).toEqual([]);
  });

  it("deletes text with an empty replacement", () => {
    expect(toRequest(editText(empty, span("Итого"), ""))).toEqual([
      { op: "replace_text", page: 0, x: 90, y: 700, old: "Итого", text: "" },
    ]);
  });

  it("undoes and redoes", () => {
    const s = editText(editText(empty, span("a"), "b"), span("c", 680), "d");
    expect(toRequest(undo(s))).toHaveLength(1);
    expect(toRequest(redo(undo(s)))).toHaveLength(2);
    expect(toRequest(undo(undo(s)))).toEqual([]);
  });

  it("moves an added object without adding an operation", () => {
    let s = addObject(empty, { kind: "add_image", page: 0, rect: [10, 10, 60, 40], fileId: "f" });
    const id = s.edits[0].id;
    s = moveObject(s, id, [20, 30, 90, 70]);
    expect(toRequest(s)).toEqual([
      { op: "add_image", page: 0, rect: [20, 30, 90, 70], file_id: "f" },
    ]);
    expect(toRequest(undo(s))[0]).toMatchObject({ rect: [10, 10, 60, 40] });
  });
});

describe("several changes in one line", () => {
  it("become one operation per changed place, text between them untouched", () => {
    const line = span("с 01.12.2026 по 28.02.2027.");
    const ops = toRequest(editText(empty, line, "с 02.12.2026 по 31.03.2027."));
    expect(ops).toEqual([
      { op: "replace_text", page: 0, x: 90 + 2 * 6, y: 700, old: "01.12.2026", text: "02.12.2026" },
      { op: "replace_text", page: 0, x: 90 + 16 * 6, y: 700, old: "28.02.2027", text: "31.03.2027" },
    ]);
  });

  it("widens an insertion before the first word to that word", () => {
    expect(toRequest(editText(empty, span("abc"), "Xabc"))).toEqual([
      { op: "replace_text", page: 0, x: 90, y: 700, old: "abc", text: "Xabc" },
    ]);
  });
});

describe("request", () => {
  it("leaves out added texts left empty", () => {
    const s = addObject(empty, {
      kind: "add_text", page: 0, x: 10, y: 10, text: "  ", size: 12, color: "#000000",
      font: "sans", bold: false, italic: false,
    });
    expect(toRequest(s)).toEqual([]);
  });
});
