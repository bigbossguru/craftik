/** «Пакетное кадрирование»: the pictures, the way to cut them and the output format. */
import type { components } from "@/shared/api/schema";

import type { Box } from "./box";

export type CropRequest = components["schemas"]["CropIn"];
export type Mode = "ratio" | "size" | "same";
export type RatioName = "1:1" | "4:3" | "3:2" | "16:9" | "a4" | "custom";
export type Format = "same" | "jpeg" | "png" | "webp";

export type CropItem = {
  id: string;
  name: string;
  fileId?: string;
  localUrl?: string;
  /** Size of the upright picture, once the browser has shown it. */
  width?: number;
  height?: number;
  /** A box the user set on this picture; null — centred by the ratio or size. */
  box: Box | null;
  status: "uploading" | "ready" | "failed";
  error?: string;
};

export type CropOptions = {
  mode: Mode;
  ratio: RatioName;
  /** Turn the ratio upright (3:2 → 2:3); a square and a custom ratio ignore it. */
  portrait: boolean;
  custom: [number, number];
  size: [number, number];
  /** "Same area": the box drawn on the first picture, for all of them. */
  shared: Box;
  format: Format;
};

export type CropState = { items: CropItem[]; options: CropOptions };

export const MAX_IMAGES = 50;

export const emptyCrop: CropState = {
  items: [],
  options: {
    mode: "ratio",
    ratio: "1:1",
    portrait: false,
    custom: [5, 4],
    size: [1080, 1080],
    shared: [0.1, 0.1, 0.9, 0.9],
    format: "same",
  },
};

const RATIOS: Record<Exclude<RatioName, "custom">, number> = {
  "1:1": 1,
  "4:3": 4 / 3,
  "3:2": 3 / 2,
  "16:9": 16 / 9,
  a4: Math.SQRT2,
};

/** Width / height of the box, in pixels; null — any shape ("same area"). */
export function boxRatio(o: CropOptions): number | null {
  if (o.mode === "same") return null;
  if (o.mode === "size") return o.size[0] / o.size[1];
  if (o.ratio === "custom") return o.custom[0] / o.custom[1];
  const base = RATIOS[o.ratio];
  return o.portrait ? 1 / base : base;
}

type NewItem = Pick<CropItem, "id" | "name"> & Partial<CropItem>;

export const addItem = (s: CropState, item: NewItem): CropState => ({
  ...s,
  items: [...s.items, { box: null, status: "uploading", ...item }],
});

export const updateItem = (s: CropState, id: string, change: Partial<CropItem>): CropState => ({
  ...s,
  items: s.items.map((i) => (i.id === id ? { ...i, ...change } : i)),
});

export const removeItem = (s: CropState, id: string): CropState => ({ ...s, items: s.items.filter((i) => i.id !== id) });

/** New options; a new box shape drops the boxes set by hand (they have the old shape). */
export function setOptions(s: CropState, change: Partial<CropOptions>): CropState {
  const options = { ...s.options, ...change };
  const reshaped = boxRatio(options) !== boxRatio(s.options);
  return { items: reshaped ? s.items.map((i) => ({ ...i, box: null })) : s.items, options };
}

export const readyItems = (s: CropState) => s.items.filter((i) => i.status === "ready" && i.fileId);

export function toCropRequest(s: CropState): CropRequest {
  const o = s.options;
  const images = readyItems(s).map((i) => {
    const box = o.mode === "same" ? o.shared : i.box;
    return box ? { file_id: i.fileId!, box } : { file_id: i.fileId! };
  });
  const request: CropRequest = { images, format: o.format };
  if (o.mode === "size") request.size = o.size;
  else if (o.mode === "ratio") request.ratio = boxRatio(o)!;
  return request;
}
