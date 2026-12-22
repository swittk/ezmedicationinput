import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, getMedicationInstructionAction, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, parseSigAsync, toFhirR5Dosages, type ParseOptions, type SiteCodeLookupRequest } from "../src";

const week = { from: "2027-01-04", orderedAt: "2027-01-04", timeZone: "UTC",
  durationValue: 7, durationUnit: FhirPeriodUnit.Day, eventClock: { MORN: "07:15" }, limit: 30 };
const mon = "2027-01-04T07:15:00+00:00", fri = "2027-01-08T08:00:00+00:00";
const points = " morning Monday and at 08:00 Friday";
const unit = "เทยา 2 มิลลิลิตรลงบนฝ่ามือ แล้วทาที่แผลตอนเช้าวันจันทร์ และเวลา 08:00 วันศุกร์";
const palm = "Pour 2 mL into your palm and ";
const site = { siteCodeMap: { "clinic zone": { coding: { system: "urn:clinic", code: "zone" } } } };
const paint = { instructionActionMap: { paint: { ...getMedicationInstructionAction("apply")!,
  code: "clinic-paint", display: "Paint", aliases: ["paint"] } } };
function* fresh(text: string, options?: ParseOptions) {
  const parsed = parseSig(text, options);
  for (const value of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)])
    yield JSON.parse(JSON.stringify(value));
}
const due = (v: Parameters<typeof nextDueDosesDetailed>[0], choices?: Record<string, string>) =>
  nextDueDosesDetailed(v, { ...week, alternativeChoices: choices }).filter(e => e.time < "2027-01-11");

