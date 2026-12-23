import {describe,it,expect} from "vitest";
import { AdviceArgumentRole, AdviceForce, AdvicePolarity, type AdviceFrame } from "../src/types";
import {resolveMedicationInstructionAction} from "../src/instruction-action-terminology";
import {selectedActionOrigin} from "../src/action-origin";
import {compileGrammar,lexeme} from "../src/composition/kernel";
import {clinicalActionPort,type ClinicalAction} from "../src/composition/grammar/action";
import {negativePort,signedPort,ownedActionRules} from "../src/composition/grammar/directive-scope/owned-action";
import {calculateTotalUnits, nextDueDoses, formatSig,parseSig,importCanonicalCourse,toFhirR5Dosages} from "../src";

describe("registered directive ownership",()=>{
  const def=resolveMedicationInstructionAction("crush")!;
  const frame:AdviceFrame={force:AdviceForce.Sequence,predicate:{lemma:"crush"},args:[],span:{start:7,end:12},sourceText:"crush"};
  const sameText:AdviceFrame={...frame,span:{...frame.span}};
  const head:ClinicalAction={definition:def,frame,directive:{frame,head:frame.span},attachmentClass:"procedure"};
  const mention={original:"Do not"};
  const operator={occurrence:mention,range:{start:0,end:6},next:7,prefixText:"Do not "};
  const grammar=compileGrammar({lexicalPorts:[negativePort,clinicalActionPort],phraseRules:ownedActionRules});
  const parse=(a:ClinicalAction,op=operator)=>grammar.parse(2,[
    lexeme(negativePort,0,1,op,op.occurrence),lexeme(clinicalActionPort,1,2,a,a.frame)
  ]).best(signedPort)?.value;
  it("signs the selected occurrence, without changing the shared affirmative head",()=>{
    const signed=parse(head)!;
    expect(signed.operator).toBe(mention);
    expect(signed.directive).toBe(head.directive);
    expect(signed.frame.polarity).toBe(AdvicePolarity.Negate);
    expect(signed.frame.sourceText).toBe("Do not crush");
    expect(selectedActionOrigin(signed.frame)).toBe(frame);
    expect(frame.polarity).toBeUndefined();
    expect(signed.target).toBeUndefined();
  });
  it("rejects different original directive, withholding and dose owners even at identical offsets",()=>{
    const argument={role:AdviceArgumentRole.Amount,text:"1 tablet",quantity:{value:1,unit:"tab"}};
    expect(parse({...head,directive:{frame:sameText,head:frame.span}})).toBeUndefined();
    expect(parse({...head,withholding:{frame:sameText,target:{}}})).toBeUndefined();
    expect(parse({...head,amount:{value:1,unit:"tab",actionBinding:{frame:sameText,argument}}})).toBeUndefined();
    expect(parse(head,{...operator,next:8})).toBeUndefined();
  });
  it("keeps a recognized medication target but cannot promote it to a positive medication",()=>{
    const target={frame,target:{},requiresNegation:true as const};
    const inputs=[lexeme(clinicalActionPort,0,1,{...head,withholding:target},frame)];
    expect(grammar.parse(1,inputs).best(signedPort)).toBeUndefined();
    const signed=parse({...head,withholding:target});
    expect(signed?.target).toBe(target);
    expect(signed?.amount).toBeUndefined();
  });
});
describe("authored signed scope at the public boundary",()=>{
  const time={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",
    timeZone:"UTC",eventClock:{HS:"22:00",NOON:"12:00"}};
  const course=(s:string)=>parseSig(s).meta.canonical.course!;
  const views=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)];
  it.each([2,4,8,16])("keeps %i negative occurrences and predicate ownership in raw and both generated languages",n=>{
    const negatives=Array.from({length:n},(_,i)=>i%2?"do not chew":"do not crush");
    const source="If dizzy, "+negatives.join(", ")+", then take 1 capsule at bedtime.";
    const raw=parseSig(source);
    const generated=(["en","th"] as const).map(locale=>parseSig(formatSig(raw.meta.canonical.course!,"long",{locale,realizationMode:"normalized"}),{locale}));
    for(const p of [raw,...generated])for(const v of views(p)){
      const members=importCanonicalCourse(JSON.parse(JSON.stringify(v))).stages.flatMap(s=>s.administrations);
      const gs=members.flatMap(m=>m.syntax?.instructionGraph?[m.syntax.instructionGraph]:[]);
      const warnings=gs.flatMap(g=>g.actions).filter(a=>a.polarity===AdvicePolarity.Negate);
      expect(warnings.map(w=>w.predicate.lemma)).toEqual(negatives.map((_,i)=>i%2?"chew":"crush"));
      const actual=gs.flatMap(g=>(g.relations??[]).filter(e=>e.kind==="if").map(e=>[g.actions[e.toActionIndex]?.authoredOccurrenceId,e.condition]));
      expect(actual.map(([id])=>id)).toEqual(warnings.map(w=>w.authoredOccurrenceId));
      expect(actual.every(([,predicate])=>!!predicate)).toBe(true);
      expect(members.flatMap(m=>m.amounts??[]).length).toBe(1);
      expect(calculateTotalUnits({...time,dosage:v,durationValue:7,durationUnit:"d"}).totalUnits).toBe(7);
      expect(nextDueDoses(v,{...time,limit:2})).toEqual(["2027-01-04T22:00:00+00:00","2027-01-05T22:00:00+00:00"]);
    }
  });
  it.each([
    ["Do not take 3 tablets at 08:00.","signed"],["If irritated, wash face.","positive"]
  ] as const)("keeps the Action in %s separate from the real noon dose in both orders and languages",(instruction,kind)=>{
    const positive="Take 1 tablet at noon.";
    for(const source of [instruction+" "+positive,positive+" "+instruction]) {
      const p=parseSig(source);
      for(const language of ["raw","en","th"] as const) {
        const read=language==="raw"?p:parseSig(formatSig(p.meta.canonical.course!,"long",{locale:language,realizationMode:"normalized"}),{locale:language});
        for(const original of views(read)) {
          const v=JSON.parse(JSON.stringify(original));
          const rows=importCanonicalCourse(v).stages.flatMap(s=>s.administrations);
          expect(rows.flatMap(r=>r.amounts??[]).map(q=>q.quantity)).toEqual([expect.objectContaining({value:1,unit:"tab"})]);
          const graphs=rows.flatMap(r=>r.syntax?.instructionGraph?[r.syntax.instructionGraph]:[]);
          const acts=graphs.flatMap(g=>g.actions);
          expect(acts.length).toBe(1);
          if(kind==="signed") {
            expect(acts[0].polarity).toBe(AdvicePolarity.Negate);
            expect(acts[0].args.find(a=>a.role===AdviceArgumentRole.Amount)?.quantity?.value).toBe(3);
            expect(acts[0].args.find(a=>a.role===AdviceArgumentRole.Time)?.normalized).toMatch(/^08:00/);
          } else {
            expect(acts[0].predicate.lemma).toBe("wash");
            expect(acts[0].polarity).not.toBe(AdvicePolarity.Negate);
            expect(acts[0].args.some(a=>a.role===AdviceArgumentRole.Site&&a.coding?.code==="89545001")).toBe(true);
            const scope=graphs.flatMap(g=>(g.relations??[]).filter(e=>e.kind==="if").map(e=>[g.actions[e.toActionIndex],e.condition]));
            expect(scope).toEqual([[acts[0],expect.objectContaining({coding:expect.objectContaining({code:"257553007"})})]]);
          }
          expect(nextDueDoses(v,{...time,limit:2})).toEqual(["2027-01-04T12:00:00+00:00","2027-01-05T12:00:00+00:00"]);
          expect(calculateTotalUnits({...time,dosage:v,durationValue:2,durationUnit:"d"}).totalUnits).toBe(2);
        }
      }
    }
  });
  it.each(["or","and"])("one original prohibitive operator licenses its unmarked %s conjunct without inventing a second source operator",op=>{
    const source="If dizzy, do not crush "+op+" chew. Take 1 tablet at noon.",p=parseSig(source);
    for(const locale of ["raw","en","th"] as const){
      const parsed=locale==="raw"?p:parseSig(formatSig(p.meta.canonical.course!,"long",{locale,realizationMode:"normalized"}),{locale});
      for(const v of views(parsed)){
        const rows=importCanonicalCourse(JSON.parse(JSON.stringify(v))).stages.flatMap(s=>s.administrations);
        const gs=rows.flatMap(r=>r.syntax?.instructionGraph?[r.syntax.instructionGraph]:[]);
        const operators=gs.flatMap(g=>g.actions).filter(a=>a.polarity===AdvicePolarity.Negate);
        expect(operators.map(a=>a.predicate.lemma)).toEqual(["crush","chew"]);
        if(locale==="raw")expect(operators.map(a=>a.polaritySource)).toEqual([undefined,"shared"]);
        const guarded=gs.flatMap(g=>(g.relations??[]).filter(e=>e.kind==="if").map(e=>g.actions[e.toActionIndex].authoredOccurrenceId));
        expect(guarded).toEqual(operators.map(a=>a.authoredOccurrenceId));
        expect(calculateTotalUnits({...time,dosage:v,durationValue:7,durationUnit:"d"}).totalUnits).toBe(7);
      }
    }
  });
  it("keeps a bare list negative across an overt coordinator, but never across an independent full stop",()=>{
    const s="Do not crush, chew or dissolve. Take 1 tablet daily.";
    const rows=course(s).stages.flatMap(r=>r.administrations);
    const neg=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).filter(a=>a.polarity===AdvicePolarity.Negate);
    expect(neg.map(a=>[a.predicate.lemma,a.polaritySource])).toEqual([["crush",undefined],["chew","shared"],["dissolve","shared"]]);
    const stop=course("Do not crush. Chew. Take 1 tablet daily.").stages.flatMap(r=>r.administrations);
    expect(stop.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).filter(a=>a.polarity===AdvicePolarity.Negate).map(a=>a.predicate.lemma)).toEqual(["crush"]);
    expect(stop.some(r=>r.method?.text?.toLowerCase()==="chew" || r.syntax?.instructionGraph?.actions.some(a=>a.predicate.lemma==="chew"&&!a.polarity))).toBe(true);
  });
  it.each([
    ["If dizzy, do not crush, take 1 capsule at bedtime.",["crush:404640003"],7],
    ["Take 1 capsule at bedtime, if dizzy, do not crush.",["crush:404640003"],7],
    ["If dizzy, do not crush, if itchy, do not chew.",["crush:404640003","chew:418363000"],0]
  ] as const)("requires original comma-facing doses or separately authored guards in %s",(source,owners,weekly)=>{
    const p=parseSig(source);
    for(const locale of ["raw","en","th"] as const) {
      const out=locale==="raw"?p:parseSig(formatSig(p.meta.canonical.course!,"long",{locale,realizationMode:"normalized"}),{locale});
      for(const v of views(out)){
        const rows=importCanonicalCourse(JSON.parse(JSON.stringify(v))).stages.flatMap(s=>s.administrations);
        const actual=rows.flatMap(a=>{
          const g=a.syntax?.instructionGraph;
          return (g?.relations??[]).filter(e=>e.kind==="if").map(e=>{
            const c=e.condition;
            return g!.actions[e.toActionIndex].predicate.lemma+":"+(c&&"coding" in c?c.coding?.code:undefined);
          });
        });
        expect(actual).toEqual(owners);
        if(weekly)expect(calculateTotalUnits({...time,dosage:v,durationValue:7,durationUnit:"d"}).totalUnits).toBe(weekly);
        else expect(rows.flatMap(a=>a.amounts??[])).toEqual([]);
      }
    }
  });
  it.each(["; ",". "])("does not drag an independent warning under the earlier IF (%s)",separator=>{
    const c=course("If dizzy, do not crush"+separator+"do not chew.");
    const graphs=c.stages.flatMap(s=>s.administrations).flatMap(a=>a.syntax?.instructionGraph?[a.syntax.instructionGraph]:[]);
    const result=graphs.flatMap(g=>(g.relations??[]).filter(e=>e.kind==="if").map(e=>g.actions[e.toActionIndex]?.predicate.lemma));
    expect(result).toEqual(["crush"]);
    expect(graphs.flatMap(g=>g.actions).filter(a=>a.polarity===AdvicePolarity.Negate).map(a=>a.predicate.lemma)).toEqual(["crush","chew"]);
  });
});
