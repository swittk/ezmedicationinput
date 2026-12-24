import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,calculateTotalUnits,nextDueDoses,toFhirR5Dosages} from "../../src";
const from="2027-01-04T00:00:00Z",cfg={from,orderedAt:from,timeZone:"UTC",limit:4,durationValue:2,durationUnit:"d" as const};
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));}
function publicCases(s:string,check:(w:any)=>void){for(const w of wires(parseSig(s))){check(w);
 for(const locale of ["en","th"]as const){const label=formatSig(w,"long",{locale,realizationMode:"normalized"}),p=parseSig(label,{locale});
  expect(p.meta.leftoverText).toBeFalsy();for(const z of wires(p))check(z);}}}
it.each(["Take 1 tablet now, repeat after 6 hours.","รับประทาน 1 เม็ดทันที แล้วกินซ้ำหลัง 6 ชั่วโมง."])("retains the genuine first administration and an unmeasured elapsed follow-up: %s",s=>{
 publicCases(s,w=>{const m=importCanonicalCourse(w).stages.flatMap(t=>t.administrations);expect(m).toHaveLength(1);
  expect(m[0].amounts[0].quantity).toMatchObject({value:1,unit:"tab"});expect(m[0].unresolvedFollowUpDose).toBe(true);
  expect(m[0].syntax?.instructionGraph?.actions.find(a=>a.predicate.semanticClass==="repeat")?.args).toMatchObject([
   {role:"duration",relation:"after",quantity:{value:6,unit:"h"}}]);
  expect(nextDueDoses(w,cfg)).toEqual(["2027-01-04T00:00:00+00:00"]);
  expect(()=>calculateTotalUnits({...cfg,dosage:w})).toThrowError(expect.objectContaining({code:"timing-required"}));});
});
it("does not make an unconditional measured replay from a genuine PRN predecessor",()=>{
 publicCases("Take 1 tablet as needed for pain, repeat 2 tablets after 6 hours.",w=>{const m=importCanonicalCourse(w).stages.flatMap(t=>t.administrations);
  expect(m).toHaveLength(1);expect(m[0].amounts[0].quantity).toMatchObject({value:1,unit:"tab"});
  expect(m[0].syntax?.prn?.enabled).toBe(true);expect(m[0].unresolvedFollowUpDose).toBe(true);
  expect(m[0].syntax?.instructionGraph?.actions.find(a=>a.predicate.semanticClass==="repeat")?.args).toMatchObject([
   {role:"amount",quantity:{value:2,unit:"tab"}},{role:"duration",relation:"after",quantity:{value:6,unit:"h"}}]);
  expect(nextDueDoses(w,cfg)).toEqual([]);expect(()=>calculateTotalUnits({...cfg,dosage:w})).toThrowError(expect.objectContaining({code:"timing-required"}));});
});

