/** Dev-only frozen witness. Never an import of the reconstruction or a production fallback. */
import {build} from "esbuild";
import fs from "node:fs";import os from "node:os";import path from "node:path";import {execFileSync} from "node:child_process";import {createRequire} from "node:module";
const sha="96516d7aadc814c2f303e5edddf2d40185f9ea83",root=path.resolve(process.argv[2]??"."),destination=process.argv[3],require=createRequire(import.meta.url);
const git=args=>execFileSync("git",["-C",root,...args],{encoding:"utf8"});
git(["diff","--quiet",sha,"--","src"]);if(git(["ls-files","--others","--exclude-standard","--","src"]).trim())throw Error("Frozen reference has untracked source.");
const hook="__captureFrozenDispatchObservation__";
const probes=[
 ["src/hpsg/chart.ts","rule.match(context, start)","chart.closure.lexical","rule.id"],
 ["src/hpsg/chart.ts","rule.match(context, index)","chart.agenda.lexical","rule.id"],
 ["src/hpsg/chart.ts","rule.selectedDaughters!(context, sign)","chart.selected.daughters","rule.id"],
 ["src/hpsg/clause-parser.ts","rule.match(context, start)","clause.bound.lexical","rule.id"],
 ["src/hpsg/clause-parser.ts","rule.selectedDaughters!(context, sign)","clause.selected.daughters","rule.id"]];
const sample=["Give 20 mg in 500 mL over 4 hours","Give 600 mg/day in 3 divided doses","If irritated, wash face. Take 1 tablet at noon.","Withhold 3 tablets at 08:00. Take 1 tablet at noon.","หยอดตาข้างละ 1 หยด วันละ 2 ครั้ง"];
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),"ezmed-old-dispatch-")),bundle=path.join(scratch,"frozen.cjs");
let current;const counts={};
globalThis[hook]=(site,rule,result)=>{const table=counts[current]??={};const ctx=table[site]??={};const row=ctx[rule]??={invocations:0,nonempty:0,returned:0};row.invocations++;if(result.length){row.nonempty++;row.returned+=result.length;}return result;};
try{
 await build({absWorkingDir:root,entryPoints:["src/index.ts"],write:true,outfile:bundle,platform:"node",format:"cjs",bundle:true,logLevel:"silent",plugins:[{name:"frozen-callsite-observation",setup(b){
  b.onLoad({filter:/\/hpsg\/(?:clause-parser|chart)\.ts$/},a=>{
   let code=fs.readFileSync(a.path,"utf8");for(const [rel,needle,site,id] of probes){
    if(path.relative(root,a.path)!==rel)continue;
    const pieces=code.split(needle);if(pieces.length!==2)throw Error("Frozen expression not unique: "+site);
    code=pieces[0]+"globalThis."+hook+"("+JSON.stringify(site)+","+id+","+needle+")"+pieces[1];
   }return {contents:code,loader:"ts",resolveDir:path.dirname(a.path)};
  });}}]});
 const old=require(bundle);let observed=[];
 for(const text of sample){current=text;const r=old.parseSig(text);observed.push({text,sourcePreserved:r.input===text,canonicalStages:r.meta.canonical.course?.stages.length});}
 const perSite={};for(const bySite of Object.values(counts))for(const [site,rows] of Object.entries(bySite)){
   const r=perSite[site]??={invoked:new Set(),nonempty:new Set()};for(const [id,c] of Object.entries(rows)){r.invoked.add(id);if(c.nonempty)r.nonempty.add(id);}
 }
 const result={reference:sha,meaning:"Named run-time original source methods exercised in this sample; a zero does not mean a dead rule and a nomination is not selected clinical meaning.",observed,sites:Object.fromEntries(probes.map(([, ,site])=>[site,{invoked:[...perSite[site]?.invoked??[]].sort(),nonempty:[...perSite[site]?.nonempty??[]].sort()}])),counts};
 if(destination)fs.writeFileSync(destination,JSON.stringify(result,null,2));else console.log(JSON.stringify(result,null,2));
}finally{delete globalThis[hook];fs.rmSync(scratch,{recursive:true,force:true});}
