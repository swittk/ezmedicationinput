import {expect,it} from "vitest";
import {calculateTotalUnits,formatSig,importCanonicalCourse,nextDueDoses,parseSig,toFhirR5Dosages,type ParseOptions} from "../../src";
const e={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:2,durationUnit:"d" as const,limit:2};
const custom:ParseOptions={siteCodeMap:{
 "donor surface":{text:"donor surface",coding:{system:"urn:test",code:"surface"},i18n:{en:"donor surface",th:"แผ่นผิว"}},
 "clinic zone":{text:"clinic zone",coding:{system:"urn:test",code:"zone"},i18n:{en:"clinic zone",th:"เขตผิว"}}
}};
const wires=(s:string,o?:ParseOptions)=>{const p=parseSig(s,o);return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];};
it.each([
 ["Apply 1 g to skin on the left arm where itchy at noon.",undefined,"181469002","53120007:272741003=7771000",true],
 ["ทา 1 กรัม ที่ผิวหนัง บน แขนซ้าย ตอนเที่ยง",undefined,"181469002","53120007:272741003=7771000",false],
 ["Apply 1 g to donor surface on clinic zone at noon.",custom,"surface","zone",false]
] as const)("keeps the independently named Site and prepositional landmark on the original dose across own labels: %s",(s,o,head,target,itch)=>{
 function check(w:ReturnType<typeof wires>[number]){const a=importCanonicalCourse(w).stages.flatMap(t=>t.administrations).find(a=>a.amounts?.[0]?.quantity?.value===1);
  expect(a?.target?.coding?.[0]?.code).toBe(head);expect(a?.siteSpatialRelation?.relationText).toBe("on");expect(a?.siteSpatialRelation?.targetCoding?.code).toBe(target);
  if(itch)expect(a?.syntax?.site?.restrictions?.[0]?.predicate.lemma).toBe("itching");
  expect(calculateTotalUnits({...e,dosage:w}).totalUnits).toBe(2);expect(nextDueDoses(w,e).map(t=>new Date(t).getUTCHours())).toEqual([12,12]);}
 for(const w of wires(s,o)){check(w);for(const locale of ["en","th"]){const text=formatSig(w,"long",{locale,realizationMode:"normalized"});
  if(locale==="en")expect(text).not.toMatch(/[ก-๛]/);for(const v of wires(text,o))check(v);}}
});
it("uses both independently licensed clinic labels and does not replay a stale translation after editing the landmark",()=>{
 const source="Apply 1 g to donor surface on clinic zone at noon.";
 const p=parseSig(source,custom);
 for(const original of wires(source,custom)){
  const label=formatSig(original,"long",{locale:"th",realizationMode:"normalized"});
  expect(label).toContain("แผ่นผิว");expect(label).toContain("บนเขตผิว");
 }
 const rows=structuredClone(p.fhir),place=rows[0].site!.extension!.find(x=>x.extension?.some(e=>e.url==="target"))!;
 const target=place.extension!.find(e=>e.url==="target")!.valueCodeableConcept!;
 target.text="new clinic landmark";
 const result=formatSig(rows,"long",{locale:"th",realizationMode:"normalized"});
 expect(result).toContain("แผ่นผิว");expect(result).toContain("new clinic landmark");expect(result).not.toContain("เขตผิว");
});
it.each(["Apply 1 g to skin on a drug at noon.","Instill 1 drop OD in the left eye at noon."])("neither an unknown Object nor competing cadence falsely locates an independent anatomical site: %s",s=>{
 for(const w of wires(s))for(const t of importCanonicalCourse(w).stages)for(const a of t.administrations)expect(a.siteSpatialRelation).toBeUndefined();
});

it.each([
 ["Apply 1 inch ribbon of ointment inside lower eyelid at bedtime","54485002",1,"inch ribbon","inside"],
 ["ทาขี้ผึ้ง 1 inch ribbon ก่อนนอน ในเปลือกตาส่วนล่าง","54485002",1,"inch ribbon","inside"],
 ["Apply 0.2 g of cream to lower eyelid twice daily","6064005",0.2,"g",undefined],
 ["Instill 1 drop OD in the left eye at noon","54485002",1,"drop",undefined],
 ["Instill 1 drop OD BID","54485002",1,"drop",undefined]
] as const)("keeps the selected anatomical governor and measured recipient, not a rival abbreviation: %s",(raw,route,dose,unit,interior)=>{
 const original=wires(raw),labels=new Set(original.flatMap(w=>["en","th"].map(locale=>formatSig(w,"long",{locale,realizationMode:"normalized"}))));
 for(const w of [...original,...Array.from(labels).flatMap(s=>wires(s))]){
  const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).find(a=>a.amounts?.[0]?.quantity);
  expect(a?.amounts[0].quantity).toMatchObject({value:dose,unit});expect(a?.route?.coding?.[0]?.code).toBe(route);
  if(interior)expect(a?.siteSpatialRelation?.relationText).toBe(interior);
  if(raw.includes(" OD")){expect(a?.siteSpatialRelation).toBeUndefined();expect(a?.target?.coding?.[0]?.code).toBe(raw.includes("left")?"1290031003":"1290032005");}
 }
});

it("preserves the governed site and the real undosed treatment when its localized words touch",()=>{
 for(const s of ["Apply around wound once daily.","ทารอบแผล วันละครั้ง."]) for(const first of wires(s))
  for(const source of [s,...["en","th"].map(locale=>formatSig(first,"long",{locale,realizationMode:"normalized"}))])for(const w of wires(source)){
   const a=importCanonicalCourse(w).stages.flatMap(st=>st.administrations).find(a=>a.method?.coding?.some(c=>c.code==="738991002"));
   expect(a?.siteSpatialRelation?.relationCoding?.code,source).toBe("355648006");
   expect(a?.siteSpatialRelation?.targetText,source).toBe("wound");
   expect(a?.schedule?.recurrence,source).toMatchObject({frequency:1,period:1,periodUnit:"d"});
   expect(a?.amounts?.length??0,source).toBe(0);
   try{calculateTotalUnits({...e,dosage:w});throw Error("Unexpected dose");}
   catch(error){expect((error as {code:string}).code,source).toBe("missing-dose");}
  }
});
