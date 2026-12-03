/** Build the website SDK into public/sdk/v1 and report sizes. */
import { build } from "esbuild";
import { gzipSync } from "node:zlib";
import { readFileSync, statSync } from "node:fs";

const out = "public/sdk/v1";
const common = { bundle: true, minify: true, format: "iife" as const, target: ["es2019"], legalComments: "none" as const, sourcemap: false };

async function main() {
  await build({ ...common, entryPoints: ["sdk/loader.ts"], outfile: `${out}/signal.js` });
  await build({ ...common, entryPoints: ["sdk/render.ts"], outfile: `${out}/render.js` });
  for (const f of ["signal.js", "render.js"]) {
    const p = `${out}/${f}`;
    const raw = statSync(p).size;
    const gz = gzipSync(readFileSync(p)).length;
    console.log(`${f}: ${(raw / 1024).toFixed(1)} KB minified, ${(gz / 1024).toFixed(1)} KB gzipped`);
    if (f === "signal.js" && raw > 20 * 1024) {
      console.error("Loader exceeds the 20 KB budget");
      process.exit(1);
    }
  }
}
main();
