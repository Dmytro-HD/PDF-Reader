import { build } from "esbuild";
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
const require = createRequire(import.meta.url);
const root = path.dirname(require.resolve("pdfjs-dist/package.json"));
const resources = {};
for (const folder of ["cmaps", "standard_fonts", "wasm"]) {
  for (const name of await readdir(path.join(root, folder))) {
    if (/\.(bcmap|pfb|ttf|wasm|icc|bin)$/.test(name)) {
      resources[`${folder}/${name}`] = (
        await readFile(path.join(root, folder, name))
      ).toString("base64");
    }
  }
}
const worker = await readFile(
  path.join(root, "legacy/build/pdf.worker.mjs"),
  "utf8",
);
const result = await build({
  entryPoints: ["viewer/index.ts"],
  bundle: true,
  write: false,
  format: "iife",
  target: ["chrome110", "safari16.4"],
  minify: true,
  legalComments: "inline",
  define: {
    PDF_WORKER_SOURCE: JSON.stringify(worker),
    PDF_RESOURCES: JSON.stringify(resources),
  },
});
const css = await readFile("viewer/style.css", "utf8");
const code = result.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const html = `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; worker-src blob:; connect-src file: blob:; style-src 'unsafe-inline'; font-src blob: data:; img-src blob: data:;"><style>${css}</style></head><body><div id="status" role="status">Готуємо читач…</div><main id="pages" aria-label="Сторінки PDF"></main><div id="zoom" role="status" hidden></div><script>${code}</script></body></html>`;
await mkdir("assets/pdf-viewer", { recursive: true });
await writeFile("assets/pdf-viewer/reader.html", html);
// Keep upstream notices alongside the generated asset.
await writeFile(
  "assets/pdf-viewer/PDFJS-LICENSE",
  await readFile(path.join(root, "LICENSE")),
);
console.log(
  `Offline viewer: ${(Buffer.byteLength(html) / 1024 / 1024).toFixed(1)} MB, ${Object.keys(resources).length} embedded resources`,
);
