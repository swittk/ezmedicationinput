import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const timing = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };

function views(p: ReturnType<typeof parseSig>) {
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)];
}

it("keeps the pressure duration after the patch site and the hand site on Wash", () => {
  for (const source of [
    "กดแผ่นแปะบนผิวหนัง 10 วินาที แล้วล้างมือ",
    "Press patch on skin 10 seconds then wash hands."
  ]) for (const value of views(parseSig(source))) {
    const input = structuredClone(value);
    const [member] = importCanonicalCourse(input).stages[0].administrations;
    expect(member.syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { lemma: "press" }, args: [
        { role: "object", coding: { code: "733005001" } },
        { role: "site", relation: "on", coding: { code: "181469002" } },
        { role: "duration", quantity: { value: 10, unit: "s" } }
      ] },
      { predicate: { lemma: "wash" }, args: [{ role: "site", coding: { code: "85562004" } }] }
    ]);
    expect(member.schedule).toBeUndefined();
    expect(nextDueDoses(input, timing)).toEqual([]);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toMatch(/^Press patch on the skin for 10 seconds; then wash the hands?\.$/);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toBe("กดแผ่นแปะบนผิวหนัง 10 วินาที จากนั้นล้างบริเวณมือ.");
    expect(input).toEqual(value);
  }
});

it("retains the prohibition and bounded pressure measure on their own directive", () => {
  for (const value of views(parseSig("ห้ามกดแผ่นแปะบนผิวหนัง 10 วินาที"))) {
    const actions = importCanonicalCourse(value).stages[0].administrations[0].syntax?.instructionGraph?.actions;
    expect(actions?.[0]).toMatchObject({ polarity: "negate", predicate: { lemma: "press" } });
    expect(formatSig(value, "long", { locale: "th", realizationMode: "normalized" }))
      .toBe("ห้ามกดแผ่นแปะบนผิวหนัง 10 วินาที.");
    expect(nextDueDoses(value, timing)).toEqual([]);
  }
  for (const value of views(parseSig("Press patch on skin at least 10 seconds then wash hands."))) {
    const actions = importCanonicalCourse(value).stages[0].administrations[0].syntax?.instructionGraph?.actions;
    expect(actions?.[0].args[2]).toMatchObject({ role: "duration",
      quantity: { comparator: ">=", value: 10, unit: "s" } });
    expect(actions?.[1].args.map(a => a.role)).toEqual(["site"]);
  }
});

it("keeps a complete registered locative containing a measure intact", () => {
  const p = parseSig("Press patch on skin 10 seconds.", { instructionConceptMap: {
    "skin 10 seconds": { code: "q-1", display: "pressure button", role: "site", i18n: { th: "ปุ่มกด" },
      coding: { system: "urn:q", code: "q1", display: "pressure button" } }
  } });
  for (const value of views(p)) {
    const actions = importCanonicalCourse(value).stages[0].administrations[0].syntax?.instructionGraph?.actions;
    expect(actions?.[0].args).toMatchObject([
      { role: "object", conceptId: "patch" }, { role: "site", coding: { system: "urn:q", code: "q1" } }
    ]);
  }
});

it("preserves the separate measured tablet schedule after pressure", () => {
  const p = parseSig("Press patch on skin 10 seconds then take 1 tablet daily.");
  for (const value of views(p)) {
    const query = { ...timing, frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } } };
    expect(nextDueDoses(value, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: value, ...query, durationUnit: "d", durationValue: 7 }))
      .toMatchObject({ totalUnits: 7, unit: "tab", quantityKind: "scheduled" });
  }
});

it("keeps a terminal pressure duration separate from the instrument", () => {
  for (const [source, locale, instrument] of [
    ["Press the punctum with a finger 1 minute.", "en", "a finger"],
    ["Press the patch with a clean cloth for 1 minute.", "en", "a clean cloth"],
    ["Press patch with clean cloth 1 minute.", "en", "clean cloth"],
    ["กดรูเปิดท่อน้ำตาด้วยนิ้วมือ 1 นาที.", "th", "นิ้วมือ"]
  ] as const) {
    for (const value of views(parseSig(source, { locale }))) {
      const input = structuredClone(value);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.syntax?.instructionGraph?.actions).toMatchObject([
        { predicate: { lemma: "press" }, args: [
          { role: "object" },
          { role: "object", relation: "with", text: instrument },
          { role: "duration", quantity: { value: 1, unit: "min" } }
        ] }
      ]);
      expect(member.schedule).toBeUndefined();
      expect(nextDueDoses(input, timing)).toEqual([]);
    }
  }
});

it("retains a registered instrument that contains a duration", () => {
  const parsed = parseSig("Press patch with probe 10 seconds.", { instructionConceptMap: {
    "probe 10 seconds": { code: "probe", display: "probe", role: "object", coding: { system: "urn:clinic", code: "P" } }
  } });
  for (const value of views(parsed)) {
    const member = importCanonicalCourse(value).stages[0].administrations[0];
    expect(member.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "object", conceptId: "patch" }, { role: "object", relation: "with", coding: { code: "P" } }
    ]);
  }
});