it.each([
 ["Take 1 tablet now then repeat after 6 hours up to 3 doses.",false,false],
 ["Take 1 tablet now, repeat 2 tablets after 6 hours up to 3 doses.",true,false],
 ["Take 1 tablet now, repeat 2 tablets after 6 hours up to 3 doses per day.",true,true]
] as const)("the optional bound belongs only to the original elapsed Repeat: %s",(s,measured,period)=>{
 publicCases(s,w=>{const m=importCanonicalCourse(w).stages.flatMap(t=>t.administrations);expect(m).toHaveLength(1);
  const a=m[0];expect(a.amounts[0].quantity).toMatchObject({value:1,unit:"tab"});expect(a.unresolvedFollowUpDose).toBe(true);
  const args=a.syntax?.instructionGraph?.actions.find(h=>h.predicate.semanticClass==="repeat")?.args!;
  const i=measured?1:0;if(measured)expect(args[0]).toMatchObject({role:"amount",quantity:{value:2,unit:"tab"}});
  expect(args[i]).toMatchObject({role:"duration",relation:"after",quantity:{value:6,unit:"h"}});
  expect(args[i+1]).toMatchObject(period?{role:"time",occurrenceCap:{max:3,period:1,periodUnit:"d"}}:{role:"time",quantity:{value:3,comparator:"<="}});
  expect(a.schedule?.recurrence?.occurrenceCap).toBeUndefined();expect(nextDueDoses(w,cfg)).toEqual(["2027-01-04T00:00:00+00:00"]);
  expect(()=>calculateTotalUnits({...cfg,dosage:w})).toThrowError(expect.objectContaining({code:"timing-required"}));});
});
it("a changed local period/max on either structured wire overrides stale original timing words",()=>{
 const p=parseSig("Take 1 tablet now, repeat 2 tablets after 6 hours up to 3 doses per day.");
 for(const original of [p.fhir,p.fhirNext]){const wire=JSON.parse(JSON.stringify(original));
  let edits=0;
  function edit(v:any){if(!v||typeof v!=="object")return; if(v.url==="urn:ezmedicationinput:StructureDefinition:medication-timing-occurrence-cap"){
   v.extension.find((a:any)=>a.url==="max").valueInteger=2;
   const q=v.extension.find((a:any)=>a.url==="period").valueQuantity;q.value=12;q.code=q.unit="h";++edits;return;}
   for(const x of Object.values(v))edit(x);}
  edit(wire);expect(edits).toBeGreaterThan(0);
  for(const locale of ["en","th"] as const){const label=formatSig(wire,"long",{locale,realizationMode:"normalized"});
   expect(label).toContain(locale==="en"?"maximum 2 doses per 12 hours":"ไม่เกิน 2 ครั้งต่อ 12 ชั่วโมง");
   const z=parseSig(label,{locale});for(const t of wires(z)){const m=importCanonicalCourse(t).stages.flatMap(x=>x.administrations);
    expect(m[0].syntax?.instructionGraph?.actions.find(a=>a.predicate.semanticClass==="repeat")?.args.at(-1)?.occurrenceCap)
      .toMatchObject({max:2,period:12,periodUnit:"h"});expect(nextDueDoses(t,cfg)).toHaveLength(1);}}
 }
});

it.each(["Take 1 tablet now then may repeat 2 tablets after 6 hours.","1 tablet now; could repeat 2 tablets after 6 hours.","กิน 1 เม็ดทันที แล้วอาจกินซ้ำ 2 เม็ดหลัง 6 ชั่วโมง."])("an original possibility selects its own measured Repeat rather than a second visit: %s",s=>{
 publicCases(s,w=>{const m=importCanonicalCourse(w).stages.flatMap(t=>t.administrations);
  expect(m).toHaveLength(1);expect(m[0].amounts[0].quantity).toMatchObject({value:1,unit:"tab"});
  expect(m[0].unresolvedFollowUpDose).toBe(true);
  const a=m[0].syntax?.instructionGraph?.actions.find(h=>h.predicate.semanticClass==="repeat");
  expect(["may","might","can","could"]).toContain(a?.modality);
  expect(a?.args).toMatchObject([{role:"amount",quantity:{value:2,unit:"tab"}},{role:"duration",relation:"after",quantity:{value:6,unit:"h"}}]);
  expect(nextDueDoses(w,cfg)).toEqual(["2027-01-04T00:00:00+00:00"]);
  expect(()=>calculateTotalUnits({...cfg,dosage:w})).toThrowError(expect.objectContaining({code:"timing-required"}));});
});

