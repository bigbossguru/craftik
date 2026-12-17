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
