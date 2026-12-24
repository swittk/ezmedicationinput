import {build} from "esbuild";
import {mkdir,writeFile} from "node:fs/promises";
import {resolve,join} from "node:path";
import {pathToFileURL} from "node:url";
import {isDeepStrictEqual} from "node:util";
import {createRequire} from "node:module";

// Compile and evaluate the stock vocabulary once, before either module format
// is bundled. Node loads this ordinary generated collection module; production
// imports only the three precomputed data modules selected by package.json.
const directory=resolve(".generated");
await mkdir(directory,{recursive:true});
const outfile=join(directory,"stock-collection.cjs");
await build({entryPoints:["build/collect-spellings.ts"],outfile,bundle:true,
  platform:"node",format:"cjs",conditions:["stock-capture"]});
const {spellings,thai,stockSymptoms,unpackSpelling}=createRequire(import.meta.url)(outfile);
if(!spellings.size) throw Error("Missing stock dictionary");
// Preserve an optional field explicitly set to undefined as well as Sets;
// JSON round-tripping an entire vocabulary silently loses such fields.
function literal(value){
  if(value===undefined)return "void 0";
  if(value===null||typeof value!=="object")return JSON.stringify(value);
  if(Array.isArray(value))return "["+value.map(literal).join(",")+"]";
  if(value instanceof Set)return "new Set("+literal(Array.from(value))+")";
  return "{"+Object.entries(value).map(([key,v])=>JSON.stringify(key)+":"+literal(v)).join(",")+"}";
}
async function writeData(file,original){
  const path=join(directory,file+".mjs");
  await writeFile(path,Object.entries(original).map(([name,v])=>"export const "+name+"="+literal(v)+";\n").join(""));
  const generated=await import(pathToFileURL(path).href);
  for(const [name,value] of Object.entries(original)){
    if(!isDeepStrictEqual(value,generated[name]))throw Error("Lossy stock vocabulary: "+name);
  }
}
await Promise.all([
  writeData("symptoms",{stockSymptoms}),
  writeData("thai",thai),
  writeFile(join(directory,"spellings.mjs"),generateSpellings(spellings))
]);

function generateSpellings(rows) {
  const shapes = new Map();
  const table = Object.create(null);
  for (const [id,tokens] of rows) {
    const surface = JSON.parse(id)[2];
    table[id] = tokens.map(token => {
      // Reuse text already present in the lookup key. Offsets refer to
      // UTF-16 code units, just like String.slice and the source lexer.
      const values = [];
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
  const fields=Array.from(shapes.keys(),s=>JSON.parse(s));
  // Thousands of different spellings have exactly the same lossless token
  // layout and offsets. Write each layout once, referenced by its lexical key.
  const programs=[],ids=new Map(),byKey=Object.create(null);
  for(const [id,program] of Object.entries(table)){
    const signature=JSON.stringify(program);
    let ref=ids.get(signature);
    if(ref===undefined){ref=programs.length;ids.set(signature,ref);programs.push(program);}
    byKey[id]=ref;
  }
  for(const [id,tokens] of rows){
    const surface=JSON.parse(id)[2];
    if(!isDeepStrictEqual(tokens,unpackSpelling(fields,programs[byKey[id]],surface))) throw Error("Lossy spelling "+id);
  }
  return 'import {compiledSpellingLexer} from "../src/lexer/compiled-spelling";\n' +
    'export const lexInput=compiledSpellingLexer('+JSON.stringify(fields)+','+JSON.stringify(programs)+','+JSON.stringify(byKey)+');\n';
}
