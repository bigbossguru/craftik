/** Photos are shrunk in the browser before upload: 300 DPI on A4 is all a page needs, and
 * phones upload 3-5 times less. HEIC is sent as is (Chrome cannot decode it). */

export const MAX_SIDE = 3508;

export function fitInside(width: number, height: number, max = MAX_SIDE) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

const isHeic = (file: File) => /hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);

export async function preparePhoto(file: File): Promise<File> {
  if (isHeic(file) || typeof OffscreenCanvas === "undefined") return file;
  try {
    // "from-image": the picture is turned as the camera's EXIF says, then saved upright.
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const { width, height } = fitInside(bitmap.width, bitmap.height);
    if (width === bitmap.width && file.type === "image/jpeg") return file;
    const canvas = new OffscreenCanvas(width, height);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 });
    return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file; // the server reads what the browser could not
  }
}
