import { build, type Plugin } from "esbuild";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";

// Only dictionary construction imports this virtual lexer. Patient input
// always goes through the live lexer, including the first parse.
function dictionaryLexer(contents: () => Promise<string>): Plugin {
  return { name: "stock-spellings", setup(b) {
    b.onResolve({ filter: /lexer\/lex$/ }, args =>
      /[/\\]src[/\\]composition[/\\](grammar[/\\]|language-surfaces\.ts$)/.test(args.importer)
        ? { path: "spellings", namespace: "dictionary" } : undefined);
    b.onLoad({ filter: /.*/, namespace: "dictionary" }, async () =>
      ({ contents: await contents(), resolveDir: process.cwd(), loader: "js" }));
  }};
}

const imports = `
import { lexInput as lex } from "./src/lexer/lex";
import { providerRevision } from "./src/native-callbacks";
function key(s,o) {
  if (o && Object.keys(o).some(k => k !== "locale")) return;
  return JSON.stringify([providerRevision, o && o.locale, s]);
}`;

// Execute the real stock installers in the build process. Store token
// fields in declaration order, preserving present-but-undefined properties.
async function compileSpellings() {
  const result = await build({
    stdin: {resolveDir: process.cwd(), contents: `
      import "./src/index";
      import {configuredFamily,families} from "./src/composition/registry";
      for (const locale of ["en","th"]) for (const f of families) configuredFamily(f,{locale});
    `},
    bundle: true, platform: "node", write: false,
    plugins: [dictionaryLexer(async () => imports + `
      export function lexInput(s,o) {
        const tokens=lex(s,o), id=key(s,o);
        if (id) record(id,tokens);
        return tokens;
      }`)]
  });
  const rows = new Map<string, Record<string,unknown>[]>();
  const run = new Function("require","record",result.outputFiles[0].text);
  run(createRequire(resolve("package.json")), (id:string, tokens:Record<string,unknown>[]) => {
    if (rows.has(id) && !isDeepStrictEqual(rows.get(id), tokens)) throw Error("Conflicting vocabulary " + id);
    rows.set(id,tokens);
  });
  if (!rows.size) throw Error("Missing stock dictionary");
  const shapes = new Map<string,number>();
  const table = Object.create(null);
  for (const [id,tokens] of rows) {
    const surface:string = JSON.parse(id)[2];
    table[id] = tokens.map(token => {
      // Reuse text already present in the lookup key. Offsets refer to
      // UTF-16 code units, just like String.slice and the source lexer.
      const values:unknown[] = [];
      const shape = JSON.stringify(Object.entries(token).map(([name,value]) => {
        if (value === undefined) return [name,"undefined"];
        if (value === surface) return [name,"surface"];
        if (typeof value === "string" && value.length && surface.includes(value)) {
          const start = surface.indexOf(value);
          values.push(start,start+value.length);
          return [name,"slice"];
        }
        values.push(value);
        return [name,"value"];
      }));
      if (!shapes.has(shape)) shapes.set(shape,shapes.size);
      return [shapes.get(shape), ...values];
    });
  }
  const data = JSON.stringify([Array.from(shapes.keys(),s=>JSON.parse(s)),table]);
  const decoder = `
    const [fields,table]=JSON.parse(${JSON.stringify(data)});
    function unpack(rows,surface) {
      return rows.map(row=>{
        const shape=fields[row[0]], token={};
        let i=1;
        for(const field of shape) {
          const kind=field[1];
          token[field[0]]=kind==="undefined"?undefined:kind==="surface"?surface:
            kind==="slice"?surface.slice(row[i++],row[i++]):row[i++];
        }
        return token;
      });
    }`;
  const decoded = new Function(decoder+"return id=>unpack(table[id],JSON.parse(id)[2])")();
  for (const [id,tokens] of rows) if (!isDeepStrictEqual(tokens,decoded(id))) throw Error("Lossy spelling " + id);
  return imports + decoder + `
    export function lexInput(s,o) {
      const row=table[key(s,o)];
      return row ? unpack(row,s) : lex(s,o);
    }`;
}

export function stockSpellingsPlugin(): Plugin {
  let source:Promise<string>|undefined;
  return dictionaryLexer(() => source ??= compileSpellings());
}
