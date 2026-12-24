// Reports the actual default installation. Do not infer correctness from source coverage.
import {buildSync} from "esbuild";
import {createRequire} from "node:module";
import path from "node:path";
const cwd=process.cwd(),require=createRequire(path.resolve(cwd,"package.json"));
const {text}=buildSync({absWorkingDir:cwd,stdin:{contents:'export {families,configuredFamily} from "./src/composition/registry";export {checkBoundedGrammar,checkLexicalWork,hasLexicalMapping} from "./src/composition/bounded";',resolveDir:cwd},bundle:true,platform:"node",format:"cjs",write:false}).outputFiles[0];
const module={exports:{}};Function("module","exports","require",text)(module,module.exports,require);
const {families:declarations,configuredFamily,checkBoundedGrammar,checkLexicalWork,hasLexicalMapping}=module.exports;
const locale=process.argv.find(a=>a.startsWith("--locale="))?.slice(9);
const families=locale?declarations.map(f=>configuredFamily(f,{locale})):declarations;
const grammar={lexicalPorts:families.flatMap(f=>f.lexicalPorts),phraseRules:families.flatMap(f=>f.phraseRules)};
const chart=checkBoundedGrammar(grammar),work=checkLexicalWork(grammar);
const lexical=work.ports.map((r,i)=>({id:r.id,authenticated:hasLexicalMapping(grammar.lexicalPorts[i]),recognition:r.work??"pending",endToActive:!r.issues.length,mapping:r.activeProjectionSteps??"pending",selected:r.selected??"pending",issues:r.issues}));
const summary={configuration:locale??"base-declarations",families:families.length,rules:chart.rows.length,chartPorts:chart.ports.length,chartSupported:chart.supported,lexicalPorts:lexical.length,authenticated:lexical.filter(r=>r.authenticated).length,recognitionProved:lexical.filter(r=>r.recognition!=="pending").length,endToActiveProved:lexical.filter(r=>r.endToActive).length};
if(process.argv.includes("--json"))console.log(JSON.stringify({summary,lexical,chartJoins:chart.rows.filter(r=>r.leftBucket),unsupported:{rules:chart.rows.filter(r=>r.issues.length),ports:chart.ports.filter(p=>p.issues.length),cycles:chart.nullableCycles},scope:work.scope,cost:work.cost},null,2));
else{console.table(summary);for(const r of lexical)console.log(r.endToActive?"PROVED":r.recognition==="pending"?"PENDING":"RECOGNIZER ONLY",r.id,r.issues.join("; "));console.log(work.scope);}
if(!chart.supported||summary.authenticated!==lexical.length||process.argv.includes("--require-work")&&!work.supported)process.exitCode=1;
