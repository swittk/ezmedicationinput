import { expect, it } from "vitest";
import { formatSig, parseSig, importCanonicalCourse, nextDueDoses, toFhirR5Dosages } from "../src/index";

const env={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",limit:2};
function views(source:string,locale?:string){const p=parseSig(source,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>structuredClone(w));}

const locale = "th";
const options = { locale, realizationMode: "normalized" as const };

it.each([
  ["If skin irritation occurs, do not apply the patch; do not lie down immediately",
    "If skin irritation occurs ห้ามแปะแผ่นแปะ. ห้ามนอนราบทันที."],
  ["Do not apply the patch if skin irritation occurs", "ห้ามแปะแผ่นแปะ if skin irritation occurs."],
  ["If rash occurs, do not apply the patch. Do not lie down immediately",
    "ถ้ามีผื่นห้ามแปะแผ่นแปะ. ห้ามนอนราบทันที."],
  ["If skin irritation occurs, do not apply the cream", "If skin irritation occurs ห้ามทาครีม."]
])("uses the selected noun and preserves the scope of %s", (source, expected) => {
  const parsed = parseSig(source, { locale });
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const saved = JSON.stringify(input);
    expect(formatSig(input, "long", options)).toBe(expected);
    expect(formatSig(JSON.parse(saved), "long", options)).toBe(expected);
    expect(JSON.stringify(input)).toBe(saved);
  }
});

it.each([["another","อีกตัว"],["the other","อีกตัว"],["your","ของคุณ"]] as const)("keeps the reference in %s patch",(word,th)=>{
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
it("honors a saved independent translation of a warning containing an article", () => {
  const course = JSON.parse(JSON.stringify(parseSig("Do not apply the patch", { locale }).meta.canonical.course));
  const row = course.stages[0].administrations[0].syntax.additionalInstructions[0];
  row.i18n = { th: "งดใช้แผ่นแปะนี้" };
  const text = formatSig(course, "long", options);
  expect(text).toContain("งดใช้แผ่นแปะนี้");
  expect(text).not.toContain("ห้ามแปะแผ่นแปะ");
});
