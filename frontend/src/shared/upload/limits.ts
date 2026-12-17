/** Must match the API's CRAFTIK_MAX_UPLOAD_BYTES (90 MB): checked before sending. */
export const MAX_UPLOAD_BYTES = 94_371_840;
/** Must match the API's CRAFTIK_MAX_IMAGE_BYTES (25 MB) for pictures. */
export const MAX_IMAGE_BYTES = 26_214_400;

/** Error code for a file that would be rejected anyway, or null if it can be sent. */
export function rejectionFor(file: Pick<File, "size" | "type">): string | null {
  if (file.size > MAX_UPLOAD_BYTES) return "file_too_large";
  if (file.type.startsWith("image/") && file.size > MAX_IMAGE_BYTES) return "image_too_large";
  return null;
}
