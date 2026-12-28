// 把 pdf.js 的 worker 與 CMap（中日韓字型對照表）複製到 public/pdfjs，供瀏覽器按需載入
import { cpSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = dirname(require.resolve("pdfjs-dist/package.json"));
const out = join(process.cwd(), "public", "pdfjs");

mkdirSync(out, { recursive: true });
cpSync(join(root, "build", "pdf.worker.min.mjs"), join(out, "pdf.worker.min.mjs"));
cpSync(join(root, "cmaps"), join(out, "cmaps"), { recursive: true });
console.log("pdfjs assets copied to public/pdfjs");
