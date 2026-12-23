// Independent installed-package clinical probe. No imports of source, private
// grammar ports, or providers. Run in a new Node process for each package.
import assert from "node:assert/strict";
import {probePublicLocale} from "./probe-public-locale.mjs";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,symlinkSync,rmSync} from "node:fs";
import {createHash} from "node:crypto";
import {tmpdir} from "node:os";
import {createRequire} from "node:module";
import {build} from "esbuild";
import {dirname,join,resolve} from "node:path";

const rawCases=[
 ["Tome dos comprimidos por vía oral a las ocho.",2,8],
 ["Tome un comprimido por vía oral a la una.",1,1],
 ["Tómese dos comprimidos por vía oral a las ocho.",2,8],
];
const instant="2027-01-04T00:00:00Z",q={from:instant,orderedAt:instant,timeZone:"UTC",durationValue:2,durationUnit:"d",limit:2};
const clone=x=>JSON.parse(JSON.stringify(x));
export async function auditSpanish(core,registerPack){
 const parse=core.parseSig,format=core.formatSig;
 const vessels=p=>[p.meta.canonical.course,p.fhir,p.fhirNext,core.toFhirR5Dosages(p.fhirNext)].map(clone);
 const admin=w=>core.importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
 function known(w,n,h,label){
   const a=admin(w).filter(a=>a.amounts?.length);assert.equal(a.length,1,label);
   assert.equal(a[0].amounts.length,1,label);assert.equal(a[0].amounts[0].quantity.value,n,label);assert.equal(a[0].amounts[0].quantity.unit,"tab",label);
   assert.ok(a[0].route?.coding?.some(c=>c.code==="26643006"),label);
   assert.deepEqual(a[0].schedule?.recurrence?.clocks?.map(c=>c.length===5?c+":00":c),[String(h).padStart(2,"0")+":00:00"],label);
   assert.equal(core.calculateTotalUnits({...q,dosage:w}).totalUnits,2*n,label);
   assert.deepEqual(core.nextDueDoses(w,q).map(t=>new Date(t).getUTCHours()),[h,h],label);
 }
 const stock=[["Take 1 tablet at noon.","en"],["กิน 1 เม็ด ตอนเที่ยง","th"]];
 const stable=()=>stock.map(([s,locale])=>vessels(parse(s,{locale})).map(w=>({
   amounts:admin(w).map(a=>a.amounts),when:core.nextDueDoses(w,q),
   sum:core.calculateTotalUnits({...q,dosage:w}).totalUnits,
   own:format(w,"long",{locale,realizationMode:"normalized"})
 })));
 const enTh=stable(),before=rawCases.map(([s])=>vessels(parse(s,{locale:"es"})));
 assert.ok(before.every(ws=>ws.every(w=>!admin(w).some(a=>a.amounts?.length && a.schedule?.recurrence?.clocks?.length))),"stock already has the complete Spanish meaning");
 await registerPack(core);
 assert.equal(parse,core.parseSig);assert.equal(format,core.formatSig);
 assert.deepEqual(stable(),enTh,"previously warmed English and Thai meanings or normalized labels changed");
 let original=0,reopened=0;
 for(const [s,n,h] of rawCases){const p=parse(s,{locale:"es"});assert.ok(!p.meta.leftoverText,p.meta.leftoverText??s);
  for(const w of vessels(p)){
    known(w,n,h,s);original++;
    for(const l of ["es","en","th"]){
      const label=format(w,"long",{locale:l,realizationMode:"normalized"});
      if(l==="es"){assert.match(label,/comprimid/i);assert.doesNotMatch(label,/tablet|by mouth|รับประทาน/i);}
      const fresh=parse(label,{locale:l});if(l==="es")assert.ok(!fresh.meta.leftoverText,label);
      for(const z of vessels(fresh)){known(z,n,h,label);reopened++;}
    }
  }
 }
 for(const [s,h] of [["Tome dos comprimidos por vía oral a la ocho.",8],["Tome un comprimido por vía oral a las una.",1]]){
  for(const w of vessels(parse(s,{locale:"es"})))assert.ok(!admin(w).some(a=>a.amounts?.length&&a.schedule?.recurrence?.clocks?.some(c=>c===String(h).padStart(2,"0")+":00"||c===String(h).padStart(2,"0")+":00:00")),"unlicensed clock agreement "+s);
 }
 for(const s of ["Tome comprimidos por vía oral a las ocho.","Tome dos zárpanos por vía oral a las ocho.","Flanquear dos zárpanos por vía oral a las ocho.","dos.","a las ocho."]){
   for(const w of vessels(parse(s,{locale:"es"})))assert.ok(admin(w).every(a=>!a.amounts?.length),"invented administered unit or quantity: "+s);
 }
 let dateChecks=0;
 for(const [lex,iso] of [["06/01/2027","2027-01-06"],["01/06/2027","2027-06-01"],["6 de enero de 2027","2027-01-06"]]){
   const input="Tome dos comprimidos por vía oral a las ocho el "+lex+".";
   const p=parse(input,{locale:"es"});assert.ok(!p.meta.leftoverText,input+" leftover "+p.meta.leftoverText);
   const when=Date.parse(iso+"T08:00:00Z");
   const windowStart=new Date(when-48*3600*1000).toISOString();
   const win={...q,from:windowStart,orderedAt:windowStart,durationValue:5,limit:8};
   for(const raw of vessels(p)){
     for(const [label,ws] of [[input,[raw]],...["es","en","th"].map(l=>{
       const z=format(raw,"long",{locale:l,realizationMode:"normalized"});
       return [z,vessels(parse(z,{locale:l}))];
     })])for(const w of ws){
       assert.deepEqual(core.nextDueDoses(w,win).map(d=>Date.parse(d)),[when],label);
       assert.equal(core.calculateTotalUnits({...win,dosage:w}).totalUnits,2,label);dateChecks++;
     }
   }
 }
 return {original,reopened,dateChecks,stockLocales:2,opposingSurfaceForms:7};
}

