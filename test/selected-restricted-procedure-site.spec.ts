import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Wash left elbow where affected.", "wash", "left elbow where affected", "ล้างข้อศอกซ้ายที่ได้รับผลกระทบ."],
  ["Wash the left elbow where affected.", "wash", "the left elbow where affected", "ล้างข้อศอกซ้ายที่ได้รับผลกระทบ."],
  ["Rinse the face where tender.", "rinse", "the face where tender", undefined],
  ["Wash left elbow where tender.", "wash", "left elbow where tender", undefined],
  ["Clean skin where there is rash.", "clean", "skin where there is rash", undefined],
] as const)("retains the procedure that selected the complete restricted Site in %s", (text, verb, site, thai) => {
  const parsed = parseSig(text);
  for (const value of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const fresh = JSON.parse(JSON.stringify(value));
    const member = importCanonicalCourse(fresh).stages[0].administrations[0];
    const frame = member.syntax?.instructionGraph?.actions[0];
    expect(frame?.predicate.lemma).toBe(verb);
    expect(frame?.args[0]).toMatchObject({ role: "site", text: site });
    expect(frame?.args[0].coding).toBeUndefined();
    expect(member.syntax?.site).toBeUndefined();
    expect(member.amounts ?? []).toHaveLength(0);
    if (thai) expect(formatSig(fresh, "long", { locale: "th", realizationMode: "normalized" })).toBe(thai);
  }
});
