import {medicationConditionLexicalFeatures,medicationGuardLeadLexeme} from "../../src/medication-condition";
import {getAdviceLocaleAdapter,registerAdviceLocaleAdapter} from "../../src/advice-locale-adapter";
import {originalReceipts} from "../../src/composition/registered-source";
import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits,evaluateMedicationCondition} from "../../src";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
import {checkBoundedGrammar,requireLexicalWork} from "../../src/composition/bounded";
import {install,families} from "../../src/composition/registry";
import {createDirectiveScopeGrammar,certifiedDirectiveGrammar} from "../../src/composition/grammar/directive-scope/certified";
import {guardPort} from "../../src/composition/grammar/directive-scope/condition";
import type {MedicationCondition,ParseOptions} from "../../src/types";

it("certifies finding and polarity joins from immutable original vocabulary rather than an asserted maximum",()=>{
  const g={phraseRules:families.flatMap(f=>f.phraseRules),lexicalPorts:families.flatMap(f=>f.lexicalPorts)};
  const receipt=checkBoundedGrammar(g);expect(receipt.supported).toBe(true);
  for(const id of ["directive-scope.condition","directive-scope.explicit-negative-head"]){
    const r=receipt.rows.find(x=>x.id===id)!;expect(r.issues).toEqual([]);
    const density=id.endsWith("condition")?r.rightBucket:r.leftBucket;
    expect(Number(density)).toBeGreaterThan(0);expect(Number.isFinite(Number(density))).toBe(true);
  }
});
it("a negative registered operator keeps the original quantity in advice instead of creating a medication",()=>{
 for(const [text,locale] of [["Do not take 2 tablets.","en"],["ห้ามกิน 2 เม็ด.","th"]] as const){
  const raw=parseSig(text,{locale}),course=raw.meta.canonical.course!;
  const parsed=[raw,...(["en","th"] as const).map(locale=>parseSig(formatSig(course,"long",{locale,realizationMode:"normalized"}),{locale}))];
  for(const p of parsed)for(const wire of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)]){
   const rows=importCanonicalCourse(wire).stages.flatMap(s=>s.administrations);
   expect(rows.flatMap(r=>r.amounts??[])).toHaveLength(0);
   const graph=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]);
   expect(graph.some(a=>a.polarity==="negate" && a.args.some(x=>x.quantity?.value===2))).toBe(true);
  }
 }
 expect(parseSig("Take 2 tablets.").fhir.some(d=>d.doseAndRate?.some(r=>r.doseQuantity?.value===2))).toBe(true);
});
it("accepts registered long multi-token findings with the configured definition and declines unregistered synonyms",()=>{
 const custom="eyes feel unusually dry after waking";
 const options:ParseOptions={symptomMap:{[custom]:{coding:{system:"urn:test",code:"configured"},aliases:["custom extended ocular irritation"]},
   "dizzy":{coding:{system:"urn:test",code:"override"}}}};
 const family=createDirectiveScopeGrammar(options),recognize=install(families,[guardPort]);
 for(const [s,code] of [["if "+custom,"configured"],["unless custom extended ocular irritation","configured"],["if dizzy","override"],["if red imaginary finding",null]]){
  const tokens=tokenize(s!,options),context={state:new ParserState(s!,tokens),tokens,limit:tokens.length,dateSpans:[],options};
  const g=recognize(context).best(guardPort);
  if(code){expect(g?.value.predicate.coding?.code).toBe(code);expect(g?.value.sourceStart).toBe(0);}
  else expect(g).toBeUndefined();
 }
 // The same installed registry sees a new catalog and then stock again; no
 // per-input source rescanning, no leakage of a custom term into stock.
 const sample="if "+custom,tokens=tokenize(sample,options);
 const base={state:new ParserState(sample,tokens),tokens,limit:tokens.length,dateSpans:[]};
 expect(recognize(base).best(guardPort)).toBeUndefined();
 expect(recognize({...base,options}).best(guardPort)?.value.predicate.coding?.code).toBe("configured");
 const entry=options.symptomMap![custom];
 const revised={...options,symptomMap:{...options.symptomMap,[custom]:{...entry,aliases:["changed caller alias"],coding:{...entry.coding!,code:"revised"}}}};
 for(const [label,code] of [["if changed caller alias","revised"],["if custom extended ocular irritation",undefined],["if "+custom,"revised"]] as const){
   const tokens=tokenize(label,revised),ctx={state:new ParserState(label,tokens),tokens,limit:tokens.length,dateSpans:[],options:revised};
   expect(recognize(ctx).best(guardPort)?.value.predicate.coding?.code).toBe(code);
 }
 expect(family).not.toBe(certifiedDirectiveGrammar);
});


