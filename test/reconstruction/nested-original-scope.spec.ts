import {expect,it} from "vitest";
import {lexInput} from "../../src/lexer/lex";
import {calculateTotalUnits,formatSig,importCanonicalCourse,nextDueDosesDetailed,parseSig,toFhirR5Dosages} from "../../src";
const at="2027-01-04T00:00:00Z",opts={from:at,orderedAt:at,timeZone:"UTC",eventClock:{CV:"08:30"},limit:3,durationValue:2,durationUnit:"d" as const};
function geometry(input:string){
 const tokens=lexInput(input),keys=new Set<string>();let nominations=0;
 for(const t of tokens)for(const q of [t.parenthesis,t.closingParenthesis,t.openingScope,t.closingScope]){
  if(q){keys.add(q.start+":"+q.end);nominations++;}
 }
 return {keys,nominations,tokens};
}
it("preserves all distinct authored intervals in branched and deeply one-sided forests, without every-pair expansion",()=>{
 for(const n of [1,8,64,256,1024]){
  const s="(".repeat(n)+"zlor"+") grel".repeat(n-1)+")",g=geometry(s);
  expect(g.tokens).toHaveLength(n);
  expect(g.keys).toEqual(new Set(g.tokens.map(t=>n+":"+t.sourceEnd)));
  expect(g.nominations).toBeLessThanOrEqual(4*n);
  const r="(grel ".repeat(n-1)+"(zlor"+")".repeat(n),h=geometry(r);
  expect(h.keys).toEqual(new Set(h.tokens.map(t=>t.sourceStart+":"+(r.length-n))));
  expect(h.nominations).toBeLessThanOrEqual(4*n);
 }
 const both=geometry("((zlor grel) (zlor grel))");
 expect(both.keys).toEqual(new Set(["2:11","14:23","2:23"]));
 const repeat=geometry("(".repeat(2048)+"zlor"+")".repeat(2048));
 expect(repeat.keys).toEqual(new Set(["2048:2052"]));expect(repeat.nominations).toBeLessThanOrEqual(4);
});
it("does not create scope across a missing physical delimiter or an unrelated ignored mark",()=>{
 expect(geometry("((zlor grel) grel").keys).toEqual(new Set(["2:11"]));
 expect(geometry(")zlor grel(").keys.size).toBe(0);
 const t=geometry("((zlor grel) grel \\)");expect(t.keys).toEqual(new Set(["2:11"]));
});
const tablet="Take 1 tablet ",a=tablet+"at 8 am",choice="(Choose one: "+tablet+"30 minutes before dinner or "+tablet+"1 hour after dinner)";
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>structuredClone(w));
it.each([[false,false],[false,true],[true,false],[true,true]])("a heading attaches to its adjacent opener, not a nested opener sharing the same lexical edge: reversed %s, bounded %s",(reverse,bounded)=>{
 const text="One administration schedule: ("+(reverse?choice+"; "+a:a+"; "+choice)+")"+(bounded?" for 3 doses":"");
 const checked=new Set<string>();
 function verify(w:ReturnType<typeof wires>[number]){
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  expect(rows).toHaveLength(3);expect(rows.every(m=>m.amounts?.[0].quantity?.value===1)).toBe(true);
  const budgets=rows.map(m=>m.schedule?.recurrence?.sharedCount);
  expect(budgets.every(b=>b?.sameAdministration&&b.count===(bounded?3:undefined))).toBe(true);
  expect(new Set(budgets.map(b=>b!.groupId)).size).toBe(1);
  expect(rows.filter(m=>!m.choice).map(m=>m.schedule?.recurrence?.clocks)).toEqual([["08:00:00"]]);
  const arms=rows.filter(m=>m.choice);expect(arms.map(m=>[m.schedule?.recurrence?.anchors,m.schedule?.recurrence?.offset])).toEqual([[["ACV"],30],[["PCV"],60]]);
  expect(()=>nextDueDosesDetailed(w,opts)).toThrowError(expect.objectContaining({code:"alternative-choice-required"}));
  for(const [i,m] of arms.entries()){
   const opt={...opts,alternativeChoices:{[m.choice!.groupId]:m.choice!.branchId}};
   expect(nextDueDosesDetailed(w,opt).slice(0,2).map(d=>d.time.slice(0,16))).toEqual(["2027-01-04T08:00",i?"2027-01-04T09:30":"2027-01-05T08:00"]);
   expect(calculateTotalUnits({...opt,dosage:w}).totalUnits).toBe(i?(bounded?3:4):2);
  }
 }
 for(const w of wires(parseSig(text))){
  verify(w);
  for(const locale of ["en","th"] as const){const label=formatSig(w,"long",{locale,realizationMode:"normalized"});if(checked.has(locale+label))continue;checked.add(locale+label);
   for(const fresh of wires(parseSig(label,{locale})))verify(fresh);}
 }
});