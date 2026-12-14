import { describe, expect, it } from "vitest";
import {
  areDosagesEquivalent, compareDosages, combineMultilingualDosages, importCanonicalCourse, parseSig, toFhirR5Dosages, toDosageDetails, setDosageCondition, AdviceArgumentRole, FhirPeriodUnit, EventTiming,
  type DosageComparisonInput, type CanonicalAdministration, type CanonicalCourse, type FhirDosage, type FhirR6DosageInstruction
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const dose = (value = 1, unit = "tab"): FhirDosage => ({
  doseAndRate: [{ doseQuantity: { value, unit } }],
  timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } }
});
function expectResult(left: DosageComparisonInput, right: DosageComparisonInput,
  status: "equivalent" | "different" | "indeterminate") {
  const a = JSON.stringify(left), b = JSON.stringify(right);
  const result = compareDosages(left, right);
  expect(result.status, JSON.stringify(result.differences)).toBe(status);
  expect(areDosagesEquivalent(left, right)).toBe(status === "equivalent");
  expect(JSON.stringify(left)).toBe(a);
  expect(JSON.stringify(right)).toBe(b);
}

describe("public dosage comparison", () => {
  it("compares one real dosage across native, parsed, strict R5 and fresh R6", () => {
    const parsed = parseSig("Take 1 tablet twice daily");
    for (const other of [parsed.meta.canonical.course!, parsed.items[0], fresh(parsed.fhir),
      fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)])
      expectResult(parsed, other, "equivalent");
  });

  it("keeps the outer observation context independent of a shared R6 predicate", () => {
    const row = dose();
    setDosageCondition(row, { kind: "all", conditions: [
      { kind: "measurement", name: "sbp", operation: "lt", value: 90, unit: "mmHg", text: "SBP < 90 mmHg" }
    ] });
    const original = fresh(toDosageDetails([row]));
    const qualified = (text: string) => {
      const result = fresh(original);
      result.step![0].component![0].condition![0].text = text;
      return result;
    };
    const standing = qualified("SBP < 90 mmHg while standing"), seated = qualified("SBP < 90 mmHg while seated");
    expectResult(original, qualified("SBP < 90 mmHg"), "equivalent");
    expectResult(standing, fresh(standing), "equivalent");
    expectResult(standing, seated, "indeterminate");
    expectResult(seated, original, "indeterminate");
    expect(compareDosages(standing, seated, { policy: { unknownContent: "exact" } }).status).toBe("different");
    expect(combineMultilingualDosages({ en: standing, th: seated }).ok).toBe(false);
  });

  it("retains changed amounts and sites as clinical differences", () => {
    expectResult(dose(1), dose(2), "different");
    expectResult(parseSig("Instill 1 drop in the left eye daily"), parseSig("Instill 1 drop in the right eye daily"), "different");
  });

  it("distinguishes a bilateral total from a per-target quantity", () => {
    const each = parseSig("Instill 1 drop in each eye daily").meta.canonical.course!;
    const total = fresh(each);
    total.stages[0].administrations[0].doseAllocation = "total";
    expectResult(each, total, "different");
    expect(each.stages[0].administrations[0].targetCount).toBe(2);
  });

  it("uses registered mass conversion without changing authored quantities", () => {
    expectResult(dose(1, "g"), dose(1000, "mg"), "equivalent");
    expect(compareDosages(dose(1, "g"), dose(1000, "mg"), { mode: "custom", policy: { units: "exact" } }).status).toBe("different");
    expectResult(dose(1, "g"), dose(999, "mg"), "different");
  });

  it("does not infer missing or unknown quantity units", () => {
    const missing: FhirDosage = { ...dose(), doseAndRate: [{ doseQuantity: { value: 1 } }] };
    expectResult(missing, fresh(missing), "indeterminate");
    expect(compareDosages(missing, fresh(missing), { mode: "custom", policy: { missingUnits: "exact" } }).status).toBe("equivalent");
    const unknown = dose(1, "unregistered scoop");
    expectResult(unknown, fresh(unknown), "indeterminate");
    expect(compareDosages(unknown, fresh(unknown), { mode: "custom", policy: { unknownUnits: "exact" } }).status).toBe("equivalent");
    const native = importCanonicalCourse(unknown);
    expectResult(native, native, "indeterminate");
    const foreign: FhirDosage = { ...dose(), doseAndRate: [{ doseQuantity: {
      value: 1, unit: "mg", system: "https://example.org/units", code: "opaque"
    } }] };
    expectResult(foreign, fresh(foreign), "indeterminate");
  });

  it("preserves operators, ranges and rate denominators", () => {
    const minimum: FhirDosage = { ...dose(), doseAndRate: [{ doseQuantity: { value: 1, unit: "mg", comparator: ">=" } }] };
    expectResult(minimum, { ...dose(), doseAndRate: [{ doseQuantity: { value: 1, unit: "mg", comparator: "<=" } }] }, "different");
    const range: FhirDosage = { ...dose(), doseAndRate: [{ doseRange: { low: { value: 1, unit: "mg" }, high: { value: 2, unit: "mg" } } }] };
    expectResult(range, { ...dose(), doseAndRate: [{ doseRange: { low: { value: 1, unit: "mg" }, high: { value: 3, unit: "mg" } } }] }, "different");
    const rate = (denominator: number): FhirDosage => ({ doseAndRate: [{ rateRatio: {
      numerator: { value: 10, unit: "mg" }, denominator: { value: denominator, unit: "h" }
    } }] });
    expectResult(rate(1), rate(2), "different");
  });

  it("compares eligible event sets without reordering caller arrays", () => {
    const first: FhirDosage = { ...dose(), timing: { event: ["2027-01-01T09:00:00Z", "2027-01-02T09:00:00Z"],
      repeat: { timeOfDay: ["09:00:00", "17:00:00"], dayOfWeek: ["mon", "thu"] } } };
    const second: FhirDosage = { ...dose(), timing: { event: ["2027-01-02T09:00:00Z", "2027-01-01T09:00:00Z"],
      repeat: { timeOfDay: ["17:00:00", "09:00:00"], dayOfWeek: ["thu", "mon"] } } };
    expectResult(first, second, "equivalent");
    expect(compareDosages(first, second, { policy: { ordering: "preserve" } }).status).toBe("different");
  });

  it("preserves authored phase order and date bounds", () => {
    const phased: FhirR6DosageInstruction = { step: [{ component: [dose(1)] }, { component: [dose(2)] }] };
    const reversed = fresh(phased); reversed.step!.reverse();
    expectResult(phased, reversed, "different");
    const before: FhirDosage = { ...dose(), timing: { repeat: { boundsPeriod: { start: "2027-01-01", end: "2027-01-07" } } } };
    const after = fresh(before); after.timing!.repeat!.boundsPeriod!.end = "2027-01-08";
    expectResult(before, after, "different");
  });

  it("keeps PRN and maximum-dose meaning", () => {
    expectResult(dose(), { ...dose(), asNeeded: true }, "different");
    expectResult({ ...dose(), maxDosePerAdministration: { value: 1, unit: "tab" } },
      { ...dose(), maxDosePerAdministration: { value: 2, unit: "tab" } }, "different");
    expectResult(parseSig("Take 1 tablet if systolic blood pressure is over 160"),
      parseSig("Take 1 tablet if systolic blood pressure is over 180"), "different");
  });

  it("retains opaque clinical extensions under an explicit policy", () => {
    const unknown: FhirDosage = { ...dose(), modifierExtension: [{ url: "https://example.org/conditional-dose", valueString: "protocol-A" }] };
    expectResult(unknown, fresh(unknown), "indeterminate");
    expect(compareDosages(unknown, fresh(unknown), { mode: "custom", policy: { unknownContent: "exact" } }).status).toBe("equivalent");
    const changed = fresh(unknown); changed.modifierExtension![0].valueString = "protocol-B";
    expect(compareDosages(unknown, changed, { mode: "custom", policy: { unknownContent: "exact" } }).status).toBe("different");
    expect(compareDosages(unknown, changed, { mode: "custom", policy: { unknownContent: "ignore" } }).status).toBe("equivalent");
    const nested: FhirDosage = { ...dose(), doseAndRate: [{ doseQuantity: { value: 1, unit: "tab",
      extension: [{ url: "https://example.org/quantity-policy", valueCode: "A" }] } }] };
    expectResult(nested, fresh(nested), "indeterminate");
  });

  it("compares independently authored registered multilingual dosages", () => {
    expectResult(parseSig("1 tab po bid", { locale: "en" }),
      parseSig("รับประทานครั้งละ 1 เม็ด วันละ 2 ครั้ง", { locale: "th" }), "equivalent");
  });

  it("requires established pairing for opaque patient wording", () => {
    const left = { ...dose(), patientInstruction: "Use the blue cup" };
    const right = { ...dose(), patientInstruction: "ใช้แก้วสีฟ้า" };
    expectResult(left, right, "indeterminate");
    const pairing = { primaryLocale: "en", otherLocale: "th", pairedText: ["stages[0].administrations[0].patientInstruction"] };
    expect(compareDosages(left, right, pairing).status).toBe("equivalent");
    expect(areDosagesEquivalent(left, right, pairing)).toBe(true);
    expect(compareDosages(left, right, { mode: "custom", policy: { narrative: "ignore" } }).status).toBe("equivalent");
  });

  it("reuses the whole-stock Thai PRN state-lead proof without discarding qualifiers", () => {
    const indication = (text: string): FhirDosage => ({ ...dose(), asNeeded: true,
      asNeededFor: [{ text, coding: [{ system: "http://snomed.info/sct", code: "422587007" }] }] });
    const english = indication("nausea"), thai = indication("มีอาการคลื่นไส้");
    expectResult(english, thai, "equivalent");
    expect(combineMultilingualDosages({ en: english, th: thai }).ok).toBe(true);
    expectResult(english, indication("nausea while resting"), "different");
    const qualified = indication("nausea while resting");
    qualified.asNeededFor![0].coding![0].display = "nausea while resting";
    expectResult(qualified, indication("มีอาการคลื่นไส้"), "different");
  });

  it("selects saved dosage data for Structural rather than parse diagnostics", () => {
    const parsed = parseSig("Take 1 tablet daily");
    expect(compareDosages(parsed, parsed.fhirNext, { mode: "structural" }).status).toBe("equivalent");
    const left = { ...dose(), text: "Take one tablet", id: "first" };
    const right = { ...dose(), text: "One tablet", id: "second" };
    expect(compareDosages(left, right, { mode: "structural" }).status).toBe("different");
    expectResult(left, right, "equivalent");
    expect(compareDosages(left, right, { mode: "custom", policy: { narrative: "preserve" } }).status).toBe("different");
    expect(compareDosages({ ...dose(), id: "first" }, { ...dose(), id: "second" },
      { mode: "custom", policy: { generatedIds: "preserve" } }).status).toBe("different");
  });

  it("matches the legacy scoped IDs, absence and event multiset policy", () => {
    const first: FhirDosage = { ...dose(), id: "a", additionalInstruction: [], patientInstruction: undefined,
      doseAndRate: [{ id: "dose-a", doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { dayOfWeek: ["mon", "thu", "mon"], timeOfDay: ["09:00:00", "17:00:00"] } } };
    const second: FhirDosage = { ...dose(), id: "b",
      doseAndRate: [{ id: "dose-b", doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { dayOfWeek: ["thu", "mon", "mon"], timeOfDay: ["17:00:00", "09:00:00"] } } };
    const snapshot = [JSON.stringify(first), JSON.stringify(second)];
    expect(compareDosages(first, second, { mode: "permissive" }).status).toBe("equivalent");
    second.timing!.repeat!.dayOfWeek = ["thu", "mon"];
    expect(compareDosages(first, second, { mode: "permissive" }).status).toBe("different");
    second.timing!.repeat!.dayOfWeek = ["thu", "mon", "mon"];
    expect([JSON.stringify(first), JSON.stringify(second)]).toEqual(snapshot);
  });

  it("keeps nested IDs, null, row order and meaningful values in the legacy mode", () => {
    const original: FhirDosage = { ...dose(), doseAndRate: [{ doseQuantity: { id: "quantity-a", value: 1, unit: "tab" } }] };
    const different = fresh(original); different.doseAndRate![0].doseQuantity!.id = "quantity-b";
    expect(compareDosages(original, different, { mode: "permissive" }).status).toBe("different");
    const primitive: FhirDosage = { ...dose(), _text: { id: "a" } };
    expect(compareDosages(primitive, { ...dose(), _text: { id: "b" } }, { mode: "permissive" }).status).toBe("different");
    expect(compareDosages({ ...dose(), text: null } as unknown as FhirDosage, dose(), { mode: "permissive" }).status).toBe("different");
    expect(compareDosages({ ...dose(), text: undefined }, { ...dose(), text: "Take one" }, { mode: "permissive" }).status).toBe("different");
    expect(compareDosages([dose(1), dose(2)], [dose(2), dose(1)], { mode: "permissive" }).status).toBe("different");
  });

  it("scopes legacy ID exclusions to supplied rows and direct dose entries", () => {
    const supplied: FhirDosage = { ...dose(), id: "row-a",
      doseAndRate: [{ id: "direct-a", doseQuantity: { value: 1, unit: "tab" } }],
      extension: [{ url: "https://example.org/retained-dosage", valueDosage: {
        id: "nested-row", doseAndRate: [{ id: "nested-a", doseQuantity: { value: 1, unit: "tab" } }]
      } }] };
    const direct = fresh(supplied);
    direct.id = "row-b"; direct.doseAndRate![0].id = "direct-b";
    expect(compareDosages(supplied, direct, { mode: "permissive" }).status).toBe("equivalent");
    expect(areDosagesEquivalent(supplied, direct, { mode: "permissive" })).toBe(true);
    const nested = fresh(direct);
    nested.extension![0].valueDosage!.doseAndRate![0].id = "nested-b";
    expect(compareDosages(supplied, nested, { mode: "permissive" }).status).toBe("different");
    expect(areDosagesEquivalent(supplied, nested, { mode: "permissive" })).toBe(false);
  });

  it("scopes temporal multisets to supplied wire timing rather than opaque nested dosages", () => {
    const supplied: FhirDosage = { ...dose(),
      timing: { event: ["2026-12-01T09:00:00Z", "2026-12-02T09:00:00Z"],
        repeat: { when: [EventTiming.Morning, EventTiming.Evening] } },
      extension: [{ url: "https://example.org/retained-dosage", valueDosage: {
        timing: { repeat: { when: [EventTiming.Morning, EventTiming.Evening] } }
      } }] };
    const direct = fresh(supplied);
    direct.timing!.event!.reverse();
    direct.timing!.repeat!.when!.reverse();
    const snapshot = [JSON.stringify(supplied), JSON.stringify(direct)];
    expect(compareDosages(supplied, direct, { mode: "permissive" }).status).toBe("equivalent");
    expect(areDosagesEquivalent(supplied, direct, { mode: "permissive" })).toBe(true);
    expect(compareDosages(supplied, direct, { mode: "structural" }).status).toBe("different");
    const nested = fresh(direct);
    nested.extension![0].valueDosage!.timing!.repeat!.when!.reverse();
    const result = compareDosages(supplied, nested, { mode: "permissive" });
    expect(result.status).toBe("different");
    expect(result.differences[0].path).toBe("extension[0].valueDosage.timing.repeat.when[0]");
    expect(areDosagesEquivalent(supplied, nested, { mode: "permissive" })).toBe(false);
    expect([JSON.stringify(supplied), JSON.stringify(direct)]).toEqual(snapshot);
    const r6: FhirR6DosageInstruction = { step: [{ component: [
      { timing: { repeat: { when: [EventTiming.Morning, EventTiming.Evening] } } }
    ] }] };
    const r6Reordered = fresh(r6);
    r6Reordered.step![0].component[0].timing!.repeat!.when!.reverse();
    expect(compareDosages(r6, r6Reordered, { mode: "permissive" }).status).toBe("equivalent");
    expect(areDosagesEquivalent(r6, r6Reordered, { mode: "permissive" })).toBe(true);
  });

  it("preserves temporal multisets at actual native scheduling owners", () => {
    const member: CanonicalAdministration = { kind: "administration",
      amounts: [{ quantity: { value: 1, unit: "tab" } }],
      schedule: { explicitEvents: ["2026-12-01T09:00:00Z", "2026-12-02T09:00:00Z"],
        recurrence: { clocks: ["09:00:00", "17:00:00"], dayOfWeek: ["mon", "mon", "thu"],
          anchors: [EventTiming.Morning, EventTiming.Evening], monthDays: [1, 15] } } };
    const reordered = fresh(member);
    reordered.schedule!.explicitEvents!.reverse();
    reordered.schedule!.recurrence!.clocks!.reverse();
    reordered.schedule!.recurrence!.dayOfWeek!.reverse();
    reordered.schedule!.recurrence!.anchors!.reverse();
    reordered.schedule!.recurrence!.monthDays!.reverse();
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [member] }] };
    const changedCourse: CanonicalCourse = { kind: "course", stages: [{ administrations: [reordered] }] };
    for (const [left, right] of [[member, reordered], [[member], [reordered]], [course, changedCourse]] as
        [DosageComparisonInput, DosageComparisonInput][]) {
      const before = [JSON.stringify(left), JSON.stringify(right)];
      expect(compareDosages(left, right, { mode: "permissive" }).status).toBe("equivalent");
      expect(areDosagesEquivalent(left, right, { mode: "permissive" })).toBe(true);
      expect(compareDosages(left, right, { mode: "structural" }).status).toBe("different");
      expect([JSON.stringify(left), JSON.stringify(right)]).toEqual(before);
    }
    reordered.schedule!.recurrence!.dayOfWeek = ["thu", "mon"];
    expect(compareDosages(member, reordered, { mode: "permissive" }).status).toBe("different");
    expect(areDosagesEquivalent(member, reordered, { mode: "permissive" })).toBe(false);
  });

  it("reports unmatched parallel order as indeterminate unless positional order is required", () => {
    const one: CanonicalAdministration = { kind: "administration", amounts: [{ quantity: { value: 1, unit: "mg" } }] };
    const two: CanonicalAdministration = { kind: "administration", amounts: [{ quantity: { value: 2, unit: "mg" } }] };
    expectResult([one, two], [two, one], "indeterminate");
    expect(compareDosages([one, two], [two, one], { policy: { ordering: "preserve" } }).status).toBe("different");
    expect(areDosagesEquivalent([one, two], [two, one], { policy: { ordering: "preserve" } })).toBe(false);
  });

  it("compares nested choice membership without conflating a concurrent member", () => {
    const left = importCanonicalCourse([dose(1), dose(2)]);
    left.stages[0].administrations.forEach((member, index) => {
      member.choice = { groupId: "regimen", branchId: "active",
        nested: { groupId: "event", branchId: String(index) } };
    });
    const renamed = fresh(left), concurrent = fresh(left), collapsed = fresh(left);
    renamed.stages[0].administrations.forEach((member, index) => {
      member.choice = { groupId: "renamed-regimen", branchId: "selected",
        nested: { groupId: "renamed-event", branchId: "option-" + index } };
    });
    delete concurrent.stages[0].administrations[1].choice!.nested;
    collapsed.stages[0].administrations[1].choice!.nested!.branchId = "0";
    const options = { policy: { ordering: "preserve" as const } };
    expect(compareDosages(left, renamed, options).status).toBe("equivalent");
    expect(compareDosages(left, concurrent, options).status).toBe("different");
    expect(compareDosages(left, collapsed, options).status).toBe("different");
  });

  it("retains independent choice and predecessor bindings while ignoring generated names", () => {
    const left = importCanonicalCourse([dose(1), dose(2)]);
    left.stages[0].administrations.forEach((member, index) => {
      member.sourceMember = index;
      member.choice = { groupId: "option-a", branchId: String(index) };
    });
    const renamed = fresh(left);
    renamed.stages[0].administrations.forEach((member, index) => {
      member.sourceMember = index + 10;
      member.choice = { groupId: "option-b", branchId: "branch-" + index };
    });
    expect(compareDosages(left, renamed, { policy: { ordering: "preserve" } }).status).toBe("equivalent");
    renamed.stages[0].administrations[1].choice!.groupId = "independent-choice";
    expect(compareDosages(left, renamed, { policy: { ordering: "preserve" } }).status).toBe("different");
    const phased = importCanonicalCourse({ step: [{ component: [dose(1)] }, { component: [dose(2)] }] });
    phased.stages[0].administrations[0].sourceMember = 0;
    phased.stages[1].administrations[0].sourceMember = 1;
    phased.stages[1].administrations[0].phasePredecessors = [0];
    const changed = fresh(phased); changed.stages[1].administrations[0].phasePredecessors = [];
    expectResult(phased, changed, "different");
  });

  it("uses caller anchor identity without guessing a treatment date", () => {
    const left = importCanonicalCourse(dose()), right = importCanonicalCourse(dose());
    left.stages[0].start = { anchor: "unresolved", description: "the relevant session", displacement: { value: 1, unit: "d" } };
    right.stages[0].start = { anchor: "unresolved", description: "ครั้งที่เกี่ยวข้อง", displacement: { value: 1, unit: "d" } };
    expectResult(left, right, "indeterminate");
    expect(compareDosages(left, right, { resolveAnchor: () => "session-123" }).status).toBe("equivalent");
    expect(areDosagesEquivalent(left, right, { resolveAnchor: () => "session-123" })).toBe(true);
    expect(compareDosages(left, right, { resolveAnchor: (_, side) => side }).status).toBe("different");
    right.stages[0].start.displacement!.value = 2;
    expect(compareDosages(left, right, { resolveAnchor: () => "session-123" }).status).toBe("different");
  });

  it("retains counted procedural conditions, composite operators and condition timing", () => {
    const parsed = parseSig("Take 1 tablet daily. If you miss 2 doses, consult a doctor.");
    expectResult(parsed, fresh(parsed.fhirNext), "equivalent");
    const native = fresh(parsed.meta.canonical.course!);
    const graph = native.stages[0].administrations[0].syntax!.instructionGraph!;
    const relation = graph.relations!.find(item => item.kind === "if")!;
    expect(relation.condition).toMatchObject({ conceptId: "missed-medication-dose", quantity: { value: 2, unit: "dose" } });
    relation.condition = { operator: "all", operands: [relation.condition!] };
    relation.conditionTiming = { role: "time", text: "usual time", conceptId: "usual-regimen-time" };
    const same = fresh(native);
    expectResult(native, same, "equivalent");
    const guard = same.stages[0].administrations[0].syntax!.instructionGraph!.relations!.find(item => item.kind === "if")!;
    if (!guard.condition || !("operator" in guard.condition)) throw Error("Expected a composite condition");
    guard.condition.operator = "any";
    expectResult(native, same, "different");
    guard.condition.operator = "all";
    guard.conditionTiming = { role: "time", text: "immediately", conceptId: "immediacy" };
    expectResult(native, same, "different");
  });

  it("retains explicit unknown recurrence values without hiding an independent known difference", () => {
    const known = importCanonicalCourse(dose()), unknown = fresh(known);
    const recurrence = unknown.stages[0].administrations[0].schedule!.recurrence!;
    recurrence.frequency = undefined; recurrence.frequencyUnresolved = true;
    expectResult(known, unknown, "indeterminate");
    const changedDose = importCanonicalCourse(dose(2));
    expectResult(changedDose, unknown, "different");
    recurrence.frequency = 1; recurrence.frequencyUnresolved = undefined;
    recurrence.countUnresolved = true;
    known.stages[0].administrations[0].schedule!.recurrence!.count = 3;
    expectResult(known, unknown, "indeterminate");
    expectResult(unknown, unknown, "indeterminate");
  });

  it("does not claim clinical equivalence from ambiguous text-only input", () => {
    expectResult({ text: "as directed" }, { text: "as directed" }, "indeterminate");
    expectResult({}, {}, "indeterminate");
  });
});

