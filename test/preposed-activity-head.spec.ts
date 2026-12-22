import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig } from "../src";

it.each([
  "During exercise, wash affected area.",
  "ระหว่างออกกำลังกาย ล้างบริเวณที่มีอาการ",
  "Wash affected area during exercise",
  "ล้างบริเวณที่มีอาการระหว่างออกกำลังกาย"
])("retains the topical method and local activity in %s", source => {
  const parsed = parseSig(source);
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].method?.coding?.[0]?.code).toBe("785900008");
    expect(members[0].route?.coding?.[0]?.code).toBe("6064005");
    const actions = members[0].syntax?.instructionGraph?.actions ?? [];
    expect(actions).toHaveLength(1);
    expect(actions[0].predicate.lemma).toBe("wash");
    expect(actions[0].args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: "site", conceptId: "affected area" }),
      expect.objectContaining({ role: "activity", conceptId: "exercise", relation: "during" })
    ]));
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toContain("ล้างบริเวณที่มีอาการระหว่างออกกำลังกาย");
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toMatch(/^Wash (?:the )?affected area during exercise(?: topically)?[.]$/u);
  }
});
