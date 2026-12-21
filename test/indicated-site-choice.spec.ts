import { expect, it } from "vitest";
import {
  getInstructionActionLocaleAdapter, importCanonicalCourse, parseSig, registerInstructionActionLocaleAdapter,
  toFhirR5Dosages, type ParseOptions
} from "../src";

function alternatives(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  expect(p.meta.leftoverText).toBeFalsy();
  expect(p.meta.canonical.course?.instruction).toBe(source);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)].map(input => {
    const { stages } = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    expect(stages).toHaveLength(1);
    const members = stages[0].administrations;
    expect(new Set(members.map(m => m.choice!.groupId)).size).toBe(1);
    expect(new Set(members.map(m => m.choice!.branchId)).size).toBe(members.length);
    return members;
  });
}

const local = "Apply to the wound after use if needed or apply to the scalp before use as needed " +
  "or apply to the arm every morning; Do not swallow.";

function verifyIndications() {
  for (const members of alternatives(local, { locale: "en" })) {
    expect(members.map(m => [m.target?.text, !!m.asNeeded, m.schedule?.recurrence?.anchors,
      m.schedule?.recurrence?.activityTiming?.map(t => [t.relation, t.activity.text]), m.syntax?.prn?.reason?.text])).toEqual([
      ["wound", true, undefined, [["after", "use"]], undefined],
      ["scalp", true, undefined, [["before", "use"]], undefined],
      ["arm", false, ["MORN"], undefined, undefined]
    ]);
  }
}

it("keeps two local PRNs apart from an independently scheduled site", verifyIndications);

it("keeps the same alternatives with an observing action adapter", () => {
  const original = getInstructionActionLocaleAdapter("en");
  registerInstructionActionLocaleAdapter({ ...original, applyPositiveModality(text, frame, modality) {
    return original.applyPositiveModality(text, frame, modality);
  } });
  try {
    verifyIndications();
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
});

it("separates the reason conjunction from the following application choice", () => {
  const p = parseSig("Apply to the wound after use PRN for pain or itching or apply to the scalp before use as needed.");
  expect(p.fhir.map(m => m.asNeededFor?.map(c => c.text))).toEqual([["pain", "itching"], undefined]);
  expect(p.meta.canonical.course!.stages[0].administrations.map(m => m.target?.text)).toEqual(["wound", "scalp"]);
});

it("preserves a configured reason on its selected application across the choice", () => {
  const coding = { system: "urn:clinic", code: "Z", display: "Zorbix" };
  const source = "Apply to the wound after use PRN Zorbix or apply to the scalp before use as needed.";
  for (const members of alternatives(source, { prnReasonMap: { zorbix: { text: "Zorbix", coding } } })) {
    expect(members.map(m => [m.target?.text, m.syntax?.prn?.reason?.coding?.code])).toEqual([
      ["wound", "Z"], ["scalp", undefined]
    ]);
  }
});

it("leaves a single trailing indication available to the whole choice", () => {
  for (const members of alternatives("Apply to the wound after use or apply to the scalp before use if needed")) {
    expect(members.map(m => [m.target?.text, !!m.asNeeded])).toEqual([["wound", true], ["scalp", true]]);
  }
});

it.each([
  ["Apply to the wound after use if needed", "wound", "after"],
  ["Apply to the scalp before use as needed", "scalp", "before"]
] as const)("selects the actual temporal Activity and separate local Need in %s", (source, site, relation) => {
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const member = members[0];
    expect(member.target?.text).toBe(site);
    expect(member.amounts ?? []).toEqual([]);
    expect(member.asNeeded).toBe(true);
    expect(member.schedule?.recurrence?.activityTiming).toMatchObject([{ relation, activity: { text: "use" } }]);
  }
});
