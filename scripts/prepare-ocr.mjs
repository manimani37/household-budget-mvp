import { createRequire } from "node:module";
import { copyFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const destination = new URL("../public/ocr/", import.meta.url);
await mkdir(destination, { recursive: true });

// Keep the runtime and the language files on the same origin as the PWA.
// Only the core variant supported by the device is fetched by the worker.
async function copy(pkg, relativePath, output) {
  const root = dirname(require.resolve(pkg + "/package.json"));
  await copyFile(join(root, relativePath), new URL(output, destination));
}
await copy("tesseract.js", "dist/worker.min.js", "worker.min.js");
await copy(
  "tesseract.js",
  "dist/worker.min.js.LICENSE.txt",
  "worker.min.js.LICENSE.txt",
);
await copy("tesseract.js-core", "LICENSE", "LICENSE.txt");
for (const variant of ["", "simd-", "relaxedsimd-"]) {
  const filename = "tesseract-core-" + variant + "lstm.wasm.js";
  await copy("tesseract.js-core", filename, filename);
}
for (const language of ["jpn", "eng"]) {
  const filename = language + ".traineddata.gz";
  await copy(
    "@tesseract.js-data/" + language,
    "4.0.0_best_int/" + filename,
    filename,
  );
}
