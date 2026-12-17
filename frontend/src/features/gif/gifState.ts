/** «Создать GIF»: the frames and the settings, kept in the browser. */
import type { components } from "@/shared/api/schema";

export type GifSettings = components["schemas"]["GifSettings"];
export type GifRequest = components["schemas"]["GifIn"];

export type GifFrame = {
  id: string;
  name: string;
  fileId?: string;
  /** A local picture for the thumbnail (browsers other than Safari cannot show HEIC). */
  localUrl?: string;
  /** Own pause after this frame, ms; null — the shared one. */
  delayMs: number | null;
  status: "uploading" | "ready" | "failed";
  error?: string;
};

export type GifState = { frames: GifFrame[]; settings: Required<GifSettings> };

export const MAX_FRAMES = 200;

export const emptyGif: GifState = {
  frames: [],
  settings: {
    delay_ms: 500,
    repeat: 0,
    direction: "forward",
    width: 480,
    fit: "pad",
    background: "#ffffff",
    quality: "balanced",
  },
};

type NewFrame = Pick<GifFrame, "id" | "name"> & Partial<GifFrame>;

export const addFrame = (state: GifState, frame: NewFrame): GifState => ({
  ...state,
  frames: [...state.frames, { delayMs: null, status: "uploading", ...frame }],
});

export const updateFrame = (state: GifState, id: string, change: Partial<GifFrame>): GifState => ({
  ...state,
  frames: state.frames.map((f) => (f.id === id ? { ...f, ...change } : f)),
});

export const setFrameDelay = (state: GifState, id: string, delayMs: number | null) =>
  updateFrame(state, id, { delayMs });

export function moveFrame(state: GifState, from: number, to: number): GifState {
  const frames = [...state.frames];
  const [moved] = frames.splice(from, 1);
  frames.splice(to, 0, moved);
  return { ...state, frames };
}

export const removeFrame = (state: GifState, id: string): GifState => ({
  ...state,
  frames: state.frames.filter((f) => f.id !== id),
});

export const setSettings = (state: GifState, change: Partial<GifSettings>): GifState => ({
  ...state,
  settings: { ...state.settings, ...change },
});

export const readyFrames = (state: GifState) => state.frames.filter((f) => f.status === "ready" && f.fileId);

export const canBuild = (state: GifState) =>
  readyFrames(state).length >= 2 && !state.frames.some((f) => f.status === "uploading");

export function toRequest(state: GifState): GifRequest {
  return {
    frames: readyFrames(state).map((f) => (f.delayMs ? { file_id: f.fileId!, delay_ms: f.delayMs } : { file_id: f.fileId! })),
    settings: state.settings,
  };
}