it("qualifies the original positive or signed owner, never the independently timed sibling",()=>{
 const epoch="2027-01-04T00:00:00Z";
 for(const [s,meaning] of [
   ["Take 1 tablet at noon unless dizzy.","exclude"],
   ["Take 1 tablet at noon only if dizzy.","require"],
   ["If dizzy, take 1 tablet at noon.","require"],
   ["Unless dizzy, take 1 tablet at noon.","exclude"],
   ["If dizzy, do not take 3 tablets. Take 1 tablet at noon.","warning"],
   ["If dizzy, do not crush. Take 1 tablet at noon.","warning"],
   ["Do not take 3 tablets if dizzy. Take 1 tablet at noon.","warning"],
   ["Take 1 tablet at noon. Do not take 3 tablets if dizzy.","warning"],
   ["Take 1 tablet at noon. Do not take 3 tablets if dizzy. Take 2 tablets at 08:00.","multi"]
 ] as const){
  const raw=parseSig(s),c=raw.meta.canonical.course!;
  for(const p of [raw,...(["en","th"] as const).map(locale=>parseSig(formatSig(c,"long",{locale,realizationMode:"normalized"}),{locale}))]){
    for(const wire of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)]){
      const dosage=JSON.parse(JSON.stringify(wire)),rows=importCanonicalCourse(dosage).stages.flatMap(s=>s.administrations);
      const administered=rows.filter(a=>a.amounts?.some(x=>x.quantity.value===1));
      expect(administered).toHaveLength(1);
      if(meaning==="warning"||meaning==="multi"){
        expect(administered[0].predicate).toBeUndefined();
        const g=rows.find(a=>a.syntax?.instructionGraph?.actions.some(a=>a.polarity==="negate"))?.syntax?.instructionGraph;
        expect(g?.relations?.some(e=>e.kind==="if" && g.actions[e.toActionIndex!]?.polarity==="negate")).toBe(true);
      }else{
        const predicate=administered[0].predicate!;
        expect(predicate.kind).toBe(meaning==="exclude"?"not":"state");
        expect((predicate.kind==="not"?predicate.condition:predicate)).toMatchObject({kind:"state",finding:{code:"404640003"}});
      }
      for(const present of [true,false]){
        const evaluateCondition=(q:MedicationCondition)=>evaluateMedicationCondition(q,{dizzy:present,dizziness:present,"เวียนศีรษะ":present});
        const x=calculateTotalUnits({dosage,from:epoch,orderedAt:epoch,timeZone:"UTC",eventClock:{NOON:"12:00"},durationValue:2,durationUnit:"d",evaluateCondition});
        expect(x.totalUnits).toBe(meaning==="multi"?6:meaning==="warning" || (meaning==="require")===present?2:0);
      }
    }
  }
 }
});


it("offers overlapping original guard heads rather than choosing the longest before composition",()=>{
 const stock=getAdviceLocaleAdapter("en"),locale="qz";
 registerAdviceLocaleAdapter({...stock,locale,medicationConditions:{...stock.medicationConditions!,
   finiteGuardSurfaces:[{text:"provided",marker:"only-if",english:true},{text:"provided that",marker:"unless",english:true}]}});
 const options={locale},family=createDirectiveScopeGrammar(options);
 const port=family.lexicalPorts.find(p=>p.id==="directive-scope.condition-lead")!;
 const input="provided that dizzy";
 expect(medicationGuardLeadLexeme(input,true,medicationConditionLexicalFeatures(locale),"prefix")?.marker).toBe("unless");
 const tokens=tokenize(input,options),context={tokens,options,state:new ParserState(input,tokens),limit:tokens.length,dateSpans:[]};
 const matches=originalReceipts([port],context).filter(r=>r.start===0);
 expect(matches.map(r=>[r.end,r.value.relation])).toEqual([[1,"if"],[2,"unless"]]);
 const recognize=install(families,[guardPort]);
 expect(recognize(context).best(guardPort)?.value.relation).toBe("unless");
 // A finite locale registration can change source meaning. The compiled
 // family must not silently preserve the older table or reuse the stock rows.
 registerAdviceLocaleAdapter({...stock,locale,medicationConditions:{...stock.medicationConditions!,finiteGuardSurfaces:[{text:"provided that",marker:"only-if"}]}});
 expect(recognize(context).best(guardPort)?.value.relation).toBe("if");
 // A custom opaque matcher is legal for the old parser but is not evidence
 // of a certified stock lexical source. No invocation of the custom regex.
 registerAdviceLocaleAdapter({...stock,locale,medicationConditions:{...stock.medicationConditions!,guardLead:/custom.*only/u}});
 expect(recognize(context).best(guardPort)).toBeUndefined();
});


