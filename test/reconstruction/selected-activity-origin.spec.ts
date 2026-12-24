import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,nextDueDosesDetailed,toFhirR5Dosages} from "../../src/index";
const q={timeZone:"UTC",from:"2024-01-01T09:00:00Z",orderedAt:"2024-01-01T09:00:00Z",limit:2,eventClock:{PCM:"11:17"}};
function wires(source:string){const p=parseSig(source,{context:{dosageForm:"tab"}});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];}
const event="Insert 1 tablet vaginally once after menstruation ends",other="Take 2 tablets at noon";
it.each([event,event+". "+other,other+". "+event])("does not use order time for the original activity, nor give the event to a neighboring dose: %s",source=>{
 function verify(w:ReturnType<typeof wires>[number]){
  const ms=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),m=ms.find(m=>m.amounts?.[0]?.quantity?.value===1)!;
  expect(m.route?.coding?.[0]?.code).toBe("16857009");
  expect(m.schedule?.recurrence).toMatchObject({count:1,activityTiming:[{relation:"after",activity:{coding:{code:"menstruation-end"}}}]});
  const due=nextDueDosesDetailed(w,q);expect(due.map(x=>[x.time,x.administration.amounts?.[0]?.quantity?.value])).toEqual(source===event?[]:
   [["2024-01-01T12:00:00+00:00",2],["2024-01-02T12:00:00+00:00",2]]);
 }
 for(const w of wires(source)){verify(w);for(const locale of ["en","th"])for(const z of wires(formatSig(w,"long",{locale,realizationMode:"normalized"})))verify(z);}
});
it.each([["Insert 1 tablet vaginally once after breakfast.","11:17"],["Insert 1 tablet vaginally once at 11:17.","11:17"],
 ["Take 1 tablet before surgery at noon.","12:00"],["Take 1 tablet once after blorzing.",null]] as const)("respects a genuine configured or authored position, not an imagined trigger: %s",(source,clock)=>{
 const test=(w:ReturnType<typeof wires>[number])=>{const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).find(x=>x.amounts?.[0]?.quantity?.value===1);
  expect(a).toBeDefined();const ds=nextDueDosesDetailed(w,{...q,limit:1});expect(ds.map(x=>x.time)).toEqual(clock?["2024-01-01T"+clock+":00+00:00"]:[]);};
 for(const w of wires(source)){test(w);for(const locale of ["en","th"])for(const z of wires(formatSig(w,"long",{locale,realizationMode:"normalized"})))test(z);}
});

it.each([["after rinsing","after","rinsing"],["before chewing","before","chewing"]] as const)("a selected verbal activity is an unplaced event, not the order instant (%s)",(phrase,relation,en)=>{
 const rx="Take 1 tablet once "+phrase;
 for(const original of [rx+".",rx+". "+other+".",other+". "+rx+"."]){
  function check(w:ReturnType<typeof wires>[number]){
   const c=importCanonicalCourse(w),ms=c.stages.flatMap(s=>s.administrations),target=ms.find(m=>m.amounts?.[0]?.quantity.value===1)!;
   const ts=target.schedule?.recurrence?.activityTiming;expect(ts).toHaveLength(1);
   expect(ts![0].relation).toBe(relation);expect(ts![0].activity.i18n?.en).toBe(en);
   const distinct=ms.find(m=>m.amounts?.[0]?.quantity.value===2);
   expect(distinct?.schedule?.recurrence?.activityTiming).toBeUndefined();
   expect(nextDueDosesDetailed(w,q).map(d=>[d.time.slice(11,16),d.administration.amounts?.[0]?.quantity.value]))
    .toEqual(original===rx+"."?[]:[["12:00",2],["12:00",2]]);
  }
  for(const w of wires(original)){check(w);
   for(const locale of ["th","en"])for(const cold of wires(formatSig(w,"long",{locale,realizationMode:"normalized"})))check(cold);}
 }
});
