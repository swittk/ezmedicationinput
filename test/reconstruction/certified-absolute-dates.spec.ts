import {describe,it,expect} from "vitest";
import {parseSig,formatSig,nextDueDoses,calculateTotalUnits,toFhirR5Dosages} from "../../src";
import {resolveOriginalDateLiteral} from "../../src/date-interpretation";
import {originalTokenTuple,verifyVocabulary} from "../../src/composition/vocabulary";
const env={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:7,durationUnit:"d" as const,limit:16},detach=(v:unknown)=>JSON.parse(JSON.stringify(v));
const wires=(text:string,locale:"th"|"en"="en")=>{const p=parseSig(text,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(detach);};
it.each([
 ["Take 1 tablet daily from 2027-01-04 through 2027-01-08.",5],
 ["Take 1 tablet daily after 4 January 2027 before 8 January 2027.",3],
 ["Take 1 tablet daily since 4 Jan 2027 before 8 Jan 2027.",4],
 ["Take 1 tablet every day on 2027-01-06 onwards.",5],
 ["Take 1 tablet every day after 2027-01-06 onwards.",4],
 ["รับประทาน 1 เม็ด ทุกวัน หลังวันที่6/1/2570ไป",4],
 ["รับประทาน 1 เม็ด ทุกวัน วันที่ 6/1/2570 เป็นต้นไป",5],
 ["Take 1 tablet at noon on 2027-01-06.",1],
 ["กิน 1 เม็ด วันละครั้ง ตั้งแต่วันที่ 4/1/2570 ถึงวันที่ 8/1/2570",5],
 ["Take 1 tablet at noon on Jan 6, 2027. Take 2 tablets at bedtime.",15]
 ] as const)("preserves only the selected civil dates in every independent public label and wire: %s",(text,total)=>{
 const src=wires(text,/^[ก-๛]/u.test(text)?"th":"en"),due=nextDueDoses(src[0],env);
 for(const d of src){expect(nextDueDoses(d,env)).toEqual(due);expect(calculateTotalUnits({...env,dosage:d}).totalUnits).toBe(total);
  for(const loc of ["en","th"] as const)for(const cold of wires(formatSig(d,"long",{locale:loc,realizationMode:"normalized"}),loc)){
    expect(calculateTotalUnits({...env,dosage:cold}).totalUnits).toBe(total);expect(nextDueDoses(cold,env)).toEqual(due);}}
});
it.each(["Take 1 tablet daily until 2027-01-06 onwards.","รับประทาน 1 เม็ด ทุกวัน วันที่ 6/1/2570 ไป","Take 1 tablet at noon on 31 February 2027.","Do not take 3 tablets at noon on 2027-01-06.","Take 1 tablet at noon on 31/2/2027."])("does not generate a scheduled drug from wrong or unresolvable original date role: %s",text=>{
 for(const d of wires(text))expect(nextDueDoses(d,env)).toHaveLength(0);
});
it("retains original calendar resolution and rejects mixed numeric notation",()=>{
 expect(resolveOriginalDateLiteral("01/02/2027","en",{datePolicy:{dateOrder:"MDY"}})?.event.isoDate).toBe("2027-01-02");
 expect(resolveOriginalDateLiteral("01/02/2027","en",{datePolicy:{dateOrder:"DMY"}})?.event.isoDate).toBe("2027-02-01");
 expect(resolveOriginalDateLiteral("01-02/2027","en")).toBeUndefined();
});
it("fixed physical tuple authenticates all original member identities, not just its endpoints",()=>{
 const src=originalTokenTuple<{x?:string},string>(["day","month","year"],"x"),ts=[{x:"value"},{},{}],m=src.at(ts,0)!;
 expect(src.maxWidth).toBe(3);expect(src.perStart).toBe(1);expect(src.perEnd).toBe(1);
 verifyVocabulary(src,m,ts,0,3);ts[1]={};expect(()=>verifyVocabulary(src,m,ts,0,3)).toThrow();
});
