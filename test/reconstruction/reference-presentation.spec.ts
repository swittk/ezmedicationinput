import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits,nextDueDoses} from "../../src";
const env={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:2,durationUnit:"d" as const,limit:2};
function views(source:string,locale?:string){const p=parseSig(source,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(d=>structuredClone(d));}
it.each([["another","อีกตัว"],["the other","อีกตัว"],["your","ของคุณ"]] as const)("keeps the selected %s patch, not a drug named after its modifier or an unrelated route",(word,th)=>{
 const src="Do not apply "+word+" patch";let seals=0;
 function verify(w:ReturnType<typeof views>[number]){
  const rows=importCanonicalCourse(w).stages.flatMap(x=>x.administrations),warnings=rows.flatMap(r=>r.syntax?.instructionGraph?.actions.filter(a=>a.polarity==="negate")??[]);
  expect(warnings).toHaveLength(1);const arg=warnings[0].args.find(a=>a.coding?.code==="733005001");
  expect(arg?.role).toBe("object");expect(arg?.text).toMatch(new RegExp("("+word+" patch|another patch|แผ่นแปะ"+th+")"));
  expect(rows.flatMap(r=>r.amounts??[])).toEqual([]);expect(nextDueDoses(w,env)).toEqual([]);
 }
 const seen=new Set<string>();for(const w of views(src)){verify(w);for(const locale of ["en","th"]){
  const label=formatSig(w,"long",{locale,realizationMode:"normalized"}),key=locale+"|"+label;expect(label).toContain(locale==="en"?word+" patch":"แผ่นแปะ"+th);
  if(seen.has(key))continue;seen.add(key);for(const x of views(label,locale)){verify(x);seals++;}
 }}expect(seals).toBeGreaterThanOrEqual(8);
});
it("the bare reference is not a quantity or permission to transfer a different preparation; the true affirmative singular dose still is",()=>{
 for(const [src,count] of [["Take a tablet at noon",2],["Apply a patch at noon",2],["Mix 1 sachet then take another tablet at noon",undefined]] as const){
  const seen=new Set<string>();for(const w of views(src)){const check=(v:typeof w)=>{if(count===undefined){expect(importCanonicalCourse(v).stages.flatMap(s=>s.administrations).flatMap(a=>a.amounts??[])).toEqual([]);expect(()=>calculateTotalUnits({...env,dosage:v})).toThrow();}else expect(calculateTotalUnits({...env,dosage:v}).totalUnits).toBe(count);};
   check(w);for(const locale of ["en","th"]){const s=formatSig(w,"long",{locale,realizationMode:"normalized"}),key=locale+"|"+s;if(!seen.has(key)){seen.add(key);for(const v of views(s,locale))check(v);}}
  }
 }
});
