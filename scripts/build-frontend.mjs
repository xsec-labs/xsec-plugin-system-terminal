import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ENTRY = resolve(ROOT, "frontend-src/index.js");
const OUTPUT = resolve(ROOT, "com.xsec.desktop/frontend/index.js");
const CHECK_ONLY = process.argv.includes("--check");

const BANNER =
  "// Generated from frontend-src/ via `pnpm run build:frontend`. Do not edit directly.";

const FOOTER = `
export function activate(host) {
  return __xsecSystemTerminal.activate(host);
}
`;

async function buildBundle() {
  const result = await esbuild.build({
    entryPoints: [ENTRY],
    bundle: true,
    write: false,
    format: "iife",
    globalName: "__xsecSystemTerminal",
    platform: "browser",
    target: ["es2022"],
    minify: true,
    legalComments: "none",
    loader: { ".css": "text" },
    banner: { js: BANNER },
  });
  if (result.outputFiles.length !== 1) {
    throw new Error(`expected 1 bundle output, got ${result.outputFiles.length}`);
  }
  return `${result.outputFiles[0].text.trimEnd()}\n${FOOTER.trimStart()}`;
}

const bundle = await buildBundle();

if (CHECK_ONLY) {
  const current = readFileSync(OUTPUT, "utf8");
  if (current !== bundle) {
    console.error("com.xsec.desktop/frontend/index.js is out of sync with frontend-src/.");
    console.error("Run `pnpm run build:frontend` to regenerate it.");
    process.exit(1);
  }
  console.log(`frontend bundle in sync (${Buffer.byteLength(bundle)} bytes)`);
} else {
  mkdirSync(dirname(OUTPUT), { recursive: true });
  writeFileSync(OUTPUT, bundle, "utf8");
  console.log(`wrote ${OUTPUT} (${Buffer.byteLength(bundle)} bytes)`);
}
