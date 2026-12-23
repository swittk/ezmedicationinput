import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages} from "../../src";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
import {checkBoundedGrammar} from "../../src/composition/bounded";
import {install,families} from "../../src/composition/registry";
import {createDirectiveScopeGrammar,certifiedDirectiveGrammar} from "../../src/composition/grammar/directive-scope/certified";
import {guardPort} from "../../src/composition/grammar/directive-scope/condition";
import type {ParseOptions} from "../../src/types";

it("certifies finding and polarity joins from immutable original vocabulary rather than an asserted maximum",()=>{
  const g={phraseRules:families.flatMap(f=>f.phraseRules),lexicalPorts:families.flatMap(f=>f.lexicalPorts)};
  const receipt=checkBoundedGrammar(g);expect(receipt.supported).toBe(true);
  for(const id of ["directive-scope.condition","directive-scope.explicit-negative-quantity"]){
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
 entry.aliases![0]="changed caller alias";entry.coding!.code="revised";
 for(const [label,code] of [["if changed caller alias","revised"],["if custom extended ocular irritation",undefined],["if "+custom,"revised"]] as const){
   const tokens=tokenize(label,options),ctx={state:new ParserState(label,tokens),tokens,limit:tokens.length,dateSpans:[],options};
   expect(recognize(ctx).best(guardPort)?.value.predicate.coding?.code).toBe(code);
 }
 expect(family).not.toBe(certifiedDirectiveGrammar);
});
