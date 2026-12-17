/** "Фото → PDF": the pages being prepared and the settings, kept in the browser. */

export type Corners = [number, number][];
export type Rotation = 0 | 90 | 180 | 270;

export type ScanPage = {
  id: string;
  name: string;
  fileId?: string;
  /** Sheet corners as fractions (top-left, top-right, bottom-right, bottom-left); null = whole photo. */
  corners: Corners | null;
  /** What automatic detection found (null: no sheet found), to go back to it. */
  detected?: Corners | null;
  rotate: Rotation;
  /** The photo upright (EXIF applied) as a stored JPEG, for the corner editor. */
  originalId?: string;
  /** Processed preview (a stored JPEG), refreshed when corners, rotation or settings change. */
  previewId?: string;
  /** A local picture shown until the preview is ready. */
  localUrl?: string;
  status: "uploading" | "detecting" | "ready" | "failed";
  error?: string;
};

export type Settings = {
  mode: "color" | "gray" | "bw" | "original";
  strength: number;
  a4: {
    orientation: "auto" | "portrait" | "landscape";
    fit: "fit" | "fill";
    margins: "none" | "narrow" | "normal";
    dpi: 150 | 300;
    size: "normal" | "small";
  };
};

export type ScanState = { pages: ScanPage[]; settings: Settings };

export const emptyScan: ScanState = {
  pages: [],
  settings: {
    mode: "color",
    strength: 0.6,
    a4: { orientation: "auto", fit: "fit", margins: "narrow", dpi: 300, size: "normal" },
  },
};

type NewPage = Omit<ScanPage, "corners" | "rotate"> & Partial<Pick<ScanPage, "corners" | "rotate">>;

export const addPage = (state: ScanState, page: NewPage): ScanState => ({
  ...state,
  pages: [...state.pages, { corners: null, rotate: 0, ...page }],
});

export const updatePage = (state: ScanState, id: string, change: Partial<ScanPage>): ScanState => ({
  ...state,
  pages: state.pages.map((p) => (p.id === id ? { ...p, ...change } : p)),
});

export function movePage(state: ScanState, from: number, to: number): ScanState {
  const pages = [...state.pages];
  const [page] = pages.splice(from, 1);
  pages.splice(to, 0, page);
  return { ...state, pages };
}

export const rotatePage = (state: ScanState, id: string, degrees: number): ScanState =>
  updatePage(state, id, {
    rotate: ((((state.pages.find((p) => p.id === id)?.rotate ?? 0) + degrees) % 360) + 360) % 360 as Rotation,
  });

export const removePage = (state: ScanState, id: string): ScanState => ({
  ...state,
  pages: state.pages.filter((p) => p.id !== id),
});

export const setSettings = (state: ScanState, change: Partial<Settings>): ScanState => ({
  ...state,
  settings: { ...state.settings, ...change },
});

export const readyPages = (state: ScanState) =>
  state.pages.filter((p): p is ScanPage & { fileId: string } => p.status === "ready" && !!p.fileId);

export function toBuildRequest(state: ScanState) {
  const { mode, strength, a4 } = state.settings;
  return {
    pages: readyPages(state).map((p) => ({ file_id: p.fileId, corners: p.corners, rotate: p.rotate })),
    mode,
    strength,
    a4,
  };
}
