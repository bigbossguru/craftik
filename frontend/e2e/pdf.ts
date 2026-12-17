import type { APIRequestContext } from "@playwright/test";

/** Download a stored PDF and read each page's heading ("Страница N") and rotation. */
export async function readPages(request: APIRequestContext, href: string) {
  const response = await request.get(href);
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf = await getDocument({ data: new Uint8Array(await response.body()) }).promise;
  const pages: { title: string; rotate: number }[] = [];
  for (let n = 1; n <= pdf.numPages; n += 1) {
    const page = await pdf.getPage(n);
    const text = (await page.getTextContent()).items.map((i) => ("str" in i ? i.str : "")).join(" ");
    pages.push({ title: text.match(/Страница \d/)?.[0] ?? "", rotate: page.rotate });
  }
  return pages;
}

/** Download a stored PDF and return the text of one page, whitespace normalised. */
export async function readText(request: APIRequestContext, href: string, page = 1) {
  const response = await request.get(href);
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf = await getDocument({ data: new Uint8Array(await response.body()) }).promise;
  const content = await (await pdf.getPage(page)).getTextContent();
  // In reading order (top to bottom, left to right), as a person sees the page:
  // replaced text sits at the end of the content stream.
  const items = content.items.flatMap((i) => ("str" in i ? [i] : []));
  items.sort((a, b) => b.transform[5] - a.transform[5] || a.transform[4] - b.transform[4]);
  return items.map((i) => i.str).join(" ").replace(/\s+/g, " ");
}

/** Download a stored PDF and return each page's size in points, as [width, height]. */
export async function readSizes(request: APIRequestContext, href: string) {
  const response = await request.get(href);
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf = await getDocument({ data: new Uint8Array(await response.body()) }).promise;
  const sizes: [number, number][] = [];
  for (let n = 1; n <= pdf.numPages; n += 1) {
    const { width, height } = (await pdf.getPage(n)).getViewport({ scale: 1 });
    sizes.push([Math.round(width), Math.round(height)]);
  }
  return sizes;
}
