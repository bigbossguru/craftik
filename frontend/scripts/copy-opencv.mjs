// OpenCV.js next to the static site, as an ES module: the camera's detection worker imports
// /opencv.mjs only when the camera is opened, so the 13 MB never weigh on other pages.
// The package ships a UMD script; wrapped as a module it loads with a plain import — no eval,
// which the production Content-Security-Policy forbids (WebAssembly needs 'wasm-unsafe-eval').
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const source = readFileSync(require.resolve("@techstark/opencv-js/dist/opencv.js"), "utf8");
writeFileSync(
  "public/opencv.mjs",
  `const module = { exports: {} };\nconst exports = module.exports;\n${source}\nexport default module.exports;\n`,
);
rmSync("public/opencv.js", { force: true }); // the old copy
