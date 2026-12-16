/** Must match the API's CRAFTIK_MAX_UPLOAD_BYTES (90 MB): checked before sending. */
export const MAX_UPLOAD_BYTES = 94_371_840;

/** Error code for a file that would be rejected anyway, or null if it can be sent. */
export function rejectionFor(file: Pick<File, "size">): string | null {
  return file.size > MAX_UPLOAD_BYTES ? "file_too_large" : null;
}
