import {describe,it,expect} from "vitest";
import { AdviceArgumentRole, AdviceForce, AdvicePolarity, type AdviceFrame } from "../src/types";
import {resolveMedicationInstructionAction} from "../src/instruction-action-terminology";
import {selectedActionOrigin} from "../src/action-origin";
import {compileGrammar,lexeme} from "../src/composition/kernel";
import {clinicalActionPort,type ClinicalAction} from "../src/composition/grammar/action";
import {negativePort,signedPort,ownedActionRules} from "../src/composition/grammar/directive-scope/owned-action";
import {formatSig,parseSig,importCanonicalCourse,toFhirR5Dosages} from "../src";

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
