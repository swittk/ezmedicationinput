import {magnitudeGrammar} from "../../src/composition/grammar/quantity/magnitude";
import {measurementGrammar} from "../../src/composition/grammar/quantity/measurement";
import {unitGrammar} from "../../src/composition/grammar/quantity/unit";
import type {GrammarFamily} from "../../src/composition/family";
const withQuantity=(a:GrammarFamily)=>({lexicalPorts:[...a.lexicalPorts,...magnitudeGrammar.lexicalPorts,...measurementGrammar.lexicalPorts,...unitGrammar.lexicalPorts],phraseRules:[...a.phraseRules,...magnitudeGrammar.phraseRules,...measurementGrammar.phraseRules,...unitGrammar.phraseRules]});
import {originalReceipts} from "../../src/composition/registered-source";
import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages} from "../../src";
import type {ParseOptions} from "../../src/types";
import {checkLexicalWork,compileBoundedGrammar} from "../../src/composition/bounded";
import {measuredActionGrammar,measuredMemberPort} from "../../src/composition/grammar/action/certified";
import {ParserState} from "../../src/parser-state";
import {tokenize} from "../../src/parser";
function wires(s:string,options?:ParseOptions){const p=parseSig(s,options);return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)];}
function measured(w:Parameters<typeof importCanonicalCourse>[0]){return importCanonicalCourse(w).stages.flatMap(x=>x.administrations).filter(a=>a.amounts?.length);}
it.each([["Suck on 1 tablet",1,"tab","764498003"],["Allow to dissolve in mouth 2 tablets",2,"tab","823034001"],
 ["Administer medication 2 tablets",2,"tab","738990001"],["Apply again 1 g",1,"g","738991002"],["Instill again 2 drops",2,"drop","738994005"]] as const)
("uses the entire registered original action rather than a shorter lexical competitor: %s",(s,q,u,code)=>{
  const raw=wires(s),labels=new Set<string>();
  for(const w of raw)for(const locale of ["en","th"])labels.add(formatSig(w,"long",{locale,realizationMode:"normalized"}));
  for(const w of [...raw,...Array.from(labels).flatMap(s=>wires(s))]){
    const meds=measured(w);expect(meds).toHaveLength(1);expect(meds[0].amounts).toMatchObject([{quantity:{value:q,unit:u}}]);expect(meds[0].method?.coding?.[0].code).toBe(code);
  }
});
it("installs the actual caller's multilingual vocabulary and excludes saved codes, dependent-only and object-licensed aliases",()=>{
 const input={code:"z-patient-method",display:"Clinic dose",semanticClass:"administer",procedural:false,definesDose:true,acceptsAmount:true,
   administrationMethod:{system:"urn:clinic",code:"deliver",display:"Clinic dose"},aliases:["deliver clinic dose","clinic dose of"],
   objectLicensedAliases:{"clinic dose of":["medication"]},sequenceAliases:["after clinic pass"],localeAliases:{th:["ให้สูตรพิเศษ"]}};
 const opts:ParseOptions={instructionActionMap:{"clinic patient delivery":input}};
 for(const s of ["clinic patient delivery 2 tablets","deliver clinic dose 2 tablets","ให้สูตรพิเศษ 2 เม็ด"])
   for(const w of wires(s,opts)){const m=measured(w);expect(m).toHaveLength(1);expect(m[0].method?.coding?.[0].code).toBe("deliver");}
 for(const s of ["z-patient-method 2 tablets","after clinic pass 2 tablets","clinic dose of 2 tablets","deliver clinic 2 tablets"])
   for(const w of wires(s,opts))expect(measured(w)).toEqual([]);
 // A different immutable vocabulary does not borrow the first install's license.
 for(const w of wires("deliver clinic dose 2 tablets",{instructionActionMap:{"deliver clinic dose":{procedural:true,definesDose:false}}}))expect(measured(w)).toEqual([]);
});
it("binds each actual selected original extent and rejects replacing its quantity with a same-position foreign reading",()=>{
 const s="Allow to dissolve in mouth 2 tablets",tokens=tokenize(s,{}),ctx={state:new ParserState(s,tokens),tokens,limit:tokens.length,dateSpans:[]};
 const family=withQuantity(measuredActionGrammar),facts=originalReceipts(family.lexicalPorts,ctx),g=compileBoundedGrammar(family);
 const original=facts.find(x=>x.port.id==="quantity.native-number")!,wrong={...original,selectedResult:{value:{...original.selectedResult!.value,value:999}}};
 expect(()=>g.parse(tokens.length,facts.map(f=>f===original?wrong:f),[measuredMemberPort],tokens,ctx)).toThrow(/Substituted/);
 const result=g.parse(tokens.length,facts,[measuredMemberPort],tokens,ctx).best(measuredMemberPort)?.value;
 expect(result?.selectedAction?.head?.source.first).toBe(tokens[0]);expect(result?.selectedAction?.head?.source.last).toBe(tokens[4]);
});
it("prefers the exact caller's authorized lexical reading independent of posting order, not the canonical stock alias",()=>{
 const s="รับประทาน 2 เม็ด",options:ParseOptions={instructionActionMap:{"รับประทาน":{code:"z-configured-method",display:"Custom",
  procedural:false,definesDose:true,acceptsAmount:true,administrationMethod:{system:"urn:clinic",code:"configured",display:"Custom"}}}};
 const tokens=tokenize(s,options),ctx={tokens,options,state:new ParserState(s,tokens),dateSpans:[],limit:tokens.length};
 const family=withQuantity(measuredActionGrammar.configured!.using(options)),facts=originalReceipts(family.lexicalPorts,ctx),g=compileBoundedGrammar(family);
 expect(facts.filter(f=>f.port.id.startsWith("action.vocabulary.")).map(f=>f.selectedResult!.value.definition.code)).toEqual(["z-configured-method"]);
 const control="Take 2 tablets";for(const w of wires(control,options))expect(measured(w)).toHaveLength(1);
 for(const fs of [facts,[...facts].reverse()])expect(g.parse(tokens.length,fs,[measuredMemberPort],tokens,ctx).best(measuredMemberPort)?.value.selectedAction?.definition.code).toBe("z-configured-method");
});

it("certifies actual dictionary recognition and defers original head construction, not numeric endpoint inference",()=>{
 const {ports}=checkLexicalWork(measuredActionGrammar),heads=ports.filter(p=>p.id.startsWith("action.vocabulary."));
 expect(heads).toHaveLength(2);for(const p of heads){expect(p.issues).toEqual([]);expect(p.selected).toBe("deferred");expect(p.work?.basis).toBe("immutable-trie");}
 expect(ports.find(p=>p.id==="action.per-dose-atom")?.issues).toEqual([]);
});