describe("PR15 comparator retained meaning", () => {
  it("lets a later aligned dose difference take precedence over unpaired advice", () => {
    const course = (second: number, instruction: string): FhirR6DosageInstruction => ({ step: [
      { component: [{ ...dose(1, "mg"), patientInstruction: instruction }] },
      { component: [dose(second, "mg")] }
    ] });
    const left = course(2, "Use the blue cup"), right = course(3, "Use the green cup");
    const before = [JSON.stringify(left), JSON.stringify(right)];
    for (const [a, b] of [[left, right], [importCanonicalCourse(left), importCanonicalCourse(right)]] as
        [DosageComparisonInput, DosageComparisonInput][]) {
      const result = compareDosages(a, b);
      expect(result.status).toBe("different");
      expect(result.differences).toEqual(expect.arrayContaining([
        expect.objectContaining({ path: "stages[0].administrations[0].patientInstruction", reason: "unpaired-text" }),
        expect.objectContaining({ path: "stages[1].administrations[0].amounts", reason: "different-meaning" })
      ]));
      expect(areDosagesEquivalent(a, b)).toBe(false);
    }
    const unresolved = course(2, "Use the green cup");
    expectResult(left, unresolved, "indeterminate");
    expectResult(left, fresh(left), "equivalent");
    expect(combineMultilingualDosages({ en: left, th: right })).toMatchObject({
      ok: false, conflicts: [
        { path: "stages[0].administrations[0].patientInstruction", reason: "unpaired-text" }
      ]
    });
    expect([JSON.stringify(left), JSON.stringify(right)]).toEqual(before);
  });

  it("preserves whole-field clock null while normalizing only companion slots", () => {
    const absent = dose();
    const literal: FhirDosage = { ...dose(), timing: { repeat: {
      ...dose().timing!.repeat, timeOfDay: null, _timeOfDay: []
    } } } as unknown as FhirDosage;
    const snapshot = JSON.stringify(literal);
    for (const [left, right] of [[literal, absent], [absent, literal]]) {
      const result = compareDosages(left, right, { mode: "permissive" });
      expect(result.status).toBe("different");
      expect(result.differences[0].path).toBe("timing.repeat.timeOfDay");
      expect(areDosagesEquivalent(left, right, { mode: "permissive" })).toBe(false);
    }
    expect(compareDosages(literal, fresh(literal), { mode: "permissive" }).status).toBe("equivalent");
    const literalCompanion = { ...dose(), timing: { repeat: {
      ...dose().timing!.repeat, timeOfDay: [], _timeOfDay: null
    } } } as unknown as FhirDosage;
    const emptyCompanion: FhirDosage = { ...dose(), timing: { repeat: {
      ...dose().timing!.repeat, timeOfDay: [], _timeOfDay: []
    } } };
    expect(compareDosages(literalCompanion, emptyCompanion, { mode: "permissive" }).status).toBe("different");
    expect(areDosagesEquivalent(literalCompanion, emptyCompanion, { mode: "permissive" })).toBe(false);
    expect(JSON.stringify(literal)).toBe(snapshot);
  });

  it("keeps primitive clock annotations paired while Permissive reorders clock items", () => {
    const annotation = { extension: [{ url: "https://example.org/clock-note", valueString: "before breakfast" }] };
    const left: FhirDosage = { ...dose(), timing: { repeat: {
      timeOfDay: ["09:00:00", "17:00:00"], _timeOfDay: [annotation, null]
    } } };
    const moved = fresh(left);
    moved.timing!.repeat!.timeOfDay!.reverse();
    const paired = fresh(moved);
    paired.timing!.repeat!._timeOfDay!.reverse();
    const snapshot = [JSON.stringify(left), JSON.stringify(moved), JSON.stringify(paired)];
    for (const [right, expected] of [[moved, "different"], [paired, "equivalent"]] as const) {
      expect(compareDosages(left, right, { mode: "permissive" }).status).toBe(expected);
      expect(areDosagesEquivalent(left, right, { mode: "permissive" })).toBe(expected === "equivalent");
    }
    expect(compareDosages(left, paired, { mode: "structural" }).status).toBe("different");
    const missing = fresh(left);
    missing.timing!.repeat!._timeOfDay!.pop();
    expect(compareDosages(left, missing, { mode: "permissive" }).status).toBe("equivalent");
    expect(areDosagesEquivalent(left, missing, { mode: "permissive" })).toBe(true);
    const plain = fresh(left), nullCompanions = fresh(left);
    delete plain.timing!.repeat!._timeOfDay;
    nullCompanions.timing!.repeat!._timeOfDay = [null, null];
    expect(compareDosages(plain, nullCompanions, { mode: "permissive" }).status).toBe("equivalent");
    const opaque: FhirDosage = { ...dose(), extension: [{
      url: "https://example.org/retained-dosage", valueDosage: left
    }] };
    const opaqueReordered: FhirDosage = { ...dose(), extension: [{
      url: "https://example.org/retained-dosage", valueDosage: paired
    }] };
    expect(compareDosages(opaque, opaqueReordered, { mode: "permissive" }).status).toBe("different");
    expect(areDosagesEquivalent(opaque, opaqueReordered, { mode: "permissive" })).toBe(false);
    expect([JSON.stringify(left), JSON.stringify(moved), JSON.stringify(paired)]).toEqual(snapshot);
  });
});

