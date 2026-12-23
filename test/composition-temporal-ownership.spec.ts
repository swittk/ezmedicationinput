import { parseSig, calculateTotalUnits, nextDueDoses, formatSig, toFhirR5Dosages } from "../src";
import { describe, expect, it } from "vitest";
import { compileGrammar, lexeme, port, unary } from "../src/composition/kernel";
import { memberPort, programPort, type CompositionMember } from "../src/composition/domain";
import { programRules, programLexicalPorts, markerLexicalReceipts } from "../src/composition/grammar/program";
import { temporalRules, temporalLexicalPorts, temporalLexicalReceipts } from "../src/composition/grammar/temporal";
import { lexInput } from "../src/lexer/lex";
import { annotateLexTokens } from "../src/lexer/meaning";
import { ParserState } from "../src/parser-state";
import { clauseProjectionDependencies } from "../src/parser";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import { AdviceForce, type AdviceFrame, EventTiming, FhirDayOfWeek } from "../src/types";

const fixture=port<CompositionMember>("fixture.clinical",m=>m.key);
const admission=unary({id:"fixture.original-clinical-member",input:fixture,out:memberPort,apply:m=>m.value});
const g=compileGrammar({lexicalPorts:[fixture,...temporalLexicalPorts,...programLexicalPorts],
  phraseRules:[admission,...programRules,...temporalRules]});
const tablet={unit:"tab",value:1};
function selected(s:string) {
  const rawTokens=lexInput(s),tokens=annotateLexTokens(rawTokens),state=new ParserState(s,tokens);
  const ctx:HpsgClauseContext={state,tokens,rawTokens,limit:tokens.length,dateSpans:[],clinicalCache:{},
    deps:clauseProjectionDependencies(state),project:false};
  // The deliberately fixed three-token measured host supplies the same
  // original dose object; it may not absorb or fabricate a Time daughter.
  const range={start:0,end:tokens[2].sourceEnd};
  const owner:AdviceFrame={force:AdviceForce.Instruction,predicate:{lemma:"take"},args:[],span:range,sourceText:s.slice(0,range.end)};
  const member:CompositionMember={key:[owner,tablet],sourceRange:range,temporalBoundary:{before:owner,after:owner},
    administration:{owner,quantity:tablet},synsem:{head:{dose:tablet},valence:{instructionActions:[owner]},cont:{}}};
  const p=g.parse(tokens.length,[lexeme(fixture,0,3,member,tablet),...temporalLexicalReceipts(ctx),...markerLexicalReceipts(ctx)]).best(programPort);
  expect(p).toBeDefined();
  for(const m of p!.value.members)expect(m.synsem.head.dose).toBe(tablet);
  return p!.value;
}
describe("registered temporal composition of the original measured owner",()=>{
  it.each(["Take 1 tablet at noon","กิน 1 เม็ด ตอนเที่ยง"])("keeps the original amount at NOON: %s",s=>{
    expect(selected(s).members[0].synsem.head.schedule?.when).toEqual([EventTiming.Noon]);
  });
  it("distinguishes two selected weekdays from the choice of one weekday",()=>{
    const joint=selected("Take 1 tablet Monday and Tuesday");
    expect(joint.members[0].synsem.head.schedule?.dayOfWeek).toEqual([FhirDayOfWeek.Monday,FhirDayOfWeek.Tuesday]);
    const alt=selected("Take 1 tablet Monday or Tuesday");
    expect(alt.members.map(m=>m.synsem.head.schedule?.dayOfWeek)).toEqual([[FhirDayOfWeek.Monday],[FhirDayOfWeek.Tuesday]]);
    expect(alt.members[0].choice!.groupId).toBe(alt.members[1].choice!.groupId);
    expect(alt.members[0].choice!.branchId).not.toBe(alt.members[1].choice!.branchId);
  });
  it.each(["q8h max 3 doses per day","max 3 doses per day, every 8 hours"])("keeps a daily cap distinct from a total count: %s",tail=>{
    const t=selected("Take 1 tablet "+tail).members[0].synsem.head.schedule!;
    expect(t).toMatchObject({period:8,periodUnit:"h",occurrenceCap:{max:3,period:1,periodUnit:"d"}});
    expect(t.count).toBeUndefined();expect(t.countMax).toBeUndefined();
  });
});

