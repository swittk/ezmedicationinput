import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, nextDueDoses } from "../src";

const source = "swallow whole; do not split crush chew or dissolve";
const prohibitions=["split","crush","chew","dissolve"];
const times={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",limit:2};

describe("current primary and retained opaque advice coverage", () => {
  it("renders the primary and every original prohibition, retaining an actually unknown warning", () => {
    const parsed = parseSig(source);
    for(const input of [parsed.meta.canonical.course!,structuredClone(parsed.fhir),structuredClone(parsed.fhirNext)]){
      const original=importCanonicalCourse(input);
      for(const course of [original,...(["en","th"] as const).map(locale=>parseSig(formatSig(original,"long",{locale,realizationMode:"normalized"}),{locale}).meta.canonical.course!)]){
        const rows=course.stages.flatMap(stage=>stage.administrations),frames=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]);
        expect(frames.filter(a=>a.polarity==="negate").map(a=>a.predicate.lemma)).toEqual(prohibitions);
        expect(frames.filter(a=>a.polarity!=="negate").map(a=>a.predicate.lemma)).toEqual(["swallow"]);
        expect(rows.some(r=>r.amounts?.length||r.schedule)).toBe(false);
        expect(nextDueDoses(course,times)).toEqual([]);
      }
    }
    // Replace the original OR argument with a truly unrecognized one.
    // It must not license the incomplete run as if it were an understood prohibition.
    const unknown="swallow whole; do not split crush chew or Zorbix",bad=parseSig(unknown);
    expect(bad.meta.leftoverText).toBeTruthy();
    for(const input of [bad.meta.canonical.course!,bad.fhir,bad.fhirNext]){
      expect(formatSig(input,"long",{locale:"th",realizationMode:"normalized"})).toContain("Zorbix");
      expect(nextDueDoses(input,times)).toEqual([]);
    }
  });

  it("keeps independently rendered wording even when every original action is typed", () => {
    const text = "Directions from the clinic card";
    for (const [source, lemma] of [
      ["Do not crush", "crush"], ["Wash hands", "wash"], ["Call the clinic", "call"],
      ["If pregnant, consult your doctor", "consult"], ["ห้ามบด", "crush"], ["ล้างมือ", "wash"]
    ]) {
      const parsed = parseSig(source, { i18n: { formatLong: () => text } });
      expect(parsed.longText).toBe(text);
      for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const course = importCanonicalCourse(input);
        expect(course.stages.flatMap(stage => stage.administrations)
          .flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
          .some(action => action.predicate.lemma === lemma)).toBe(true);
        const rendered = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(rendered.split(text)).toHaveLength(2);
      }
    }
  });

  it("retains each clause’s custom parser wording beside its genuinely known actions", () => {
    // formatLong is a per-clause hook. These two independent clauses each
    // keep their own custom words; representing them in one row is not required.
    const care="Swallow according to the clinic card",warning="Keep the tablet intact per the clinic card";
    const parsed=parseSig(source,{i18n:{formatLong:({defaultText})=>defaultText.toLowerCase().indexOf("swallow")>=0?care:warning}});
    for(const input of [parsed.meta.canonical.course!,structuredClone(parsed.fhir),structuredClone(parsed.fhirNext)]){
      const course=importCanonicalCourse(input),rows=course.stages.flatMap(s=>s.administrations);
      const f=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]);
      expect(f.filter(a=>a.polarity==="negate").map(a=>a.predicate.lemma)).toEqual(prohibitions);
      const rendered=formatSig(input,"long",{locale:"en",realizationMode:"normalized"});
      expect(rendered.split(care)).toHaveLength(2);expect(rendered.split(warning)).toHaveLength(2);
    }
  });
});

it.each([
  { locale: "en", first: "Take 1 tablet daily", second: "Take 2 tablets daily", left: "glorn quix", right: "zxob blint" },
  { locale: "th", first: "กิน 1 เม็ด วันละครั้ง", second: "กิน 2 เม็ด วันละครั้ง", left: "ลาลู", right: "บาลา" }
] as const)("retains each local text with its own measured administration in $locale", entry => {
  const source = entry.first + " " + entry.left + "; " + entry.second + " " + entry.right;
  const parsed = parseSig(source, { locale: entry.locale });
  for (const output of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(output)));
    const rows = course.stages.reduce((all, stage) =>
      all.concat(stage.administrations), [] as typeof course.stages[number]["administrations"]);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
    expect(rows.map(row => row.additionalInstructions?.map(text => text.text))).toEqual([[entry.left], [entry.right]]);
  }
});