describe("FULL621331 independent dosage agreement", () => {
  const asInput = (row: FhirDosage, form: string): DosageComparisonInput =>
    form === "native" ? importCanonicalCourse(row) : form === "r6" ? fresh(toDosageDetails([row])) : fresh(row);
  const reason = (text?: string): FhirDosage => ({
    ...dose(), asNeeded: true,
    asNeededFor: [{ ...(text ? { text } : {}),
      coding: [{ system: "http://snomed.info/sct", code: "418363000:363698007=82169009" }] }]
  });
  it.each(["native", "r5", "r6"])("retains typed PRN site restrictions in %s agreement", form => {
    const restricted = asInput(reason("itching at left knee where there is rash"), form);
    const unrestricted = asInput(reason("itching at left knee"), form);
    expectResult(restricted, unrestricted, "different");
    expect(combineMultilingualDosages({ en: restricted, th: unrestricted }).ok).toBe(false);
    expectResult(unrestricted, asInput(reason(), form), "equivalent");
    expect(combineMultilingualDosages({ en: unrestricted, th: asInput(reason(), form) }).ok).toBe(true);
  });
  const conditional = (aspect: "persists" | "worsens"): FhirDosage => {
    const row = dose();
    const text = "pain " + aspect;
    const finding = { system: "http://snomed.info/sct", code: "22253000", display: "Pain" };
    setDosageCondition(row, { kind: "state", name: "pain", text, expected: true, finding,
      wording: { role: AdviceArgumentRole.Condition, text, normalized: "Pain", aspect, coding: finding } });
    return row;
  };
  it.each(["native", "r5", "r6"])("retains administration predicate aspect in %s agreement", form => {
    const persists = asInput(conditional("persists"), form);
    const worsens = asInput(conditional("worsens"), form);
    expect(importCanonicalCourse(persists).stages[0].administrations[0].predicate)
      .toMatchObject({ kind: "state", name: "pain", wording: { aspect: "persists" } });
    expect(importCanonicalCourse(worsens).stages[0].administrations[0].predicate)
      .toMatchObject({ kind: "state", name: "pain", wording: { aspect: "worsens" } });
    expectResult(persists, worsens, "different");
    expect(combineMultilingualDosages({ en: persists, th: worsens }).ok).toBe(false);
    const sameAspect = asInput(conditional("persists"), form);
    // The complete decoded predicate is known; unknown residuals keep their policy.
    expectResult(persists, sameAspect, "equivalent");
    expect(compareDosages(persists, sameAspect, { policy: { unknownContent: "exact" } }).status)
      .toBe("equivalent");
  });
});


