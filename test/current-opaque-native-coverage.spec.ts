import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, projectCanonicalCourse } from "../src";

const source = "swallow whole; do not split crush chew or dissolve";
const opaque = "do not split crush chew or dissolve";

describe("current primary and retained opaque advice coverage", () => {
  it("renders the known primary and complete unknown warning once in fresh views", () => {
    const parsed = parseSig(source);
    expect(parsed.longText).toBe("Swallow whole. Do not split crush chew or dissolve.");
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate).toBeUndefined();
      expect(row.timing).toBeUndefined();
      const graph = course.stages[0].administrations[0].syntax?.instructionGraph;
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["swallow"]);
      expect(graph?.opaqueSpans).toContainEqual(expect.objectContaining({ text: opaque }));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Swallow whole. Do not split crush chew or dissolve.");
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(thai.match(/กลืนทั้งเม็ด/gu)).toHaveLength(1);
      expect(thai.toLowerCase().split(opaque)).toHaveLength(2);
      expect(thai).not.toContain("ข้อความเดิม");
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

  it("retains custom parser wording beside the partial graph and unknown advice", () => {
    const text = "Swallow according to the clinic card";
    const parsed = parseSig(source, { i18n: { formatLong: () => text } });
    expect(parsed.longText).toBe(text);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const rendered = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(rendered).toContain(text);
      expect(rendered.toLowerCase().split(opaque)).toHaveLength(2);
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
