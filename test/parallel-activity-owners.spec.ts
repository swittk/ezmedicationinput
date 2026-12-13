import { expect, it } from "vitest";
import {
  formatCanonicalCourse, getInstructionActionLocaleAdapter, importCanonicalCourse, parseSig,
  registerInstructionActionLocaleAdapter,
  toFhirR5Dosages
} from "../src";

function timedApplications(source: string, locale: "en" | "th", sites: string[], days?: number) {
  const p = parseSig(source, { locale });
  expect(p.meta.leftoverText).toBeFalsy();
  expect(p.meta.canonical.course?.instruction).toBe(source);
  for (const input of [p.meta.canonical.course, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const { stages } = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    expect(stages).toHaveLength(1);
    const members = stages[0].administrations;
    expect(members.map(m => [m.target?.text, m.amounts?.[0]?.quantity?.value,
      m.schedule?.recurrence?.activityTiming?.map(t => [t.relation, t.activity.text]),
      m.schedule?.recurrence?.courseLength?.value])).toEqual([
      [sites[0], 1, [["before", "use"]], days], [sites[1], 2, [["after", "use"]], days]
    ]);
    expect(members[0].choice?.groupId).toBeTruthy();
    expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
    expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
  }
}

const eyes = "Instill in the right eye 1 drop before use or instill in the left eye 2 drops after use for 7 days";
it("keeps the common duration outside both selected activities", () =>
  timedApplications(eyes, "en", ["right eye", "left eye"], 7));

it("retains both selected activities when a registered provider observes the actions", () => {
  const original = getInstructionActionLocaleAdapter("en");
  registerInstructionActionLocaleAdapter({ ...original, applyPositiveModality(text, frame, modality) {
    return original.applyPositiveModality(text, frame, modality);
  } });
  try {
    timedApplications(eyes, "en", ["right eye", "left eye"], 7);
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
});

it("keeps both topical amounts and their local activities before an independent warning", () =>
  timedApplications("ทาที่แขนซ้าย 1 กรัมก่อนใช้ หรือ ทาที่แขนขวา 2 กรัมหลังใช้ ห้ามกลืน",
    "th", ["left arm", "right arm"]));

it("preserves nonadjacent eye doses and the duration of their choice", () =>
  timedApplications("หยอดตาซ้าย 1 หยดก่อนใช้ หรือ หยอดตาขวา 2 หยดหลังใช้ เป็นเวลา 7 วัน",
    "th", ["left eye", "right eye"], 7));

it("renders each repeated procedure once at its own activity", () => {
  const p = parseSig("Wash the hands after use and wash the face before use and wash the hands after use",
    { locale: "en" });
  function check(text: string) {
    expect(text.match(/wash (?:the )?(?:hands|face) (?:after|before) use/gi)
      ?.map(value => value.toLowerCase().replace("the ", ""))).toEqual([
      "wash hands after use", "wash face before use", "wash hands after use"
    ]);
  }
  check(p.longText);
  for (const input of [p.meta.canonical.course, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    check(formatCanonicalCourse(course, "long", { locale: "en" }));
  }
});
