// Run after building. Each sample starts a fresh Node process, measuring
// from package load through parseSig return, excluding Node bootstrap.
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const inputs = { en: "Take 1 tablet at noon", th: "กิน 1 เม็ด ตอนเที่ยง" };
const [format,locale] = process.argv.slice(2);
if (format) {
  const require = createRequire(import.meta.url);
  const start = performance.now();
  const api = format === "cjs" ? require("../dist/index.cjs") : await import("../dist/index.js");
  const loaded = performance.now();
  api.parseSig(inputs[locale], {locale});
  const end = performance.now();
  console.log(JSON.stringify({load:loaded-start, first:end-loaded, total:end-start}));
} else {
  const file = fileURLToPath(import.meta.url);
  for (const format of ["cjs","esm"]) for (const locale of Object.keys(inputs)) {
    const samples = Array.from({length:5}, () => JSON.parse(execFileSync(
      process.execPath, [file,format,locale], {encoding:"utf8",env:{...process.env,NODE_DISABLE_COMPILE_CACHE:"1"}}
    )));
    const median = key => samples.map(row=>row[key]).sort((a,b)=>a-b)[2];
    console.log(JSON.stringify({format,locale,medianMs:{
      load:median("load"),first:median("first"),total:median("total")
    },samples}));
  }
}
