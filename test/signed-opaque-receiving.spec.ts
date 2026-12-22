import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages, formatSig } from "../src";

it.each([
  { text: "Do not crush, should chew the tablet or break.", actions: [["crush", "negate", undefined], ["chew", undefined, "should"]], wording: "Should chew the tablet or break", labels: ["Do not crush", "Should chew"] },
  { text: "ห้ามขับรถ ดื่มแอลกอฮอล์ หรือทำงานกับเครื่องจักร", actions: [["drive", "negate", undefined], ["drink", "negate", undefined]], wording: "หรือทำงานกับเครื่องจักร", labels: ["Do not drive", "Avoid alcoholic drinks", "Do not ทำงานกับเครื่องจักร"] },
  { text: "Do not drive, drink alcohol or operate machinery.", actions: [["drive", "negate", undefined], ["drink", "negate", undefined]], wording: "or operate machinery", labels: ["Do not drive", "Avoid alcoholic drinks", "Do not operate machinery"] },
])("receives a complete marked or opaque original directive without losing its signed owner: $text", fixture => {
  const p = parseSig(fixture.text);
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const wire = JSON.parse(JSON.stringify(view));
    const members = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(members.flatMap(a => a.syntax?.instructionGraph?.actions ?? []).map(a => [a.predicate.lemma, a.polarity, a.modality])).toEqual(fixture.actions);
    expect(members.flatMap(a => a.syntax?.additionalInstructions ?? []).some(a => a.text === fixture.wording)).toBe(true);
    expect(members.flatMap(a => a.amounts ?? [])).toEqual([]);
    expect(nextDueDosesDetailed(wire, { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 })).toEqual([]);
    const text = formatSig(wire, "long", { locale: "en", realizationMode: "normalized" });
    for (const label of fixture.labels) expect(text.split(label)).toHaveLength(2);
  }
});