it.each([
 ["Take 1 tablet now, repeat 2 tablets daily PRN at bedtime","HS",true],
 ["Take 1 tablet now, repeat 2 tablets daily if dizzy at 08:00","08:00",true],
 ["Take 1 tablet now, repeat 2 tablets daily as needed for pain at bedtime","HS",true],
 ["Take 1 tablet now, repeat 2 tablets PRN daily at 08:00","08:00",true],
 ["Take 1 tablet now then repeat 2 tablets daily at 08:00 if dizzy","08:00",true],
 ["กิน 1 เม็ดทันที แล้วกินซ้ำ 2 เม็ด วันละครั้ง ก่อนนอน PRN","HS",true],
 ["Take 1 tablet now, repeat twice daily on 2 January 2027 PRN","2027-01-02",false],
 ["Take 1 tablet now, repeat the dose at 08:00 daily if dizzy","08:00",false],
 ["Take 1 tablet now, repeat 2 tablets daily at bedtime as needed for pain","HS",true]
] as const)("preserves genuine local eligibility, quantity and temporal operands on the Repeat, not the prior order: %s",(s,pos,explicit)=>{
 publicCases(s,w=>{const m=importCanonicalCourse(w).stages.flatMap(t=>t.administrations);expect(m).toHaveLength(1);
  const a=m[0];expect(a.amounts[0].quantity).toMatchObject({value:1,unit:"tab"});expect(a.schedule?.recurrence?.anchors).toEqual(["IMD"]);expect(a.asNeeded).toBeFalsy();
  const graph=a.syntax?.instructionGraph!,k=graph.actions.findIndex(f=>f.predicate.semanticClass==="repeat"),frame=graph.actions[k];
  if(explicit)expect(frame.args.find(arg=>arg.role==="amount")?.quantity).toMatchObject({value:2,unit:"tab"});
  expect(frame.args.some(q=>q.role==="time"&&(q.normalized??q.text).includes(pos))).toBe(true);
  expect(frame.args.some(q=>q.role==="time"&&["BID","QD"].indexOf(q.coding?.code??"")>=0)).toBe(true);
  const need=frame.args.find(arg=>arg.role==="manner"&&arg.asNeeded),guard=graph.relations?.find(r=>r.kind==="if"&&r.toActionIndex===k);
  expect(!!need||!!guard).toBe(true);if(s.includes("dizzy")||s.includes("pain"))expect(need?.components?.[0]?.coding?.code??guard?.condition?.coding?.code).toBe(s.includes("dizzy")?"404640003":"22253000");
  expect(nextDueDoses(w,cfg)).toEqual(["2027-01-04T00:00:00+00:00"]);expect(()=>calculateTotalUnits({...cfg,dosage:w})).toThrowError(expect.objectContaining({code:"timing-required"}));
 });
});
it("an unconditional explicitly measured recurrence uses its own quantity, unlike the genuinely elided one",()=>{
 for(const [s,d] of [["Take 1 tablet now then repeat 2 tablets every 6 hours",2],["Take 1 tablet now then repeat every 6 hours",1]] as const)
 publicCases(s,w=>{const m=importCanonicalCourse(w).stages.flatMap(t=>t.administrations);expect(m.map(a=>a.amounts[0].quantity?.value)).toEqual([1,d]);
 expect(calculateTotalUnits({...cfg,dosage:w}).totalUnits).toBe(1+d*7);});
});

it.each([["repeat",false,false],["repeat the dose",false,false],["repeat 2 tablets",true,false],["repeat if needed",false,true],["repeat 2 tablets if needed",true,true]] as const)
("retains a genuinely written dependent without inventing an appointment: %s",(tail,measured,needed)=>publicCases("Take 1 tablet now, "+tail,w=>{
 const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
 expect(rows.flatMap(r=>r.amounts??[]).map(q=>[q.quantity.value,q.quantity.unit])).toEqual([[1,"tab"]]);
 const r=rows.find(r=>r.amounts?.length)!,a=r.syntax?.instructionGraph?.actions.find(a=>a.predicate.semanticClass==="repeat")!;
 expect(a).toBeDefined();expect(a.args.some(a=>a.role==="amount"&&a.quantity?.value===2)).toBe(measured);
 expect(a.args.some(a=>a.role==="manner"&&a.asNeeded)).toBe(needed);
 expect(a.args.some(a=>a.role==="time"||a.role==="duration")).toBe(false);expect(r.asNeeded).toBeFalsy();
 expect(nextDueDoses(w,cfg)).toEqual(["2027-01-04T00:00:00+00:00"]);expect(()=>calculateTotalUnits({...cfg,dosage:w})).toThrowError(expect.objectContaining({code:"timing-required"}));
}));
it("keeps permission and elapsed-course separate from the Time and possession of the prior tablet",()=>publicCases("Take 1 tablet now, repeat 2 tablets daily PRN at bedtime for 3 days",w=>{
 const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),a=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).find(a=>a.predicate.semanticClass==="repeat")!;
 expect(a.args).toEqual(expect.arrayContaining([expect.objectContaining({role:"amount",quantity:expect.objectContaining({value:2,unit:"tab"})}),expect.objectContaining({role:"manner",asNeeded:true}),expect.objectContaining({role:"duration",quantity:expect.objectContaining({value:3,unit:"d"})})]));
 expect(a.args.some(v=>v.role==="time"&&v.coding?.code==="QD")).toBe(true);expect(a.args.some(v=>v.role==="time"&&v.normalized==="HS")).toBe(true);
 expect(nextDueDoses(w,cfg)).toEqual(["2027-01-04T00:00:00+00:00"]);
}));
