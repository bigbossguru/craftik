import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Copied from pdfjs-dist by scripts/copy-pdf-worker.mjs.
    "public/pdf.worker.min.mjs",
    // Copied from @techstark/opencv-js by scripts/copy-opencv.mjs.
    "public/opencv.js",
    "public/opencv.mjs",
  ]),
]);

export default eslintConfig;
