/** Page edits kept in the browser until "Сохранить": order, rotation, deletion, undo.
 * Pages are identified by their index in the original file. */

export type EditedPage = { index: number; rotate: number };
export type PageEdits = { pages: EditedPage[]; history: EditedPage[][] };

export const initial = (count: number): PageEdits => ({
  pages: Array.from({ length: count }, (_, index) => ({ index, rotate: 0 })),
  history: [],
});

const commit = (state: PageEdits, pages: EditedPage[]): PageEdits => ({
  pages,
  history: [...state.history, state.pages],
});

export function rotate(state: PageEdits, indices: number[], degrees: number): PageEdits {
  const chosen = new Set(indices);
  return commit(
    state,
    state.pages.map((p) =>
      chosen.has(p.index) ? { ...p, rotate: (((p.rotate + degrees) % 360) + 360) % 360 } : p,
    ),
  );
}

export function move(state: PageEdits, from: number, to: number): PageEdits {
  if (from === to) return state;
  const pages = [...state.pages];
  const [page] = pages.splice(from, 1);
  pages.splice(to, 0, page);
  return commit(state, pages);
}

export const canRemove = (state: PageEdits, indices: number[]) =>
  state.pages.some((p) => !indices.includes(p.index));

/** Removing every page is refused: a PDF needs at least one. */
export function remove(state: PageEdits, indices: number[]): PageEdits {
  if (!canRemove(state, indices)) return state;
  return commit(
    state,
    state.pages.filter((p) => !indices.includes(p.index)),
  );
}

export function undo(state: PageEdits): PageEdits {
  if (!state.history.length) return state;
  return { pages: state.history[state.history.length - 1], history: state.history.slice(0, -1) };
}

export const toRequest = (state: PageEdits) => ({
  pages: state.pages.map(({ index, rotate }) => ({ index, rotate: rotate as 0 | 90 | 180 | 270 })),
});