it("proves original source work for every signed, guard and finding port in the actual locale family",()=>{
 const family=createDirectiveScopeGrammar({locale:"th",symptomMap:{"dry eye":{coding:{system:"urn:test",code:"D"}}}});
 const proof=requireLexicalWork(family);
 expect(proof.ports.map(p=>p.id)).toEqual(family.lexicalPorts.map(p=>p.id));
 expect(proof.ports.some(p=>p.id==="directive-scope.alternative-introducer")).toBe(true);
 for(const row of proof.ports){expect(row.issues).toEqual([]);expect(row.work?.basis).toBe("immutable-trie");}
 const lead=proof.ports.find(p=>p.id==="directive-scope.condition-lead")!;
 expect(lead.physicalSpelling?.needsFollowing).toBe(true);expect(lead.physicalSpelling?.followingMultiplicity).toBeGreaterThan(0);
});

it("an actual local care owner, not the neighboring medication, receives the registered clinical guard",()=>{
 const raw=parseSig("If irritated, wash both eyes. Take 1 tablet at noon."),c=raw.meta.canonical.course!;
 for(const p of [raw,...(["en","th"] as const).map(locale=>parseSig(formatSig(c,"long",{locale,realizationMode:"normalized"}),{locale}))]){
   for(const w of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)]){
     const rows=importCanonicalCourse(w).stages.flatMap(stage=>stage.administrations),m=rows.find(a=>a.amounts?.length);
     expect(m?.amounts?.[0].quantity).toMatchObject({value:1,unit:"tab"});expect(m?.predicate).toBeUndefined();
     const g=rows.map(a=>a.syntax?.instructionGraph).find(g=>g?.relations?.some(r=>r.kind==="if"));
     const rel=g?.relations?.find(r=>r.kind==="if");
     const care=g?.actions[rel!.toActionIndex!];
     expect(care?.predicate.lemma).toBe("wash");expect(rel?.condition?.coding?.code).toBe("257553007");
     expect(care?.args.some(a=>a.role==="site" && a.coding?.code==="40638003")).toBe(true);
     expect(calculateTotalUnits({dosage:w,orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",
       timeZone:"UTC",eventClock:{NOON:"12:00"},durationValue:2,durationUnit:"d"}).totalUnits).toBe(2);
   }
 }
});

it("publishes the original guarded positive as a real regimen in either position of a sequence, leaving only its own dose conditional",()=>{
 for(const [s,absent] of [
  ["If dizzy, take 1 tablet at noon then take 2 tablets at bedtime.",2],
  ["Take 1 tablet at noon then if dizzy take 2 tablets at bedtime.",1]
 ] as const){const raw=parseSig(s),c=raw.meta.canonical.course!;
  for(const p of [raw,...(["en","th"] as const).map(locale=>parseSig(formatSig(c,"long",{locale,realizationMode:"normalized"}),{locale}))]){
   for(const d of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)]){
    const rows=importCanonicalCourse(d).stages.flatMap(s=>s.administrations);
    expect(rows.flatMap(r=>r.amounts?.map(a=>a.quantity.value)??[])).toEqual([1,2]);
    expect(rows.filter(r=>r.predicate?.kind==="state").map(r=>r.amounts![0].quantity.value)).toEqual([3-absent]);
    for(const present of [true,false])expect(calculateTotalUnits({dosage:d,from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",
      timeZone:"UTC",eventClock:{NOON:"12:00",HS:"22:00"},durationValue:1,durationUnit:"d",evaluateCondition:()=>present}).totalUnits).toBe(present?3:absent);
   }
  }
 }
});
