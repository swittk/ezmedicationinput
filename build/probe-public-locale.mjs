// Run through the installed-package consumer. No imports of locale or parser internals.
import assert from "node:assert/strict";

export function probePublicLocale(api,spanish,assertIsolated=true){
 api.registerMedicationLanguagePack(spanish);
 const rows=[],callbacks=new Map();
 let stage=null,generation=0;
 function reg(){const g=++generation;api.registerMedicationLocaleDetector({locale:"zz",priority:999,joinsAdjacentSourceTokens:true,preserveSourceI18n:true,
  test(text){if(stage){const hits=callbacks.get(stage)??[];hits.push([g,text]);callbacks.set(stage,hits);}return text==="private test sentinel";}});}
 const guard=(id,fn)=>{stage=id;try{return fn();}finally{stage=null;}};
 function examine(label,text,locale,expectedQuantity,opts={},declared=false){
  const input=locale?{locale,...opts}:opts;
  const p=guard(label+":parse",()=>api.parseSig(text,input));
  const w=[p.meta.canonical.course,p.fhir,p.fhirNext,api.toFhirR5Dosages(p.fhirNext)];
  const facts=w.map(wire=> {
   const a=api.importCanonicalCourse(wire).stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length);
   return a.map(a=>({q:a.amounts.map(x=>x.quantity.value),clock:a.schedule?.recurrence?.clocks,anchor:a.schedule?.recurrence?.anchors,day:a.schedule?.explicitEvents,site:a.target?.coding?.[0]?.code,route:a.route?.coding?.[0]?.code}));
  });
  if(expectedQuantity!==undefined)assert.deepEqual(facts[0].flatMap(a=>a.q),expectedQuantity,label);
  for(const one of facts.slice(1))assert.deepEqual(one,facts[0],label+" FHIR/canonical mismatch");
  const rendered=guard(label+":format",()=>api.formatSig(p.fhir,"long",{locale:locale??(declared?"es":label.includes("TH")?"th":"en"),realizationMode:"normalized"}));
  rows.push({label,text,facts:facts[0],rendered});return facts[0];
 }
 reg();
 const es="Tómese dos comprimidos por vía oral a las ocho el 6 de enero de 2027.";
 examine("explicit-ES",es,"es",[2]);examine("region-ES",es,"es-MX",[2]);examine("inferred-EN","Take 1 tablet at noon.",undefined,[1]);
 examine("inferred-TH","กิน 2 เม็ด ตอนเที่ยง",undefined,[2]);
 examine("explicit-relative","Apply 1 g to skin below the left knee where itchy at noon.","en",[1]);
 // The original medication terms can be bilingual without changing the
 // selected regional calendar or invoking an outside detector.
 for(const [text,dateOrder,expected] of [["Oct 5 2026","MDY","2026-10-05"],["06/10/2026","MDY","2026-06-10"],["06/10/2026","DMY","2026-10-06"]]){
  const label="stock-mixed-"+text+"-"+dateOrder;
  const a=examine(label,"รับประทาน 1 เม็ด on "+text+" เวลา 08:00","en-US",[1],{datePolicy:{dateOrder,referenceDate:"2026-09-27"}})[0];
  assert.deepEqual(a.day,[expected],label);assert.deepEqual(a.clock,["08:00:00"],label);
 }
 // Re-registering the detector and reusing an already compiled input must not
 // smuggle its callback into a later parse, source annotation, or formatting.
 reg();examine("warm-ES",es,"es",[2]);examine("warm-inferred-TH","กิน 2 เม็ด ตอนเที่ยง",undefined,[2]);
 for(const row of rows.filter(x=>x.label.includes("-ES"))){assert.equal(row.facts[0].route,"26643006",row.label);assert.deepEqual(row.facts[0].day,["2027-01-06"],row.label);assert.match(row.facts[0].clock[0],/^08:00/,row.label);}
 const make=(words)=>({...spanish,sourceObservation:{words,priority:10}});
 api.registerMedicationLanguagePack(make(["tómese"]));
 const legal=examine("declared-ES",es,undefined,[2],{},true);
 assert.equal(legal[0].day?.[0],"2027-01-06");assert.match(legal[0].clock?.[0]??"",/^08:00/);
 const generic="Tome dos comprimidos por vía oral a las ocho.";
 const absent=examine("not-declared",generic,undefined,undefined);
 assert.ok(!absent.some(a=>a.clock?.some(c=>/^08:00/.test(c))));
 // The detector token is not a prefix match. Re-register after warming to
 // positively/negatively distinguish token boundaries and cache invalidation.
 api.registerMedicationLanguagePack(make(["tom"]));
 const prefixOnly=examine("not-a-whole-token",generic,undefined,undefined);
 assert.ok(!prefixOnly.some(a=>a.clock?.some(c=>/^08:00/.test(c))));
 const old=examine("withdrawn-original",es,undefined,undefined);
 assert.ok(!old.some(a=>a.clock?.some(c=>/^08:00/.test(c))));
 api.registerMedicationLanguagePack(make(["tome"]));
 const newest=examine("registered-replacement",generic,undefined,[2],{},true);
 assert.match(newest[0].clock?.[0]??"",/^08:00/);
 examine("explicit-EN-wins",generic,"en",undefined);
 assert.ok(!rows.at(-1).facts.some(a=>a.clock?.some(c=>/^08:00/.test(c))));
 for(const label of ["inferred-EN","inferred-TH","warm-inferred-TH"]){const a=rows.find(r=>r.label===label).facts[0];assert.deepEqual(a.anchor,["NOON"],label);}
 assert.deepEqual(rows.find(x=>x.label==="explicit-relative").facts[0].site,"181469002");
 // Positive control: prove the installed benign callback is actually live
 // and was replaced, rather than merely observing zero because it was lost.
 const legacy="explicit compatibility helper";
 assert.equal(guard(legacy,()=>api.inferMedicationLocale("private test sentinel")),"zz");
 assert.deepEqual(callbacks.get(legacy),[[2,"private test sentinel"]]);
 callbacks.delete(legacy);
 const calls=Object.fromEntries([...callbacks].map(([s,hits])=>[s,{calls:hits.length,generation:[...new Set(hits.map(([g])=>g))],examples:[...new Set(hits.map(([,s])=>s))].slice(0,4)}]));
 if(assertIsolated)assert.deepEqual(calls,{},"Unsupported imperative detectors must not be called by ordinary strict parse or selected output; phase evidence: "+JSON.stringify(calls));
 return {rows,calls};
}
