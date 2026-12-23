import {it,expect} from "vitest";
import {install} from "../../src/composition/registry";
import {registerMedicationGrammarFamilies,medicationGrammarFamilies} from "../../src/composition/language-families";
import {ParserState} from "../../src/parser-state";
import type {GrammarFamily} from "../../src/composition/family";
it("reuses immutable terminology identities and invalidates only on replacement or explicit registration",()=>{
 let setups=0,reads=0;
 const empty:GrammarFamily={lexicalPorts:[],phraseRules:[]},family:GrammarFamily={...empty,configured:{byLocale:true,catalogKeys:["unitMap"],using:o=>{setups++;Object.keys(o.unitMap??{});return empty;}}};
 const locale="qaa",catalog=new Proxy({x:"tab"},{ownKeys(o){reads++;return Reflect.ownKeys(o);}});
 const parse=install([family],undefined,medicationGrammarFamilies);
 const check=(unitMap:Record<string,string>)=>parse({state:new ParserState("",[]),tokens:[],limit:0,dateSpans:[],options:{locale,unitMap}});
 check(catalog);check(catalog);expect([setups,reads]).toEqual([1,1]);
 check({x:"g"});check(catalog);expect([setups,reads]).toEqual([2,1]);
 registerMedicationGrammarFamilies(locale,[empty]);check(catalog);check(catalog);expect([setups,reads]).toEqual([3,2]);
 registerMedicationGrammarFamilies(locale,[]);
});

import {parseSig} from "../../src";
it("a warm public parse does not walk the caller's unchanged unit dictionary",()=>{
 let keys=0;const units=new Proxy({sampleunit:"tab"},{ownKeys(c){keys++;return Reflect.ownKeys(c);}}),opts={unitMap:units};
 const parse=()=>parseSig("Take 2 sampleunit at noon.",opts).fhir[0]?.doseAndRate?.[0]?.doseQuantity?.value;
 expect(parse()).toBe(2);const warm=keys;expect(parse()).toBe(2);expect(keys).toBe(warm);
});

import {registerSigLocalization} from "../../src/localization-registry";
import {ENGLISH_COURSE} from "../../src/locales/course/en";
it("recompiles choice-heading vocabulary when its original course wording is replaced",()=>{
 const locale="qgh",run=(prefix:string)=>parseSig(prefix+" Take 1 tablet at noon or take 2 tablets at bedtime.",{locale}).fhir.filter(d=>d.doseAndRate?.length).length;
 registerSigLocalization({locale,course:{...ENGLISH_COURSE,choicePrefix:"Selector A:"}});
 expect(run("Selector A:")).toBe(2);expect(run("Selector B:")).toBe(0);
 registerSigLocalization({locale,course:{...ENGLISH_COURSE,choicePrefix:"Selector B:"}});
 expect(run("Selector B:")).toBe(2);expect(run("Selector A:")).toBe(0);
});
