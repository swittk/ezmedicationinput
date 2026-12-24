import {expect,it} from "vitest";
import {calculateTotalUnits,formatSig,nextDueDoses,parseSig,toFhirR5Dosages,importCanonicalCourse,formatCanonicalCourse,getMedicationLexerLocalePack,registerMedicationLexerLocalePack,type CanonicalCourse} from "../../src";
const day="2027-01-04T00:00:00Z",q={from:day,orderedAt:day,timeZone:"UTC",durationValue:14,durationUnit:"d" as const,limit:16,frequencyDefaults:{byCode:{BID:["08:00","20:00"]},byFrequency:{"freq:2/d":["08:00","20:00"]}}};
function wires(s:string,locale?:"th"|"en"){const p=parseSig(s,{locale});expect(p.meta.leftoverText,s).toBeFalsy();return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));}
function paths(s:string,check:(w:ReturnType<typeof wires>[number])=>void){for(const w of wires(s)){check(w);for(const loc of ["th","en"] as const){const text=formatSig(w,"long",{locale:loc,realizationMode:"normalized"});for(const cold of wires(text,loc))check(cold);}}}
const expected=(begin:number,count:number)=>Array.from({length:count},(_,n)=>[8,20].map(h=>`2027-01-${String(begin+n).padStart(2,"0")}T${String(h).padStart(2,"0")}:00:00+00:00`)).flat();
it.each([["Take 1 tablet now, repeat 2 tablets twice daily from week 2 for 3 days",11],
 ["Take 1 tablet now, repeat 2 tablets twice daily for 3 days starting day 2",5],
 ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด วันละ 2 ครั้ง ตั้งแต่สัปดาห์ที่ 2 เป็นเวลา 3 วัน",11],
 ["Take 1 tablet now, repeat 2 tablets twice daily for 3 days from the second week",11]] as const)("preserves the original order day, not a two-unit delay: %s",(s,begin)=>{
 paths(s,w=>{expect(nextDueDoses(w,q)).toEqual(["2027-01-04T00:00:00+00:00",...expected(begin,3)]);expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(13);});});
it.each(["Take 1 tablet now, repeat 2 tablets twice daily from week 2 for 3 days PRN",
 "Take 1 tablet now, repeat 2 tablets twice daily for 3 days from week 2 if vomiting",
 "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด วันละ 2 ครั้ง ตั้งแต่สัปดาห์ที่ 2 เป็นเวลา 3 วัน หากอาเจียน"])("keeps an unexecuted local repeat's complete position and independent first administration: %s",s=>{
 paths(s,w=>{const rows=importCanonicalCourse(w).stages.flatMap(g=>g.administrations);const r=rows.flatMap(x=>x.syntax?.instructionGraph?.actions??[]).find(a=>a.predicate.semanticClass==="repeat");expect(r?.args.some(a=>a.normalized==="treatment-period-start/wk"||/from week 2|ตั้งแต่สัปดาห์ที่ 2/i.test(a.text))).toBe(true);
 expect(nextDueDoses(w,q)).toEqual(["2027-01-04T00:00:00+00:00"]);expect(()=>calculateTotalUnits({...q,dosage:w})).toThrowError(expect.objectContaining({code:"timing-required"}));});});
it.each(["from 2 weeks","from day 0","from week 1.5","from day 3–2","from hour 2"])("doesn't convert an elapsed amount, invalid ordinal or ordinary hour into a numbered treatment start: %s",s=>{
 const p=parseSig("Take 1 tablet at noon "+s),row=p.meta.canonical.course!.stages.flatMap(g=>g.administrations);expect(row.some(a=>a.onsetReference==="treatment-day-start")).toBe(false);});

it.each(["Take 2 tablets twice daily from week 2 for 3 days","กิน 2 เม็ด วันละ 2 ครั้ง ตั้งแต่สัปดาห์ที่ 2 เป็นเวลา 3 วัน"])("renders one exact positive window rather than a second inferred prohibition: %s",s=>{paths(s,w=>{
 expect(nextDueDoses(w,q)).toEqual(expected(11,3));expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(12);});});
it("preserves a standalone open ordinal position through the actual locale's onward heading",()=>{
 paths("Take 1 tablet from day 2 at noon",w=>{const due=nextDueDoses(w,{...q,limit:3});expect(due.map(t=>t.slice(0,16))).toEqual(["2027-01-05T12:00","2027-01-06T12:00","2027-01-07T12:00"]);});
});