describe("FULL621755 typed PRN anatomical qualifier agreement", () => {
  const reason = (text?: string): FhirDosage => ({ ...dose(), asNeeded: true,
    asNeededFor: [{ ...(text ? { text } : {}),
      coding: [{ system: "http://snomed.info/sct", code: "418363000:363698007=181469002" }] }] });
  const asInput = (row: FhirDosage, form: string): DosageComparisonInput =>
    form === "native" ? importCanonicalCourse(row) : form === "r6" ? fresh(toDosageDetails([row])) : fresh(row);
  it.each(["native", "r5", "r6"])("keeps independently typed Site targets distinct in %s", form => {
    const left = asInput(reason("itching on skin at left knee"), form);
    const right = asInput(reason("itching on skin at right knee"), form);
    expectResult(left, right, "different");
    expect(combineMultilingualDosages({ en: left, th: right }).ok).toBe(false);
    expectResult(left, asInput(reason("itching on skin at left knee"), form), "equivalent");
    expectResult(asInput(reason("itching on skin"), form), asInput(reason(), form), "equivalent");
  });
});


describe("recognized provisional Timing comparison", () => {
  const marker = "urn:ezmedicationinput:StructureDefinition:medication-provisional-timing";
  const row = (clock: string, value?: number, provisional = true): FhirDosage => ({
    ...(value === undefined ? {} : { doseAndRate: [{ doseQuantity: { value, unit: "tab" } }] }),
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: [clock] } },
    ...(provisional ? { modifierExtension: [{ url: marker, valueBoolean: true }] } : {})
  });
  const parallel = (members: FhirDosage[]): FhirR6DosageInstruction =>
    ({ step: [{ component: members }] });
  it("aligns recognized clock-owned members without promoting Timing to executable", () => {
    const a = parallel([row("08:00:00", 1), row("20:00:00", 2)]);
    const same = parallel([row("20:00:00", 2), row("08:00:00", 1)]);
    const different = parallel([row("20:00:00", 3), row("08:00:00", 1)]);
    for (const asInput of [(v: FhirR6DosageInstruction) => fresh(v), importCanonicalCourse]) {
      const left = asInput(a), right = asInput(same);
      const members = importCanonicalCourse(left).stages[0].administrations;
      expect(members).toHaveLength(2);
      for (const member of members) {
        expect(member.schedule).toBeUndefined();
        expect(member.provisionalSchedule?.recurrence?.clocks).toHaveLength(1);
      }
      expectResult(left, right, "equivalent");
      expectResult(left, asInput(different), "different");
    }
  });

  it("recognizes a supplied provisional Timing-only fact and preserves status differences", () => {
    const a = row("08:00:00"), same = row("08:00:00");
    const changed = row("20:00:00"), executable = row("08:00:00", undefined, false);
    for (const asInput of [(v: FhirDosage) => fresh(v), importCanonicalCourse]) {
      const left = asInput(a);
      const member = importCanonicalCourse(left).stages[0].administrations[0];
      expect(member.schedule).toBeUndefined();
      expect(member.provisionalSchedule?.recurrence?.period).toBe(1);
      expectResult(left, asInput(same), "equivalent");
      expectResult(left, asInput(changed), "different");
      expectResult(left, asInput(executable), "different");
    }
  });

  it("applies the existing temporal collection policy to actual provisional Timing ownership", () => {
    const member = (clocks: string[]): CanonicalAdministration => ({
      kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
      provisionalSchedule: { recurrence: { clocks, frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } }
    });
    const a = member(["08:00:00", "20:00:00"]), b = member(["20:00:00", "08:00:00"]);
    const before = [JSON.stringify(a), JSON.stringify(b)];
    expect(compareDosages(a, b, { mode: "permissive" }).status).toBe("equivalent");
    expect(compareDosages(a, b, { mode: "structural" }).status).toBe("different");
    expect(compareDosages(a, member(["08:00:00", "21:00:00"]), { mode: "permissive" }).status).toBe("different");
    expect([JSON.stringify(a), JSON.stringify(b)]).toEqual(before);
  });
});
