import {describe,expect,it} from "vitest";
import {calculateTotalUnits,parseSig} from "../src/index";
const window={orderedAt:"2026-01-05T00:00:00Z",from:"2026-01-05T00:00:00Z",durationValue:2,durationUnit:"d" as const,timeZone:"UTC"};

describe("a measured administration and its authored care directions",()=>{
 it.each([
  ["shake well before use","discard after 14 days","shake"],
  ["wash hands before use","discard remainder","wash"]
 ])("retains the actual %s and %s without lending them doses",(head,tail,lemma)=>{
  const input="5 ml tid, "+head+", "+tail,result=parseSig(input);
  const members=result.meta.canonical.course!.stages.flatMap(s=>s.administrations);
  const measured=members.filter(a=>a.amounts?.some(x=>x.quantity));
  expect(measured.map(x=>x.amounts?.[0]?.quantity)).toMatchObject([{value:5,unit:"mL"}]);
  expect(measured[0].schedule?.recurrence).toMatchObject({frequency:3,period:1,periodUnit:"d"});
  const actions=result.meta.canonical.clauses.flatMap(c=>c.instructionGraph?.actions??[]);
  const care=actions.find(a=>a.predicate.lemma===lemma),discard=actions.find(a=>a.predicate.lemma==="discard");
  expect(care?.args).toEqual(expect.arrayContaining([expect.objectContaining({role:"activity",relation:"before",conceptId:"use"})]));
  expect(discard?.args).toEqual(expect.arrayContaining([expect.objectContaining(lemma==="shake"?{role:"duration",relation:"after",quantity:{value:14,unit:"d"}}:{role:"object",text:"remainder"})]));
  expect(calculateTotalUnits({...window,dosage:result}).totalUnits).toBe(30);
 });
 it.each(["keep refrigerated","xyz"])("a remaining unsupported modifier stays visible: %s",tail=>{
  const input="5 ml tid, shake well before use, "+tail,result=parseSig(input);
  const members=result.meta.canonical.course!.stages.flatMap(s=>s.administrations);
  const m=members.find(x=>x.amounts?.some(q=>q.quantity?.value===5&&q.quantity.unit==="mL"));
  expect((m?.provisionalSchedule??m?.schedule)?.recurrence).toMatchObject({frequency:3,period:1,periodUnit:"d"});
  expect(result.meta.canonical.course?.instruction).toBe(input);
  if(result.meta.leftoverText?.includes(tail)){
    expect(m?.provisionalSchedule).toBeDefined();expect(()=>calculateTotalUnits({...window,dosage:result})).toThrow();
  }else{
    // A future registered storage instruction may legitimately stop being a leftover.
    expect(tail).not.toBe("xyz");expect(result.meta.canonical.clauses.flatMap(c=>c.instructionGraph?.actions??[]).some(a=>a.sourceText?.includes(tail))).toBe(true);
  }
 });
});