it.each([
  ["two independently authored Thai positions", unit, { locale: "th" }],
  ["a registered vessel", "Pour 2 mL into a cup and apply to the wound" + points, {}],
  ["a coded clinical Site without an implied route", palm + "apply to clinic zone" + points, site],
  ["a configured consuming Method", palm + "paint on the wound" + points, paint]
] as const)("keeps the prepared 2 mL on Monday morning and Friday at 08:00: %s", (_, text, options) => {
  for (const value of fresh(text, options as ParseOptions)) {
    const events = due(value);
    expect(events.map(e => e.time)).toEqual([mon, fri]);
    for (const e of events) expect(e.administration.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(calculateTotalUnits({ dosage: value, ...week })).toMatchObject({ totalUnits: 4, unit: "mL" });
  }
});

it.each([
  ["Thai opaque Destination", unit.replace("บนฝ่ามือ", "ถังขยะ")],
  ["English opaque Destination", "Pour 2 mL into waste and apply to the wound" + points],
  ["ocular versus topical", "Pour 2 mL into left eye and apply to the wound" + points],
  ["nasal versus topical", "Pour 2 mL into left nostril and apply to the wound" + points],
  ["signed original preparation", "Do not pour 2 mL into your palm and apply to the wound" + points]
])("does not dispense the preparation quantity for an unlicensed application: %s", (_, text) => {
  for (const value of fresh(text)) {
    expect(due(value).some(e => e.administration.amounts?.some(a => a.quantity?.value !== undefined))).toBe(false);
    expect(() => calculateTotalUnits({ dosage: value, ...week })).toThrowError(expect.objectContaining({ code: "missing-dose" }));
  }
});

it("uses the actual registered destination class, not the spelling or the presence of a provider code", () => {
  const text = "Pour 2 mL into blue token and apply to the wound" + points;
  for (const role of [AdviceArgumentRole.Time, AdviceArgumentRole.Object, AdviceArgumentRole.Container]) {
    const options: ParseOptions = { instructionConceptMap: { "blue token": { code: "clinic-token", display: "Blue token", role } } };
    for (const value of fresh(text, options)) {
      if (role === AdviceArgumentRole.Container) {
        expect(due(value).map(e => e.time)).toEqual([mon, fri]);
        expect(calculateTotalUnits({ dosage: value, ...week })).toMatchObject({ totalUnits: 4, unit: "mL" });
      } else {
        expect(due(value).some(e => e.administration.amounts?.length)).toBe(false);
        expect(() => calculateTotalUnits({ dosage: value, ...week })).toThrowError(expect.objectContaining({ code: "missing-dose" }));
      }
    }
  }
});

it("keeps an independently stated 3 g at noon even after an unrelated or conflicting preparation", () => {
  for (const destination of ["waste", "left eye"]) for (const value of fresh(
    "Pour 2 mL into " + destination + " and apply 3 g to the wound at 12:00 daily")) {
    const events = due(value);
    expect(events).toHaveLength(7);
    for (const e of events) {
      expect(e.time.slice(11,16)).toBe("12:00");
      expect(e.administration.amounts?.[0].quantity).toMatchObject({ value: 3, unit: "g" });
    }
    expect(calculateTotalUnits({ dosage: value, ...week })).toMatchObject({ totalUnits: 21, unit: "g" });
  }
});

it("requires the authored Thai choice; the selected time and itch indication stay on that branch", () => {
  for (const value of fresh(unit.replace("และเวลา", "หรือเวลา") + " เมื่อมีอาการคัน", { locale: "th" })) {
    expect(() => due(value)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    const rows = importCanonicalCourse(value).stages.flatMap(s => s.administrations);
    expect(rows.map(r => r.choice?.branchId).filter(Boolean)).toHaveLength(2);
    const actual: string[] = [];
    for (const row of rows) {
      const c = row.choice!;
      const events = due(value, { [c.groupId]: c.branchId });
      expect(events).toHaveLength(1);
      expect(events[0].asNeeded).toBe(true);
      expect(events[0].administration.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
      actual.push(events[0].time);
    }
    expect(actual).toEqual([mon, fri]);
  }
});

it("keeps the real exterior capsule without donating a topical weekday to it", () => {
  for (const value of fresh(palm + "apply to the wound" + points + ". Take 2 capsules at noon.")) {
    const events = due(value);
    expect(events.filter(e => e.administration.amounts?.[0].quantity?.unit === "mL").map(e => e.time)).toEqual([mon, fri]);
    const oral = events.filter(e => e.time.slice(11,16) === "12:00");
    expect(oral).toHaveLength(7);
    for (const e of oral) expect(e.administration.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "cap" });
    expect(() => calculateTotalUnits({ dosage: value, ...week })).toThrowError(expect.objectContaining({ code: "incompatible-dose-units" }));
  }
});


it.each(["sync", "async"])("resolves only the patient Site of each calendar application using the same original request (%s)", async kind => {
  const text = "Pour 2 mL into a cup and apply to the wound" + points;
  const requests: SiteCodeLookupRequest[] = [];
  const source = (r: SiteCodeLookupRequest) => {
    requests.push(r);
    return { text: r.text, coding: { code: "clinic-wound", system: "urn:clinic" } };
  };
  const result = kind === "sync" ? parseSig(text, { siteCodeResolvers: source }) :
    await parseSigAsync(text, { siteCodeResolvers: async r => source(r) });
  expect(requests.map(r => [r.text, r.range?.start, r.range?.end])).toEqual([["wound", 38, 43], ["wound", 38, 43]]);
  expect(requests[0]).toBe(requests[1]);
  for (const original of [result.meta.canonical.course, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhirNext)]) {
    const value = JSON.parse(JSON.stringify(original));
    const events = due(value);
    expect(events.map(e => e.time)).toEqual([mon, fri]);
    for (const event of events) {
      const administration = event.administration;
      expect(administration.target?.coding).toContainEqual(expect.objectContaining({ code: "clinic-wound", system: "urn:clinic" }));
      expect(administration.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
    }
    for (const stage of importCanonicalCourse(value).stages) for (const administration of stage.administrations)
      expect(administration.syntax?.instructionGraph?.actions[0].args.some(a => a.role === "destination" &&
        a.text === "a cup" && !a.coding)).toBe(true);
  }
});
