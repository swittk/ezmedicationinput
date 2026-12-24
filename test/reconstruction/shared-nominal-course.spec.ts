import {it,expect} from "vitest";
import {parseSig,formatSig,toFhirR5Dosages,calculateTotalUnits,nextDueDosesDetailed} from "../../src";
const start="2027-01-04T00:00:00Z";
const query={orderedAt:start,from:start,timeZone:"UTC",durationValue:14,durationUnit:"d" as const,limit:40,eventClock:{MORN:"07:25",EVE:"18:42",NOON:"12:19"}};
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>structuredClone(w));
function check(source:string,amDays:number,pmDays:number){
 const expectation:Array<[string,string,number]>=[];
 for(let d=0;d<Math.max(amDays,pmDays);d++){const day=String(4+d).padStart(2,"0");
  if(d<amDays)expectation.push([day,"07:25",2]);if(d<pmDays)expectation.push([day,"18:42",3]);}
 function clinical(w:ReturnType<typeof wires>[number]){
  expect(nextDueDosesDetailed(w,query).filter(d=>d.time<"2027-01-18").map(x=>[x.time.slice(8,10),x.time.slice(11,16),x.administration.amounts?.[0].quantity.value])).toEqual(expectation);
  expect(calculateTotalUnits({...query,dosage:w})).toMatchObject({totalUnits:2*amDays+3*pmDays,unit:"tab"});
 }
 const p=parseSig(source);expect(p.meta.leftoverText).toBeFalsy();for(const w of wires(p)){clinical(w);
 for(const locale of ["en","th"] as const){const label=formatSig(w,"long",{locale,realizationMode:"normalized"}),cold=parseSig(label,{locale});expect(cold.meta.leftoverText,label).toBeFalsy();
  for(const v of wires(cold))clinical(v);}}
}
it.each(["กิน 2เม็ดเช้า, 3เม็ดเย็น 1 สัปดาห์","กิน 2 เม็ดเช้า, 3 เม็ดเย็น 1 สัปดาห์",
 "กิน 2 เม็ดเช้า, 3 เม็ดเย็น เป็นเวลา 1 สัปดาห์",
 "Take 2 tablets in the morning and 3 tablets in the evening for 1 week"
])("keeps the single original governor and both scheduled quantities until their shared endpoint: %s",s=>check(s,7,7));
it.each(["Take 2 tablets in the morning; 3 tablets in the evening for 1 week",
 "Take 2 tablets in the morning, take 3 tablets in the evening for 1 week",
 "Take 2 tablets in the morning for 2 days, 3 tablets in the evening for 1 week"
])("does not overwrite a different local extent or cross a new governor: %s",s=>check(s,s.includes("2 days")?2:14,7));
