// Copy OpenCV.js next to the static site: the camera's detection worker loads it from /opencv.js
// only when the camera is opened, so the 13 MB never weigh on other pages.
import { copyFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
copyFileSync(require.resolve("@techstark/opencv-js/dist/opencv.js"), "public/opencv.js");