const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,"..");
const arg=(name,defaultPath)=>{const i=process.argv.indexOf(name);return i<0?defaultPath:resolve(process.argv[i+1]);};
const host=arg("--package",root),pack=arg("--pack",join(root,"examples/language-packs/spanish.ts"));
const consumer=mkdtempSync(join(tmpdir(),"ezmed-external-language-"));
try{
 const name="ezmedicationinput",deps=join(consumer,"node_modules");mkdirSync(deps);symlinkSync(host,join(deps,name),"dir");
 const scopedRequire=createRequire(join(consumer,"consumer.cjs")),main=scopedRequire.resolve(name);
 const fingerprint=()=>createHash("sha256").update(readFileSync(main)).digest("hex"),before=fingerprint();
 const publicAPI=scopedRequire(name), built=join(consumer,"pack.cjs"),seen=[];
 assert.equal(publicAPI.spanish,undefined,"The demonstration pack must not be installed or baked into the host.");
 // The repository fixture imports the same public facade that is its package
 // entrypoint. Reject any other runtime import rather than bundle private code.
 const packed=await build({stdin:{contents:readFileSync(pack,"utf8"),sourcefile:"external-language-pack.ts",loader:"ts",resolveDir:consumer},
  bundle:true,format:"cjs",platform:"node",outfile:built,metafile:true,logLevel:"silent",
  plugins:[{name:"public-package-only",setup(builder){builder.onResolve({filter:/.*/},a=>{
    assert.ok(a.path===name||a.path==="../../src","Pack attempted non-public import: "+a.path);
    seen.push(a.path);return {path:name,external:true};
  })}}]});
 assert.ok(seen.length>0);assert.equal(Object.keys(packed.metafile.inputs).length,1);
 // Compile the independent source against the published declarations, not repository source.
 // esbuild already rejected every import except this package entry point.
 const externalSource=readFileSync(pack,"utf8").replace(/(["'])\.\.\/\.\.\/src\1/g,JSON.stringify(name));
 writeFileSync(join(consumer,"package.json"),'{"type":"module"}');
 writeFileSync(join(consumer,"external-language-pack.ts"),externalSource);
 writeFileSync(join(consumer,"tsconfig.json"),JSON.stringify({compilerOptions:{strict:true,target:"ES2020",module:"NodeNext",moduleResolution:"NodeNext",noEmit:true,skipLibCheck:false,types:[],lib:["ES2022","DOM"]},include:["external-language-pack.ts"]}));
 const devRequire=createRequire(import.meta.url);
 execFileSync(process.execPath,[devRequire.resolve("typescript/bin/tsc"),"-p",join(consumer,"tsconfig.json")],{cwd:consumer,stdio:"pipe"});
 const {spanish}=scopedRequire(built);assert.equal(spanish.locale,"es");
 const verified=await auditSpanish(publicAPI,c=>c.registerMedicationLanguagePack(spanish));
 // A date-only presentation cannot silently discard a time/offset on an
 // imported native timestamp or a second authored standing clock.
 const original=publicAPI.parseSig(rawCases[0][0],{locale:"es"}).fhir[0];let timestampChecks=0;
 for(const d of ["2027-01-06T13:37:00Z","2027-01-06T20:37:00+07:00","2027-01-06T09:37:00-04:00"]){
  for(const repeat of [undefined,{timeOfDay:["08:00"]}]){
   const row={route:original.route,method:original.method,doseAndRate:original.doseAndRate,timing:{event:[d],...(repeat?{repeat}:{})}};
   const label=publicAPI.formatSig(row,"long",{locale:"es",realizationMode:"normalized"});
   assert.ok(label.includes(d),label);if(repeat)assert.match(label,/08:00|8:00/);timestampChecks++;
  }
 }
 const options={locale:"es",datePolicy:{dateOrder:"MDY"}},reordered=publicAPI.parseSig("Tome dos comprimidos por vía oral a las ocho el 06/01/2027.",options);
 const across=r=>[r.meta.canonical.course,r.fhir,r.fhirNext,publicAPI.toFhirR5Dosages(r.fhirNext)].map(clone);
 const components=w=>publicAPI.importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
 for(const w of across(reordered))assert.ok(components(w).some(a=>a.schedule?.explicitEvents?.includes("2027-06-01")),"caller did not override pack DMY");
 // Register the two extra terms as an external consumer; the 35-line demo
 // itself is a positive scalar pack, not a claim of complete Spanish.
 publicAPI.registerMedicationLanguagePack({...spanish,prohibitions:[{surface:"no"}],indicationLeads:[{surface:"si es necesario",kind:"plain",standalone:true}]});
 const signed=publicAPI.parseSig("No tome dos comprimidos por vía oral a las ocho. Tome un comprimido por vía oral a la una.",{locale:"es"});
 for(const w of across(signed)){
  const rows=components(w),warnings=rows.flatMap(a=>a.syntax?.instructionGraph?.actions??[]).filter(a=>a.polarity==="negate");
  assert.deepEqual(warnings.map(a=>[a.predicate.lemma,a.args.flatMap(x=>x.quantity?[x.quantity.value]:[])]),[["take",[2]]]);
  assert.deepEqual(rows.flatMap(a=>a.amounts??[]).map(x=>x.quantity.value),[1]);assert.equal(publicAPI.calculateTotalUnits({...q,dosage:w}).totalUnits,2);
  assert.deepEqual(publicAPI.nextDueDoses(w,q).map(t=>new Date(t).getUTCHours()),[1,1]);
 }
 for(const w of across(publicAPI.parseSig("Tome un comprimido si es necesario.",{locale:"es"})))assert.ok(components(w).some(a=>a.asNeeded));
 const source=rawCases[0][0],clinical=(s,l)=>{const p=publicAPI.parseSig(s,{locale:l}),a=p.meta.canonical.course.stages.flatMap(t=>t.administrations);return {amounts:a.flatMap(r=>(r.amounts??[]).map(x=>x.quantity.value)),clocks:a.flatMap(r=>r.schedule?.recurrence?.clocks??[])};};
 const stock=()=>[clinical("Take 1 tablet at noon.","en"),clinical("กิน 2 เม็ด ตอนเที่ยง","th")],stable=stock();
 let callbacks=0;
 for(const field of ["apply","completeTokens"])assert.throws(()=>publicAPI.registerMedicationLexerLocalePack({locale:"es",[field](){callbacks++;return [];}}),/declared/);
 // The same lexemes and all native verbs/units/routes remain available.
 let removed=0;publicAPI.registerMedicationLanguagePack({...spanish,grammar:()=>spanish.grammar().map(f=>({...f,
  phraseRules:f.phraseRules.filter(r=>{if(r.id!=="es.clock.article-agreement")return true;removed++;return false;})}))});
 assert.equal(removed,1);assert.deepEqual(clinical(source,"es").clocks,[]);
 assert.deepEqual(clinical("Tome dos comprimidos por vía oral.","es").amounts,[2]);assert.deepEqual(stock(),stable);
 // Re-registration is supported; private mid-parse mutation is not exercised.
 publicAPI.registerMedicationLanguagePack({...spanish,lexicon:{...spanish.lexicon,words:spanish.lexicon.words.map(w=>w.form==="dos"?{...w,number:3}:w)}});
 const revised=clinical(source,"es");assert.deepEqual(revised.amounts,[3]);assert.ok(revised.clocks.some(x=>/^08:00(?::00)?$/.test(x)));
 assert.deepEqual(stock(),stable);assert.equal(callbacks,0);assert.equal(fingerprint(),before);
 const detector=probePublicLocale(publicAPI,spanish);
 console.log(JSON.stringify({...verified,localeRoutes:detector.rows.length,legacyDetectorCalls:Object.keys(detector.calls).length,timestampChecks,callerDateOrderViews:4,signedViews:4,prnViews:4,publicHostSHA256:before,knockoutRules:removed,legacyCallbacksExecuted:callbacks,registrationRefresh:true}));
}finally{rmSync(consumer,{recursive:true,force:true});}