import { recognize } from "../src/composition/registry";
const evaluation={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:2,durationUnit:"d" as const};
describe("registered phase predecessor",()=>{
  it.each([
    ["Take 1 tablet now, then repeat 2 tablets for 3 doses q6h",7],
    ["Take 1 tablet now then repeat every 8 hours for 3 doses",4],
    ["Take 1 tablet every 6 hours for 3 doses, then take 2 tablets every 8 hours",11],
    ["Take 1 tablet at 08:00 for 1 day. Then take 2 tablets at the same times.",3],
  ] as const)("reconstructs the same selected quantities and bounded timing: %s",(text,want)=>{
    const p=parseSig(text);
    for(const data of [p.meta.canonical.course,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){
      const dosage=JSON.parse(JSON.stringify(data));
      expect(calculateTotalUnits({...evaluation,dosage}).totalUnits).toBe(want);
      for(const locale of ["en","th"] as const){
        const cold=parseSig(formatSig(dosage,"long",{locale,realizationMode:"normalized"}),{locale});
        expect(cold.meta.leftoverText).toBeFalsy();
        expect(calculateTotalUnits({...evaluation,dosage:cold.fhirNext}).totalUnits).toBe(want);
      }
    }
  });
  it("does not borrow a tablet's dose to administer a different Repeat unit",()=>{
    const p=parseSig("Take 1 tablet now then repeat 2 mL q6h for 3 doses");
    const meds=p.meta.canonical.course.stages.flatMap(s=>s.administrations).flatMap(a=>a.amounts??[]);
    expect(meds.map(a=>a.quantity.value)).toEqual([1]);
  });
  it.each(["regular","bare","explicit","reference"])("packs original live binding slots, not prefix paths: %s",kind=>{
    let previous=0;
    for(const n of [2,4,8,16]){
      const input=Array.from({length:n},(_,i)=>!i?"take 1 tablet at 08:00 for 1 day":
        kind==="bare"?"repeat every 6 hours for 2 doses":
        kind==="explicit"?"repeat "+(i+1)+" tablets every 6 hours for 2 doses":
        kind==="reference"?"take "+(i+1)+" tablets at the same times for 1 day":"take "+(i+1)+" tablets every 6 hours for 2 doses").join(", then ");
      const rawTokens=lexInput(input),tokens=annotateLexTokens(rawTokens),state=new ParserState(input,tokens);
      const r=recognize({state,rawTokens,tokens,limit:tokens.length,dateSpans:[],clinicalCache:{},deps:clauseProjectionDependencies(state),project:false});
      const out=r.best(programPort)!.value;
      expect(out.members.map(m=>m.phase??0)).toEqual(Array.from({length:n},(_,i)=>i));
      expect(out.members.map(m=>m.synsem.head.dose?.value)).toEqual(Array.from({length:n},(_,i)=>kind==="bare"?1:i+1));
      if(previous)expect(r.metrics.binaryAttempts).toBeLessThan(previous*3);
      previous=r.metrics.binaryAttempts;
    }
  });
});

describe("temporal attachment consumes the original open exterior side",()=>{
  it.each([". ","; "])("keeps the prohibited clock on its own amount regardless of order (%s)",sep=>{
    for(const segments of [["Take 1 tablet at noon","Do not take 3 tablets at 08:00"],["Do not take 3 tablets at 08:00","Take 1 tablet at noon"]]){
      const p=parseSig(segments.join(sep)+".");
      for(const data of [p.meta.canonical.course,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){
        const dosage=JSON.parse(JSON.stringify(data));
        expect(calculateTotalUnits({...evaluation,dosage}).totalUnits).toBe(2);
        for(const locale of ["en","th"] as const){
          const label=formatSig(dosage,"long",{locale,realizationMode:"normalized"});
          expect(label).toContain("08");
          const fresh=parseSig(label,{locale});
          expect(fresh.meta.leftoverText).toBeFalsy();
          expect(calculateTotalUnits({...evaluation,dosage:fresh.fhirNext}).totalUnits).toBe(2);
        }
      }
    }
  });
  it("retains a genuinely independent positive morning amount",()=>{
    const p=parseSig("Take 1 tablet at noon. Take 3 tablets at 08:00.");
    expect(calculateTotalUnits({...evaluation,dosage:p.fhirNext}).totalUnits).toBe(8);
  });
});

describe("calendar relations keep independent start, end, event and ceiling meanings",()=>{
  const ten={...evaluation,durationValue:10,limit:12};
  it.each([
    ["from January 4, 2027 through January 8, 2027",[4,5,6,7,8]],
    ["after 2027-01-04 until 2027-01-08",[5,6,7,8]],
    ["after 2027-01-04 before 2027-01-08",[5,6,7]]
  ] as const)("uses the authored civil boundaries: %s",(span,dates)=>{
    const p=parseSig("Take 1 tablet at noon "+span);
    function check(dosage:Parameters<typeof nextDueDoses>[0]){
      expect(nextDueDoses(dosage,ten).map(d=>new Date(d).getUTCDate())).toEqual(dates);
      expect(calculateTotalUnits({...ten,dosage}).totalUnits).toBe(dates.length);
    }
    for(const data of [p.meta.canonical.course,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){
      const dosage=JSON.parse(JSON.stringify(data));check(dosage);
      for(const locale of ["en","th"] as const){
        const cold=parseSig(formatSig(dosage,"long",{locale,realizationMode:"normalized"}),{locale});
        expect(cold.meta.leftoverText).toBeFalsy();check(cold.fhirNext);
      }
    }
  });
  it("a per-day quantity ceiling is not a new order, nor a total-course count",()=>{
    for(const [s,count] of [["Take 1 tablet every 4 hours",12],["Take 1 tablet every 4 hours maximum 3 tablets per day",6]] as const){
      const p=parseSig(s);
      for(const locale of ["en","th"] as const){
        const cold=parseSig(formatSig(p.fhirNext,"long",{locale,realizationMode:"normalized"}),{locale});
        expect(cold.meta.leftoverText).toBeFalsy();expect(calculateTotalUnits({...evaluation,dosage:cold.fhirNext}).totalUnits).toBe(count);
      }
    }
  });
});

describe("elapsed occurrence versus a ceiling",()=>{
 it.each([
  ["Take 1 tablet now then repeat 2 tablets after 6 hours.",3,["04T00:00","04T06:00"]],
  ["Take 1 tablet at 08:00 (30 minutes earlier each time).",2,["04T07:30","05T07:30"]]
 ] as const)("preserves true positions in every origin's own normalized labels: %s",(text,want,positions)=>{
   const p=parseSig(text);
   function check(dosage:Parameters<typeof nextDueDoses>[0]){
     expect(calculateTotalUnits({...evaluation,dosage}).totalUnits).toBe(want);
     expect(nextDueDoses(dosage,{...evaluation,limit:2}).map(d=>new Date(d).toISOString().slice(8,16))).toEqual(positions);
   }
   for(const data of [p.meta.canonical.course,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){
    const d=JSON.parse(JSON.stringify(data));check(d);
    for(const locale of ["en","th"] as const){
     const cold=parseSig(formatSig(d,"long",{locale,realizationMode:"normalized"}),{locale});
     expect(cold.meta.leftoverText).toBeFalsy();check(cold.fhirNext);
    }
   }
 });
 it("does not equate repeat up to three to an obligation for a second administration",()=>{
   const p=parseSig("Take 1 tablet now then repeat 2 tablets after 6 hours up to 3 doses.");
   expect(nextDueDoses(p.fhirNext,{...evaluation,limit:4}).length).toBe(1);
   expect(()=>calculateTotalUnits({...evaluation,dosage:p.fhirNext})).toThrow();
 });
});
