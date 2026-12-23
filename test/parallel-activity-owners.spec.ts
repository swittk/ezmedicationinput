import { expect, it } from "vitest";
import { expectNoMedicineSupply } from "./helpers/registered-source-meaning";
import {
  calculateTotalUnits, formatCanonicalCourse, getInstructionActionLocaleAdapter, importCanonicalCourse,
  nextDueDosesDetailed, parseSig,
  registerInstructionActionLocaleAdapter,
  toFhirR5Dosages
} from "../src";

function timedApplications(source: string, locale: "en" | "th", sites: string[], days?: number) {
  const p = parseSig(source, { locale });
  expect(p.meta.leftoverText).toBeFalsy();
  expect(p.meta.canonical.course?.instruction).toBe(source);
  for (const input of [p.meta.canonical.course, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const fresh = JSON.parse(JSON.stringify(input));
    const { stages } = importCanonicalCourse(fresh);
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
    // Recovering the second Site must not make both alternative rows executable.
    const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 3 };
    const unresolved = expect.objectContaining({ code: "alternative-choice-required" });
    expect(() => nextDueDosesDetailed(fresh, query)).toThrowError(unresolved);
    expect(() => calculateTotalUnits({ dosage: fresh, ...query, durationValue: 7, durationUnit: "d" }))
      .toThrowError(unresolved);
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

it.each([" and ", ", and ", ", ", ". ", "; ", " "])("renders each repeated procedure once at its own activity across %j", separator => {
  const source = ["Wash the hands after use", "wash the face before use", "wash the hands after use"].join(separator);
  const p = parseSig(source + (separator === " and " ? "" : "."), { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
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

it("keeps the second site-selecting action outside the first activity", () => {
  const p = parseSig("Wash the hands after use and wash the face before use", { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const { administrations } = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages[0];
    expect(administrations.flatMap(m => m.syntax?.instructionGraph?.actions ?? []).map(a => [
      a.predicate.lemma, a.args.find(x => x.role === "site")?.text,
      a.args.find(x => x.role === "activity")?.relation
    ])).toEqual([["wash", "the hands", "after"], ["wash", "the face", "before"]]);
  }
});

it("keeps the scalp Activity and its calendar course separate", () => {
  const p = parseSig("Apply to the scalp before use for 3 days", { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course, p.fhir, p.fhirNext,
    toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].target?.text).toBe("scalp");
    expect(rows[0].schedule?.recurrence?.activityTiming).toMatchObject([{ relation: "before", activity: { text: "use" } }]);
    const length = rows[0].schedule?.recurrence?.courseLength;
    expect([length?.value, length?.code ?? length?.unit]).toEqual([3, "d"]);
  }
});

it("keeps a calendar course outside the selected Activity and before the next alternative", () => {
  const original = getInstructionActionLocaleAdapter("en");
  for (const observed of [false, true]) {
    if (observed) registerInstructionActionLocaleAdapter({ ...original, applyPositiveModality(text, frame, modality) {
      return original.applyPositiveModality(text, frame, modality);
    } });
    try {
      const p = parseSig("Apply to the scalp before use for 3 days or apply to the arm after use", { locale: "en" });
      expect(p.meta.leftoverText).toBeFalsy();
      for (const view of [p.meta.canonical.course, p.fhir, p.fhirNext,
        toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]) {
        const rows = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages[0].administrations;
        expect(rows.map(row => [row.target?.text, row.schedule?.recurrence?.courseLength?.value,
          row.schedule?.recurrence?.activityTiming?.map(t => [t.relation, t.activity.text])])).toEqual([
          ["scalp", 3, [["before", "use"]]], ["arm", undefined, [["after", "use"]]]
        ]);
        expect(rows[0].choice?.groupId).toBeTruthy();
        expect(rows[0].choice?.groupId).toBe(rows[1].choice?.groupId);
        expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
      }
    } finally {
      if (observed) registerInstructionActionLocaleAdapter(original);
    }
  }
});

it.each([
  ["Apply to the arm after use or apply to the scalp before use for 3 days or apply to the face after use",
    [undefined, 3, undefined]],
  ["Apply to the arm after use or apply to the scalp before use for 5 minutes or apply to the face after use",
    [undefined, 5, undefined]],
  ["Take 1 tablet in the morning or take 2 tablets at bedtime for 3 days or take 1 tablet at noon",
    [undefined, 3, undefined]],
  ["Apply to the arm after use or apply to the scalp before use for 3 days", [3, 3]],
  ["Apply to the arm after use for 5 days or apply to the scalp before use for 3 days or apply to the face after use for 2 days",
    [5, 3, 2]]
] as const)("respects the position of a course within the alternatives in %s", (source, expected) => {
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const members = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages.flatMap(s => s.administrations);
    expect(members.map(m => m.schedule?.recurrence?.courseLength?.value)).toEqual(expected);
    expect(members.every(m => m.choice?.groupId && m.choice.groupId === members[0].choice?.groupId)).toBe(true);
    expect(new Set(members.map(m => m.choice?.branchId)).size).toBe(expected.length);
  }
});

it.each([", ", " ", " then "])("keeps each completed Site and Activity with its own head through %j", separator => {
  const authored = ["Wash the hands after use", "rinse the mouth before use", "wipe the face after use"];
  const p = parseSig(authored.join(separator) + ".", { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  const q = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 3 };
  for (const original of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir)]) {
    const input = structuredClone(original);
    const frames = importCanonicalCourse(input).stages.flatMap(s => s.administrations)
      .flatMap(m => m.syntax?.instructionGraph?.actions ?? []);
    expect(frames.map(f => [f.predicate.lemma, f.args.find(a => a.role === "site")?.text,
      f.args.find(a => a.role === "activity")?.relation])).toEqual([
      ["wash", "the hands", "after"], ["rinse", "the mouth", "before"], ["wipe", "the face", "after"]
    ]);
    expect(nextDueDosesDetailed(input, q)).toEqual([]);
    // In the unchanged supply engine, advice-only responses may be
    // explicitly zero or a non-executable diagnostic, never a drug dose.
    expectNoMedicineSupply(input);
  }
});

it("keeps independently selected anatomy and Event polarity through its own bilingual labels", () => {
  const p = parseSig("Wash the hands after use then wash the face before use then wash the hands after use.");
  for (const locale of ["en", "th"] as const) {
    const label = formatCanonicalCourse(p.meta.canonical.course!, "long", { locale, realizationMode: "normalized" });
    const reread = parseSig(label, { locale });
    expect(reread.meta.leftoverText).toBeFalsy();
    for (const input of [reread.meta.canonical.course!, reread.fhir, reread.fhirNext, toFhirR5Dosages(reread.fhir, reread.course)]) {
      const rows = importCanonicalCourse(structuredClone(input)).stages.flatMap(stage => stage.administrations);
      const frames = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
      expect(frames.map(f => [f.predicate.lemma, f.polarity, f.args.find(a => a.role === "site")?.coding?.code,
        f.args.find(a => a.role === "activity")?.relation])).toEqual([
        ["wash", undefined, "85562004", "after"], ["wash", undefined, "89545001", "before"], ["wash", undefined, "85562004", "after"]
      ]);
      expect(rows.some(row => row.amounts?.length)).toBe(false);
    }
  }
});

it("does not move an independently authored treatment Site inside the completed saline preparation", () => {
  for (const [name, options] of [["ใบหน้า", {}], ["แผล", {}],
    ["แก้มซ้าย", {}], ["ด้านทดสอบ", { siteCodeMap: { "ด้านทดสอบ": { text: "clinic site",
      coding: { system: "urn:clinic:test", code: "left-test" } } } }]] as const) {
    const suffix = "บริเวณ" + name + " วันละ 2 ครั้ง";
    const simple = parseSig("ทาบางๆ " + suffix, { locale: "th", ...options });
    const prepared = parseSig("ทาบางๆ หลังล้างด้วยน้ำเกลือ " + suffix, { locale: "th", ...options });
    expect(simple.fhir[0].site).toBeDefined();
    for (const carrier of [prepared.meta.canonical.course!, prepared.fhir, prepared.fhirNext,
      toFhirR5Dosages(prepared.fhir, prepared.course)]) {
      const rows = importCanonicalCourse(structuredClone(carrier)).stages.flatMap(s => s.administrations);
      const expected = simple.fhir[0].site!;
      expect(rows.map(m => [m.target?.text, m.target?.coding?.map(c => [c.system, c.code]), m.schedule?.recurrence?.frequency]))
        .toEqual([[expected.text, expected.coding?.map(c => [c.system, c.code]), 2]]);
    }
  }
});
