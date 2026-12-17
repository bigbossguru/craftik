// Print HTML documents to PDF with Chromium (the engine behind "Print to PDF" and Google Docs).
// Usage (Playwright comes from the frontend):
//   NODE_PATH=../frontend/node_modules node tools/corpus/html_to_pdf.cjs <pdf_dir> [ru|cs]
const path = require("node:path");
const { chromium } = require("@playwright/test");

const FONTS = [
  "Arial", "Times New Roman", "Calibri", "Georgia",
  "Verdana", "Tahoma", "Segoe UI", "Courier New",
];

function html(font, i) {
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><style>
  body { font-family: '${font}'; font-size: ${11 + (i % 3)}pt; margin: 2cm; color: #111; }
  h1 { font-size: 15pt; text-align: center; }
  table { border-collapse: collapse; width: 100%; margin: 12pt 0; }
  td, th { border: 1px solid #000; padding: 3pt 6pt; }
  .row { display: flex; justify-content: space-between; }
  .accent { color: #1f4e9c; }
  </style></head><body>
  <h1>АКТ № ${50 + i} сдачи-приёмки работ</h1>
  <div class="row"><span>г. Санкт-Петербург</span><span>16.12.2026</span></div>
  <p>Исполнитель ООО «Vector Systems» в лице директора Сидорова Петра Алексеевича и
  Заказчик АО «Северный ветер» составили настоящий акт о том, что работы по договору
  № 42/2026 от 01.11.2026 выполнены в срок до 15.12.2026.</p>
  <table>
    <tr><th>№</th><th>Наименование</th><th>Сумма, руб.</th></tr>
    <tr><td>1</td><td>Проектирование</td><td>1 234 567,89</td></tr>
    <tr><td>2</td><td>Integration testing</td><td>98 765,43</td></tr>
  </table>
  <p class="accent">Итого: 1 333 333,32 руб. Претензий стороны не имеют.</p>
  <p>Contact: support@example.com, phone +7 (812) 765-43-21.</p>
  <div class="row"><span>Исполнитель ______ П. А. Сидоров</span><span>Заказчик ______ Е. В. Орлова</span></div>
  </body></html>`;
}

const FONTS_CS = ["Arial", "Times New Roman", "Verdana"];

function htmlCs(font, i) {
  return `<!doctype html><html lang="cs"><head><meta charset="utf-8"><style>
  body { font-family: '${font}'; font-size: ${11 + (i % 2)}pt; margin: 2cm; color: #111; }
  h1 { font-size: 15pt; text-align: center; }
  table { border-collapse: collapse; width: 100%; margin: 12pt 0; }
  td, th { border: 1px solid #000; padding: 3pt 6pt; }
  .row { display: flex; justify-content: space-between; }
  .accent { color: #1f4e9c; }
  </style></head><body>
  <h1>PŘEDÁVACÍ PROTOKOL č. ${50 + i}/2026</h1>
  <div class="row"><span>V Brně</span><span>dne 16. 12. 2026</span></div>
  <p>Zhotovitel Vector Systems a.s., zastoupený panem Tomášem Dvořákem, a objednatel
  Severní vítr s.r.o., zastoupený paní Janou Procházkovou, potvrzují, že dílo podle
  smlouvy č. 42/2026 ze dne 01.11.2026 bylo předáno do 15.12.2026.</p>
  <table>
    <tr><th>č.</th><th>Položka</th><th>Částka, Kč</th></tr>
    <tr><td>1</td><td>Projektování</td><td>1 234 567,89</td></tr>
    <tr><td>2</td><td>Integration testing</td><td>98 765,43</td></tr>
  </table>
  <p class="accent">Celkem: 1 333 333,32 Kč. Strany nemají žádné výhrady.</p>
  <p>Kontakt: podpora@example.cz, tel. +420 543 210 987.</p>
  <div class="row"><span>Zhotovitel ______ T. Dvořák</span><span>Objednatel ______ J. Procházková</span></div>
  </body></html>`;
}

(async () => {
  const out = process.argv[2];
  if (process.argv[3] === "cs") {
    const browser = await chromium.launch();
    const page = await browser.newPage();
    for (const [i, font] of FONTS_CS.entries()) {
      await page.setContent(htmlCs(font, i));
      const slug = font.toLowerCase().replace(/ /g, "-");
      const file = path.join(out, `chromium-cs-${String(i).padStart(2, "0")}-${slug}.pdf`);
      await page.pdf({ path: file, format: "A4", printBackground: true });
      console.log("printed", path.basename(file));
    }
    await browser.close();
    return;
  }
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const [i, font] of FONTS.entries()) {
    await page.setContent(html(font, i));
    const slug = font.toLowerCase().replace(/ /g, "-");
    const file = path.join(out, `chromium-${String(i).padStart(2, "0")}-${slug}.pdf`);
    await page.pdf({ path: file, format: "A4", printBackground: true });
    console.log("printed", path.basename(file));
  }
  await browser.close();
})();
