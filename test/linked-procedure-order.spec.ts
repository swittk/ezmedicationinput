import { describe, expect, it } from "vitest";
import {
  AdviceForce, AdvicePolarity, FhirPeriodUnit, calculateTotalUnits, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages,
} from "../src";

function publicForms(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]
    .map(dosage => structuredClone(dosage));
}

function verifyIndependentDriveWarning(dosage: ReturnType<typeof publicForms>[number]) {
  const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
  const amounts = members.flatMap(m => m.amounts?.map(a =>
    [a.quantity?.value, a.quantity?.unit, m.schedule?.recurrence?.anchors, m.predicate, m.asNeeded]) ?? []);
  expect(amounts).toEqual([[1, "tab", ["MORN"], undefined, undefined], [2, "tab", ["EVE"], undefined, undefined]]);
  const warningMembers = members.flatMap(m => (m.syntax?.instructionGraph?.actions ?? []).map(action => ({
    owner: m.amounts?.[0].quantity?.value, lemma: action.predicate.lemma, polarity: action.polarity,
    force: action.force, modality: action.modality, args: action.args,
  })));
  expect(warningMembers).toEqual([{
    owner: 1, lemma: "drive", polarity: AdvicePolarity.Negate, force: AdviceForce.Warning, modality: undefined, args: [],
  }]);
  expect(members.flatMap(m => m.syntax?.instructionGraph?.relations ?? [])).toEqual([]);
  const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 4 };
  expect(nextDueDosesDetailed(dosage, query).map(v =>
    [v.time.slice(11, 16), v.administration.amounts?.[0].quantity?.value, v.asNeeded]))
    .toEqual([["08:00", 1, false], ["19:00", 2, false], ["08:00", 1, false], ["19:00", 2, false]]);
  expect(calculateTotalUnits({ ...query, dosage, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
    .toMatchObject({ totalUnits: 6, unit: "tab" });
}

const morningUseAfterCare = "Wash hands; rinse with clean water; use in the morning.";

function verifyTimedUseAfterCare(dosage: ReturnType<typeof publicForms>[number]) {
  const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
  const eligible = members.find(member => member.schedule?.recurrence?.anchors?.length);
  expect(eligible?.schedule?.recurrence?.anchors).toEqual(["MORN"]);
  expect(members.every(member => !member.predicate && !member.asNeeded && !member.choice &&
    !member.amounts?.some(amount => amount.quantity?.value !== undefined))).toBe(true);
  const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
  expect(eligible?.method?.coding?.some(coding => coding.code === "738990001") ||
    actions.some(action => action.predicate.lemma === "use")).toBe(true);
  const care = actions.filter(action => action.predicate.lemma !== "use");
  expect(care.map(action => action.predicate.lemma)).toEqual(["wash", "rinse"]);
  expect(care[0].args).toEqual([expect.objectContaining({
    role: "site", coding: expect.objectContaining({ code: "85562004" }),
  })]);
  expect(care[1].args).toEqual([expect.objectContaining({ role: "substance", conceptId: "clean_water", relation: "with" })]);
  const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 4 };
  expect(nextDueDosesDetailed(dosage, query).every(visit =>
    !visit.administration.amounts?.some(amount => amount.quantity?.value !== undefined))).toBe(true);
  let units: ReturnType<typeof calculateTotalUnits> | undefined;
  try {
    units = calculateTotalUnits({ ...query, dosage, durationValue: 2, durationUnit: FhirPeriodUnit.Day });
  } catch (error) {
    expect((error as { code?: string }).code).toBe("missing-dose");
  }
  if (units) expect(units.totalUnits).toBe(0);
}

function checkTimedUseAfterCare() {
  const parsed = parseSig(morningUseAfterCare, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeUndefined();
  const generated = new Set<string>();
  for (const dosage of publicForms(parsed)) {
    verifyTimedUseAfterCare(dosage);
    for (const locale of ["en", "th"] as const) {
      const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
      const key = locale + ":" + label;
      if (generated.has(key)) continue;
      generated.add(key);
      const fresh = parseSig(label, { locale });
      expect(fresh.meta.leftoverText).toBeUndefined();
      for (const wire of publicForms(fresh)) verifyTimedUseAfterCare(wire);
    }
  }
}

const measuredLinkedCare = "Wash hands; rinse with warm water; instill 1 drop in each eye twice daily";

function verifyMeasuredLinkedCare(dosage: ReturnType<typeof publicForms>[number], explicit: boolean) {
  const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
  const doses = members.filter(member => member.amounts?.some(amount => amount.quantity?.value !== undefined));
  expect(doses).toHaveLength(1);
  expect(doses[0]).toMatchObject({
    targetCount: 2, doseAllocation: "per-target",
    target: { coding: expect.arrayContaining([expect.objectContaining({ code: "40638003" })]) },
    route: { coding: expect.arrayContaining([expect.objectContaining({ code: "54485002" })]) },
    amounts: [{ quantity: { value: 1, unit: "drop" } }],
    schedule: { recurrence: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } },
  });
  const care = members.flatMap(m => m.syntax?.instructionGraph?.actions ?? []);
  expect(care.map(action => action.predicate.lemma)).toEqual(["wash", "rinse"]);
  expect(care[0]).toMatchObject({ force: AdviceForce.Sequence, args: [{
    role: "site", conceptId: expect.stringMatching(/^hands?$/),
  }] });
  expect(care[1]).toMatchObject({ force: AdviceForce.Sequence, args: [{
    role: "substance", conceptId: "water", relation: "with", text: expect.stringMatching(/warm water|น้ำอุ่น/i),
  }] });
  expect(care.every(action => !action.polarity && !action.modality)).toBe(true);
  const links = members.flatMap(m => m.syntax?.instructionGraph?.relations ?? []);
  expect(links).toEqual(expect.arrayContaining([
    expect.objectContaining({ kind: "then", fromActionIndex: 0, toActionIndex: 1 }),
    expect.objectContaining({ kind: "then", toActionIndex: 1, administrationTarget: true }),
  ]));
  if (explicit) expect(links.filter(link => link.kind === "then").every(link => !link.implicit)).toBe(true);
  expect(members.some(m => m.asNeeded || m.predicate || m.choice)).toBe(false);
  const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 4 };
  expect(nextDueDosesDetailed(dosage, query).map(visit =>
    [visit.time.slice(0, 10), visit.administration.amounts?.[0].quantity?.value, visit.asNeeded]))
    .toEqual([["2027-01-04", 1, false], ["2027-01-04", 1, false], ["2027-01-05", 1, false], ["2027-01-05", 1, false]]);
  expect(calculateTotalUnits({ ...query, dosage, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
    .toMatchObject({ totalUnits: 8, unit: "drop" });
}

function checkMeasuredLinkedCare(source: string, locale: "en" | "th", explicit = false) {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeUndefined();
  const generated = new Set<string>();
  for (const dosage of publicForms(parsed)) {
    verifyMeasuredLinkedCare(dosage, explicit);
    for (const language of ["en", "th"] as const) {
      const text = formatSig(dosage, "long", { locale: language, realizationMode: "normalized" });
      if (generated.has(text)) continue;
      generated.add(text);
      const reparsed = parseSig(text, { locale: language });
      expect(reparsed.meta.leftoverText).toBeUndefined();
      for (const wire of publicForms(reparsed)) verifyMeasuredLinkedCare(wire, explicit);
    }
  }
}

describe("procedure order across concurrent administrations", () => {
  it.each([
    [morningUseAfterCare, null, null],
    ["ล้างมือ; ล้างด้วยน้ำสะอาด; รับประทาน 1 เม็ดตอนเช้า",
      "Wash the hand. Rinse with clean water; Take 1 tablet orally in the morning.",
      "ล้างบริเวณมือ. ล้างด้วยน้ำสะอาด; รับประทานครั้งละ 1 เม็ด ตอนเช้า."],
    [measuredLinkedCare, null, null],
    ["Wash hands; rinse with clean water; use at bedtime. May cause drowsiness.",
      "Wash the hands. Rinse with clean water; Use the medication at bedtime. May cause drowsiness.",
      "ล้างบริเวณมือ. ล้างด้วยน้ำสะอาด; ใช้ยา ก่อนนอน. อาจทำให้ง่วงซึม."],
    ["Take 1 tablet in the morning. Do not drive. Take 2 tablets in the evening.", null, null]
  ])("keeps linked actions together and independent warnings separate in %s", (source, en, th) => {
    const locale = source.startsWith("ล้าง") ? "th" : "en";
    if (source === morningUseAfterCare) {
      checkTimedUseAfterCare();
      return;
    }
    if (source === measuredLinkedCare) {
      checkMeasuredLinkedCare(source, locale);
      return;
    }
    const parsed = parseSig(source, { locale });
    if (en === null || th === null) {
      // The warning is its own authored sentence. Moving it after both
      // doses can change its recipient when the label is parsed again.
      expect(parsed.meta.leftoverText).toBeUndefined();
      for (const dosage of publicForms(parsed)) {
        verifyIndependentDriveWarning(dosage);
        for (const language of ["en", "th"] as const) {
          const text = formatSig(dosage, "long", { locale: language, realizationMode: "normalized" });
          const reparsed = parseSig(text, { locale: language });
          expect(reparsed.meta.leftoverText).toBeUndefined();
          for (const wire of publicForms(reparsed)) verifyIndependentDriveWarning(wire);
        }
      }
      return;
    }
    expect(parsed.longText).toBe(locale === "th" ? th : en);
    for (const value of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
      const input = JSON.parse(JSON.stringify(value));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(en);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(th);
    }
  });
});

it.each([
  ["Wash hands, then rinse with warm water, then instill 1 drop in each eye twice daily", "en", true],
  ["ล้างมือ; ล้างด้วยน้ำอุ่น. หยอดตาข้างละ 1 หยด วันละ 2 ครั้ง.", "th", false],
] as const)("keeps linked care separate from the measured recipient in %s", (source, locale, explicit) =>
  checkMeasuredLinkedCare(source, locale, explicit));

it("does not multiply an explicitly total dose through a preceding cleansing program", () => {
  const parsed = parseSig("Wash hands; rinse with warm water; instill a total of 2 drops in both eyes twice daily.");
  const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 4 };
  for (const dosage of publicForms(parsed)) {
    let supply: ReturnType<typeof calculateTotalUnits> | undefined;
    try {
      supply = calculateTotalUnits({ ...query, dosage, durationValue: 2, durationUnit: FhirPeriodUnit.Day });
    } catch (error) {
      expect((error as { code?: string }).code).toMatch(/^(missing-dose|timing-required)$/);
    }
    if (!supply) {
      expect(nextDueDosesDetailed(dosage, query).every(visit =>
        !visit.administration.amounts?.some(amount => amount.quantity?.value !== undefined))).toBe(true);
      continue;
    }
    expect(supply).toMatchObject({ totalUnits: 8, unit: "drop" });
    const measured = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations)
      .filter(member => member.amounts?.some(amount => amount.quantity?.value !== undefined));
    expect(measured).toHaveLength(1);
    expect(measured[0]).toMatchObject({
      targetCount: 2, doseAllocation: "total", amounts: [{ quantity: { value: 2, unit: "drop" } }],
    });
  }
});
