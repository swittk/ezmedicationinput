import {punctuationSources,punctuationRules} from "../../src/composition/grammar/program/terminal";
import {enclosureSources} from "../../src/composition/grammar/coordination/enclosures";
import {measurementGrammar} from "../../src/composition/grammar/quantity/measurement";
import {unitGrammar} from "../../src/composition/grammar/quantity/unit";
import {magnitudeGrammar} from "../../src/composition/grammar/quantity/magnitude";
import {expect,it} from "vitest";
import {install} from "../../src/composition/registry";
import {compileBoundedGrammar} from "../../src/composition/bounded";
import {certifiedWeeklyGrammar,certifiedTemporalGrammar,periodPort,timedMeasuredMemberPort} from "../../src/composition/grammar/temporal/certified";
import {measuredActionGrammar,measuredMemberPort} from "../../src/composition/grammar/action/certified";
import {ParserState} from "../../src/parser-state";
import {tokenize} from "../../src/parser";
import type {CompositionSourceContext} from "../../src/composition/source-context";
// Scope can observe only registered original delimiters. Include the same
// enclosure and punctuation issuers as the complete grammar.
const slice=[magnitudeGrammar,measurementGrammar,unitGrammar,measuredActionGrammar,
 certifiedTemporalGrammar,certifiedWeeklyGrammar,{lexicalPorts:[...enclosureSources,...punctuationSources],phraseRules:punctuationRules}];
const g=compileBoundedGrammar({lexicalPorts:slice.flatMap(f=>f.lexicalPorts),phraseRules:slice.flatMap(f=>f.phraseRules)});
const configured=install(slice,[periodPort,measuredMemberPort,timedMeasuredMemberPort]);
function run(s:string){
 const tokens=tokenize(s,{}),ctx:CompositionSourceContext={state:new ParserState(s,tokens),tokens,limit:tokens.length,dateSpans:[]};
 return configured(ctx);
}
it("certifies every actual cross-boundary posting and the complete installed source incidence",()=>{
 expect(g.certificate.supported).toBe(true);
 const post=g.certificate.rows.find(r=>r.id==="time.positive-holder-postposed")!;
 expect(post.issues).toEqual([]);expect(Number(post.rightBucket)).toBeGreaterThan(0);expect(Number.isFinite(Number(post.rightBucket))).toBe(true);
});
it.each([
 ["Take 1 tablet at 8:00 pm",{timeOfDay:["20:00:00"]}],["Take 1 tablet at noon",{when:["NOON"]}],["At noon take 1 tablet",{when:["NOON"]}],
 ["รับประทานครั้งละ 1 เม็ด ตอนเที่ยง",{when:["NOON"]}],["Take 2 tablets at 08:00",{timeOfDay:["08:00:00"]}],
 ["Take 2 tablets q8h",{period:8,periodUnit:"h"}],["Take 2 tablets every 8 hours",{period:8,periodUnit:"h"}],
 ["Take 2 tablets twice every 24 hours",{frequency:2,period:24,periodUnit:"h"}],
 ["รับประทานครั้งละ 2 เม็ด 2 ครั้ง ทุก 24 ชั่วโมง",{frequency:2,period:24,periodUnit:"h"}],
 ["Take 2 tablets once daily",{frequency:1,period:1,periodUnit:"d"}],
 ["Take 2 tablets on Monday",{dayOfWeek:["mon"]}]
])("retains the exact positive beneficiary, numeric substance and independently selected Time: %s",(s,want)=>{
 const m=run(String(s)).best(measuredMemberPort)?.value;expect(m?.synsem.head.schedule).toMatchObject(want);
 expect(m!.synsem.valence.temporal!.constraints![0].owner).toBe(m!.administration!.owner);
 expect(m!.synsem.head.dose).toBe(m!.administration!.quantity);
});
it.each(["Do not take 3 tablets at noon","Wash hands at noon","Take 1 tablet unless noon","Mix 1 sachet at noon","At noon","Take 1 tablet 8 hours"])
 ("cannot grant time to a hidden or nonexistent administration: %s",s=>expect(run(s).best(measuredMemberPort)).toBeUndefined());
it("publishes a period independent of its numerator",()=>{
 const p=run("every 24 hours").best(periodPort)?.value;
 expect(p?.schedule).toMatchObject({period:24,periodUnit:"h"});
 expect(run("twice every 24 hours").best(periodPort)).toBeUndefined();
 const range=run("q6-8h").best(periodPort);
 expect(range?.value.schedule).toMatchObject({period:6,periodMax:8,periodUnit:"h"});
});

import {parseSig,nextDueDoses,calculateTotalUnits,toFhirR5Dosages,formatSig} from "../../src";
it.each([["Take 1 tablet at noon",2,12],["Take 1 tablet every 8 hours",6,0],["Take 1 tablet twice every 24 hours",4,9],
 ["Take 1 tablet at 8:00 pm",2,20]] as const)("strict public projection and independently tokenized English/Thai normalized wording: %s",(s,supply,_hour)=>{
 const p=parseSig(s),e={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:2,durationUnit:"d" as const,limit:4};
 const due=nextDueDoses(p.meta.canonical.course!,e);expect(due.length).toBeGreaterThan(0);
 for(const raw of [p.meta.canonical.course,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){
   const d=JSON.parse(JSON.stringify(raw));expect(calculateTotalUnits({...e,dosage:d}).totalUnits).toBe(supply);expect(nextDueDoses(d,e)).toEqual(due);
   for(const locale of ["en","th"] as const){
   const cold=parseSig(formatSig(d,"long",{locale,realizationMode:"normalized"}),{locale});expect(cold.meta.leftoverText).toBeFalsy();
   expect(calculateTotalUnits({...e,dosage:cold.fhirNext}).totalUnits).toBe(supply);expect(nextDueDoses(cold.fhirNext,e)).toEqual(due); }
 }
});
