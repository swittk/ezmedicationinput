import { expect, it } from "vitest";
import { getMedicationInstructionAction, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const custom: ParseOptions = {
  instructionActionMap: { "paint onto": { ...getMedicationInstructionAction("apply")!,
    code: "paint-treatment", display: "Paint onto", aliases: ["paint onto"], i18n: {} } },
  siteCodeMap: {
    "test surface": { text: "test surface", coding: { system: "urn:department", code: "S", display: "test surface" } },
    "landing zone": { text: "landing zone", coding: { system: "urn:department", code: "Z", display: "landing zone" } }
  }
};
const fresh = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const dueOptions = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };

it.each([
  ["Apply 1 g to skin on left arm", "skin", "181469002", "left arm", "53120007:272741003=7771000", "on left arm", undefined],
  ["Apply 1 g to skin on left arm on Friday", "skin", "181469002", "left arm", "53120007:272741003=7771000", "on left arm", undefined],
  ["Paint onto 1 g to test surface on landing zone", "test surface", "S", "landing zone", "Z", "on landing zone", custom],
  ["ทา 1 กรัม ที่ผิวหนัง บน แขนซ้าย", "ผิวหนัง", "181469002", "left arm", "53120007:272741003=7771000", "บน แขนซ้าย", { locale: "th" }]
] as const)("retains the measured target and its actual referenced anatomy: %s", (text, site, code, location, locationCode, source, options) => {
  const p = parseSig(text, options);
  expect(p.meta.leftoverText).toBeUndefined();
  for (const wire of [p.meta.canonical.course!, fresh(p.fhir), fresh(p.fhirNext), fresh(toFhirR5Dosages(p.fhir, p.course))]) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.map(a => a.quantity)).toMatchObject([{value: 1, unit: "g"}]);
    expect(rows[0].target).toMatchObject({ text: site, coding: [{ code }] });
    expect(rows[0].siteSpatialRelation).toMatchObject({ relationText: "on", sourceText: source, targetText: location, targetCoding: { code: locationCode } });
    if (text.endsWith("Friday")) expect(rows[0].schedule?.recurrence?.dayOfWeek).toEqual(["fri"]);
    else expect(rows[0].schedule).toBeUndefined();
  }
});

it("keeps a spatial modifier on its own dose while a separate medication takes its own time", () => {
  const text = "Apply 1 g to skin on left arm at 08:00. Take 2 tablets at 09:00.";
  const p = parseSig(text);
  expect(p.meta.leftoverText).toBeUndefined();
  for (const wire of [p.meta.canonical.course!, fresh(p.fhir), fresh(p.fhirNext), fresh(toFhirR5Dosages(p.fhir, p.course))]) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(r => [r.amounts?.[0]?.quantity?.value, r.target?.text, r.siteSpatialRelation?.targetText, r.schedule?.recurrence?.clocks]))
      .toEqual([[1,"skin","left arm",["08:00:00"]],[2,undefined,undefined,["09:00:00"]]]);
    expect(nextDueDoses(wire, dueOptions)).toEqual(["2027-01-01T08:00:00+00:00","2027-01-01T09:00:00+00:00"]);
  }
});

it("does not treat a registered calendar as an anatomical landmark", () => {
  const p = parseSig("Apply 2 g to the wound on Wednesday. Apply 3 g to the scalp on Friday.");
  expect(p.meta.leftoverText).toBeUndefined();
  for (const wire of [p.meta.canonical.course!, fresh(p.fhir), fresh(p.fhirNext), fresh(toFhirR5Dosages(p.fhir, p.course))]) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(r => [r.amounts?.[0]?.quantity?.value,r.target?.text,r.siteSpatialRelation,r.schedule?.recurrence?.dayOfWeek]))
      .toEqual([[2,"wound",undefined,["wed"]],[3,"scalp",undefined,["fri"]]]);
  }
});