it("starts the next local treatment day at midnight, not 24h after an afternoon order",()=>{
 const order="2027-01-04T15:37:00Z";
 paths("Take 1 tablet at 08:30 from day 2",w=>expect(nextDueDoses(w,{...q,from:order,orderedAt:order,limit:1})).toEqual(["2027-01-05T08:30:00+00:00"]));
});
const boundaries: CanonicalCourse = {
  kind: "course",
  cycleInterval: { value: 7, unit: "d" },
  stages: [
    {
      start: { anchor: "treatment-day-start", displacement: { value: 0, unit: "d" } },
      end: { anchor: "treatment-day-start", displacement: { value: 3, unit: "d" } },
      administrations: [
        {
          kind: "administration",
          amounts: [{ quantity: { value: 2, unit: "tab" } }],
          schedule: { recurrence: { frequency: 1, period: 1, periodUnit: "d" } },
        },
      ],
    },
  ],
};
  it("keeps built-in clinical windows, gaps and repeat periods exact in EN and TH", () => {
    const en = formatCanonicalCourse(boundaries, "long", { locale: "en" });
    const th = formatCanonicalCourse(boundaries, "long", { locale: "th" });
    expect(en).toContain("Days 1–3:");
    expect(en).toContain("No doses on days 4–7.");
    expect(en).toContain("Repeat this schedule every 7 days");
    expect(th).toContain("วันที่ 1–3:");
    expect(th).toContain("งดยาในวันที่ 4–7.");
    expect(th).toContain("ทำซ้ำแผนการใช้ยานี้ทุก 7 วัน");
  });
  it("uses the same local-day origin for scalar and ranged sides of a window", () => {
    const course: CanonicalCourse = { kind: "course", stages: [{
      start: { anchor: "treatment-day-start", displacement: { value: 4, code: "d" } },
      end: { anchor: "treatment-day-start",
        displacementRange: { low: { value: 6, code: "d" }, high: { value: 8, code: "d" } } },
      administrations: [{ kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }] }]
    }] };
    const text = formatCanonicalCourse(course, "long", { locale: "en" });
    expect(text).toContain("From 4 days after the start of the first treatment day until 6 days – 8 days after the start of the first treatment day");
    expect(text).not.toContain("4 days after treatment start");
    // The known leading gap is still exact; the ranged end licenses no
    // invented trailing pause.
    expect(text).toContain("No doses on days 1–4.");
    expect(text.match(/No doses/g)).toHaveLength(1);
  });

it.each(["Days 8–10: Take 1 tablet at noon.","Take 1 tablet at noon on days 8–10.","กิน 1 เม็ด ตอนเที่ยง ในวันที่ 8–10"])("keeps both sides of the same original indexed window through successive normalizations: %s",s=>{
 paths(s,w=>{
  const check=(v:ReturnType<typeof wires>[number])=>{expect(nextDueDoses(v,q).map(t=>t.slice(0,16))).toEqual(["2027-01-11T12:00","2027-01-12T12:00","2027-01-13T12:00"]);expect(calculateTotalUnits({...q,dosage:v}).totalUnits).toBe(3);};
  check(w);const en=formatSig(w,"long",{locale:"en",realizationMode:"normalized"});check(wires(en,"en")[0]);
 });});
it.each([["Take 1 tablet at noon on days 8–10; take 2 tablets at bedtime",31,14],
 ["Take 1 tablet at noon on days 8–10; take 2 tablets at bedtime on days 8–12",13,5]] as const)("does not transfer a patient's indexed closing to another administration: %s",(s,total,evenings)=>{
 paths(s,w=>{expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(total);
 const visits=nextDueDoses(w,{...q,limit:36}).filter(t=>t<"2027-01-18");
 expect(visits.filter(t=>t.includes("T12:00")).length).toBe(3);expect(visits.filter(t=>t.includes("T22:00")).length).toBe(evenings);
 });});

it("uses an edited local closing rather than restoring its old label or editing a sibling",()=>{
 const selected=importCanonicalCourse(wires("Take 1 tablet at noon on days 8–10; take 2 tablets at bedtime on days 8–12")[0]);
 const noon=selected.stages.flatMap(st=>st.administrations).find(m=>m.schedule?.recurrence?.anchors?.includes("NOON"))!;
 noon.phaseEnd!.displacement!.value=9;
 for(const locale of ["en","th"] as const){const label=formatSig(selected,"long",{locale,realizationMode:"normalized"});for(const cold of wires(label,locale)){
  expect(calculateTotalUnits({...q,dosage:cold}).totalUnits).toBe(12);
  expect(nextDueDoses(cold,q).filter(t=>t.includes("T12:00")).length).toBe(2);
 }}
});
it.each([
 ["Week 1: take 1 tablet at 07:00 and half a tablet at 19:00.",10.5,7,7],
 ["Week 1: take 1 tablet at 07:00 and half a tablet at 19:00. Week 2 onwards: take half a tablet at 07:00 and 19:00.",17.5,14,14],
 ["Week 1: Take 1 tablet at 07:00; take 2 tablets at 19:00. Take 4 tablets at noon.",77,7,7]
] as const)("binds all and only the measured constituents of the indexed heading: %s",(s,total,morn,eve)=>{
 paths(s,w=>{
  expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(total);
  const times=nextDueDoses(w,{...q,limit:128}).filter(t=>t<"2027-01-18");
  expect(times.filter(t=>t.includes("T07:00")).length).toBe(morn);
  expect(times.filter(t=>t.includes("T19:00")).length).toBe(eve);
  expect(times.filter(t=>t.includes("T12:00")).length).toBe(total===77?14:0);
 });
});

it("uses the installed period marker width without imposing a stock surface limit",()=>{
 const lang=getMedicationLexerLocalePack("en")!,orig=lang.monthlyCalendar!,marker=["source","specific","civil","course","index","of"];
 const s="Week "+marker.join(" ")+" 1: Take 1 tablet at 07:00 and half a tablet at 19:00.";
 try{registerMedicationLexerLocalePack({...lang,monthlyCalendar:{...orig,unitOrdinalMarker:[...orig.unitOrdinalMarker??[],marker]}});
  const p=parseSig(s,{locale:"en"});expect(p.meta.leftoverText).toBeFalsy();expect(calculateTotalUnits({...q,dosage:p.fhir}).totalUnits).toBe(10.5);
 }finally{registerMedicationLexerLocalePack(lang);}
 expect(parseSig(s,{locale:"en"}).meta.leftoverText).toBeTruthy();
});
