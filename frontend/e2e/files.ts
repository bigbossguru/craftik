import type { APIRequestContext } from "@playwright/test";

/** Download a stored file as bytes. */
export async function download(request: APIRequestContext, href: string) {
  return Buffer.from(await (await request.get(href)).body());
}

/** Frames in a GIF and their pauses (ms): one graphic control extension per frame. */
export function gifFrames(gif: Buffer) {
  const delays: number[] = [];
  for (let i = gif.indexOf("GIF") + 13; i < gif.length - 7; i += 1) {
    if (gif[i] === 0x21 && gif[i + 1] === 0xf9 && gif[i + 2] === 0x04) delays.push(gif.readUInt16LE(i + 4) * 10);
  }
  return delays;
}

/** Files in a ZIP whose entries are stored uncompressed, as name → bytes. */
export function storedZip(zip: Buffer) {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let at = zip.readUInt32LE(end + 16); // central directory
  const files = new Map<string, Buffer>();
  for (let n = zip.readUInt16LE(end + 10); n > 0; n -= 1) {
    const size = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const skip = nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    const name = zip.subarray(at + 46, at + 46 + nameLength).toString("utf8");
    const local = zip.readUInt32LE(at + 42);
    const data = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    files.set(name, zip.subarray(data, data + size));
    at += 46 + skip;
  }
  return files;
}

/** Width and height of a PNG. */
export const pngSize = (png: Buffer) => [png.readUInt32BE(16), png.readUInt32BE(20)];
