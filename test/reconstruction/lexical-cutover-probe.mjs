// Observe EXECUTED old whole-input planning only; imports shared with lexical/formatting code are not automatically failures.
// node test/reconstruction/lexical-cutover-probe.mjs <checkout>
import { build } from 'esbuild';
import ts from 'typescript';
import { mkdtemp,readFile,rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join,resolve,relative } from 'node:path';
import { tmpdir } from 'node:os';
const root=resolve(process.argv[2]??'.'),tmp=await mkdtemp(join(tmpdir(),'ezmed-lexical-probe-'));
const key='ezmed.audit.executed-old-planning', require=createRequire(import.meta.url);
const old={
 'src/hpsg/clause-parser.ts':['parseHpsgClause'],
 'src/hpsg/procedural-context.ts':['actionValenceCandidates','prepareInstructionCandidates','selectedActionValenceAt'],
 'src/instruction-action-parser.ts':['instructionActionLexicalCandidates']
};
try{
  const entry=join(tmp,'index.cjs');
  await build({entryPoints:[join(root,'src/index.ts')],bundle:true,outfile:entry,platform:'node',logLevel:'silent',plugins:[
    {name:'trace-original-function-entry',setup(b){b.onLoad({filter:/(?:clause-parser|procedural-context|instruction-action-parser)\.ts$/},async arg=>{
      const file=relative(root,arg.path);if(!old[file])return;
      let text=await readFile(arg.path,'utf8');
      const ast=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS);
      const edits=[];
      for(const n of ast.statements)if(ts.isFunctionDeclaration(n)&&n.body&&old[file].includes(n.name?.text)){
        const name=file+':'+n.name.text;
        edits.push([n.body.getStart(ast)+1,';globalThis[Symbol.for('+JSON.stringify(key)+')]?.('+JSON.stringify(name)+');']);
      }
      for(const [at,s] of edits.reverse())text=text.slice(0,at)+s+text.slice(at);
      return{loader:'ts',contents:text};
    });}}]});
  const src=require(entry),results={};
  const tests=[
    ['en','Take 1 tablet at noon.'],['th','กิน 1 เม็ด ตอนเที่ยง'],
    ['en','Do not take 3 tablets at 08:00. Take 1 tablet at noon.'],
    ['en','If irritated, wash face. Take 1 tablet at noon.'],
    ['en','Wash hands and dry thoroughly before applying 1 drop to the right eye at 08:00.'],
    ['en','Take 1 tablet at 08:00 on Monday or Tuesday.'],
    ['en','Rinse mouth after 30 minutes. Take 5 mL every morning.']
  ];
  for(const [locale,input] of tests){
    const calls=Object.create(null);let first;
    globalThis[Symbol.for(key)]=name=>{calls[name]=(calls[name]??0)+1;if(!first){first=new Error().stack?.split('\n').slice(2,8).map(s=>s.replace(/ \(.*?:\d+:\d+\)$/,'').trim());}};
    let error;try{src.parseSig(input,{locale});}catch(e){error=e.message;}
    results[input]={calls,first,error};
  }
  console.log(JSON.stringify(results,null,2));
  if(Object.values(results).some(r=>Object.keys(r.calls).length))process.exitCode=1;
}finally{delete globalThis[Symbol.for(key)];await rm(tmp,{recursive:true,force:true});}
