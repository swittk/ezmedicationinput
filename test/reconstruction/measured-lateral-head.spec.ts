import {expect,it} from "vitest";
import {parseSig,formatSig,toFhirR5Dosages,importCanonicalCourse,nextDueDosesDetailed,calculateTotalUnits} from "../../src";
const options={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:2,durationUnit:"d" as const};
const fresh=<T>(x:T):T=>JSON.parse(JSON.stringify(x));
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(fresh);

it.each([
 ["Instill 1 drop in left eye at noon and right 2 drops at 08:00.","right","1290031003",1,"1290032005",2],
 ["Instill 2 drops in right ear at noon and left 1 drop at 08:00.","left","25577004",2,"89644007",1],
 ["หยอดตาซ้าย 1 หยด เวลา 12:00 และขวา 2 หยด เวลา 08:00.","ขวา","1290031003",1,"1290032005",2]
] as const)("resolves only the original head, not the previous side, amount, or visit: %s",(text,side,first,q1,second,q2)=>{
 const source=parseSig(text),range=source.meta.canonical.clauses[1].site!.range!;
 expect(text.slice(range.start,range.end)).toBe(side);
 for(const w of wires(source)){
  const verify=(wire:typeof w)=>{
   const rows=importCanonicalCourse(wire).stages.flatMap(s=>s.administrations);
   expect(rows.map(m=>[m.target?.coding?.[0].code,m.amounts?.[0].quantity.value,m.method?.coding?.[0].code])).toEqual([[first,q1,"738994005"],[second,q2,"738994005"]]);
   const visits=nextDueDosesDetailed(wire,{...options,limit:4});
   expect(visits.map(v=>[v.time.slice(11,16),v.administration.target?.coding?.[0].code,v.administration.amounts[0].quantity.value])).toEqual([
    ["08:00",second,q2],["12:00",first,q1],["08:00",second,q2],["12:00",first,q1]]);
   expect(calculateTotalUnits({...options,dosage:wire}).totalUnits).toBe(6);
  };
  verify(w);
  for(const locale of ["en","th"] as const){const label=formatSig(w,"long",{locale,realizationMode:"normalized"});for(const reread of wires(parseSig(label,{locale})))verify(reread);}
 }
});
it("keeps original OR branches independent and cannot borrow anatomy across a boundary, unfounded Method, or other coding system",()=>{
 const a="Instill 1 drop in left eye at noon",b="right 2 drops at 08:00.";
 const result=parseSig(a+" or "+b);for(const w of wires(result)){
  const members=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  expect(members.map(m=>[m.target?.coding?.[0].code,m.amounts?.[0].quantity.value])).toEqual([["1290031003",1],["1290032005",2]]);
  expect(members[0].choice?.groupId).toBeTruthy();expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
 }
 for(const p of [parseSig(a+". "+b),parseSig("Take 1 tablet at noon and "+b),parseSig(b),
  parseSig(a+" and "+b,{siteCodeMap:{"left eye":{text:"left eye",coding:{system:"urn:clinic",code:"1290031003"}}}})]){
  for(const w of wires(p))expect(importCanonicalCourse(w).stages.flatMap(s=>s.administrations).some(m=>m.target?.coding?.some(x=>x.code==="1290032005"))).toBe(false);
 }
});

it("preserves an exact configured side word instead of borrowing an organ, and a separately configured partner instead of a stock code",()=>{
 const text="Instill 1 drop in the left eye at noon and right 2 drops daily.";
 for(const [term,label,code] of [["right","pump port","P1"],["right eye","right eye","R2"]]){
  const options={siteCodeMap:{[term]:{text:label,coding:{code,system:"urn:clinic"}}}},p=parseSig(text,options);
  for(const w of wires(p)){const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
   expect(m.map(x=>x.amounts?.[0].quantity.value)).toEqual([1,2]);
   expect(m[0].target?.coding?.[0].code).toBe("1290031003");expect(m[1].target?.coding?.[0]).toMatchObject({code,system:"urn:clinic"});
   expect(m[1].target?.text).toBe(label);
  }
 }
});

it.each([
 ["รับประทาน 1 เม็ด ข้างขวา","ข้างขวา",false,false],
 ["รับประทาน 1 เม็ด เวลา 08:00 ข้างขวา. รับประทาน 2 เม็ด ตอนเที่ยง.","ข้างขวา",true,true],
 ["Take 1 tablet at 08:00 left. Take 2 tablets at noon.","left",true,true]
] as const)("retains the measured owner and its unbound side, never an inferred organ or standing visit: %s",(source,side,hasClock,hasSibling)=>{
 const verify=(w:ReturnType<typeof wires>[number])=>{
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  expect(rows.map(m=>m.amounts?.[0]?.quantity?.value)).toEqual(hasSibling?[1,2]:[1]);
  expect(rows[0].target).toBeUndefined();expect(rows[0].schedule).toBeUndefined();
  expect(rows[0].syntax?.instructionGraph?.opaqueSpans?.map(x=>x.text)).toContain(side);
  expect(rows[0].provisionalSchedule?.recurrence?.clocks).toEqual(hasClock?["08:00:00"]:undefined);
  const due=nextDueDosesDetailed(w,{...options,limit:2}).map(d=>[d.time.slice(11,16),d.administration.amounts?.[0]?.quantity?.value]);
  expect(due).toEqual(hasSibling?[["12:00",2],["12:00",2]]:[]);
  expect(()=>calculateTotalUnits({...options,dosage:w})).toThrowError(expect.objectContaining({code:"timing-required"}));
 };
 for(const w of wires(parseSig(source))){verify(w);
  for(const locale of ["en","th"] as const)for(const cold of wires(parseSig(formatSig(w,"long",{locale,realizationMode:"normalized"}),{locale})))verify(cold);
 }
});

it("lets the original configured site outrank the normalized side gloss and reopen its unambiguous clinic label",()=>{
 const site={text:"clinic port",coding:{system:"urn:clinic",code:"P1"}},siteCodeMap={"ข้างขวา":site};
 const source="หยอดตาซ้าย 1 หยด เวลา 12:00 และข้างขวา 2 หยด เวลา 08:00";
 const verify=(w:ReturnType<typeof wires>[number])=>{const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  expect(rows.map(a=>[a.amounts?.[0]?.quantity?.value,a.target?.coding?.[0]?.code])).toEqual([[1,"1290031003"],[2,"P1"]]);
  expect(rows[1].target?.coding?.[0]?.system).toBe("urn:clinic");expect(calculateTotalUnits({...options,dosage:w}).totalUnits).toBe(6);
 };
 for(const w of wires(parseSig(source,{locale:"th",siteCodeMap}))){verify(w);for(const locale of ["en","th"] as const)
  for(const reread of wires(parseSig(formatSig(w,"long",{locale,siteCodeMap,realizationMode:"normalized"}),{locale,siteCodeMap})))verify(reread);}
});
