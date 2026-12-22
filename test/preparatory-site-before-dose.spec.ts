import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, getInstructionActionLocaleAdapter, importCanonicalCourse,
  nextDueDoses, parseSig, registerInstructionActionLocaleAdapter, toFhirR5Dosages
} from "../src";

it.each([
  ["Wash hands; instill 1 drop into the right eye each morning for 7 days", "right eye", "hands", 7, 1],
  ["Wash hands and dry thoroughly; instill 1 drop into the right eye every morning and at bedtime", "right eye", "hands", 14, 1],
  ["Wash hands and dry thoroughly; instill 1 drop into the right eye every morning and at bedtime for 5 days", "right eye", "hands", 10, 1],
  ["Wash hands, dry thoroughly and remove contact lenses; instill 2 drops into each eye every morning and at bedtime", "both eyes", "hands", 56, 2],
  ["ล้างมือ; หยอดตาซ้าย 1 หยด ทุกเช้า", "left eye", "มือ", 7, 1]
] as const)("keeps each handwashing step on its own action before the selected dose: %s", (source, eye, hands, count, dose) => {
  const parsed = parseSig(source);
  const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
    timeZone: "UTC", eventClock: { MORN: "08:00", HS: "22:00" } };
  const r6 = structuredClone(parsed.fhirNext);
  for (const input of [structuredClone(parsed.meta.canonical.course!), structuredClone(parsed.fhir),
    r6, structuredClone(toFhirR5Dosages(r6))]) {
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    const measured = members.filter(member => member.amounts?.length);
    expect(measured).toHaveLength(1);
    const member = measured[0];
    expect(member.method?.text).toBe("Instill");
    expect(member.target?.text).toBe(eye);
    expect(member.route?.text).toBe("ophthalmic");
    expect(member.amounts?.[0].quantity).toMatchObject({ value: dose, unit: "drop" });
    expect(member.schedule?.recurrence?.anchors).toEqual(count !== 7 ? ["MORN", "HS"] : ["MORN"]);
    const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
    expect(actions.map(action => action.predicate.lemma)).toEqual(
      count === 7 ? ["wash"] : count === 56 ? ["wash", "dry", "remove"] : ["wash", "dry"]
    );
    expect(actions[0]).toMatchObject({
      predicate: { lemma: "wash" },
      args: [{ role: "site", text: hands, coding: { code: "85562004" } }]
    });
    for (const action of actions) {
      expect(source.slice(action.span.start, action.span.end)).toBe(action.sourceText);
      expect(action.args.some(arg => arg.role === "amount")).toBe(false);
    }
    const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(preview.search(/\bwash\b/iu)).toBe(0);
    expect(preview.search(/\binstill\b/iu)).toBeGreaterThan(0);
    if (count !== 7) expect(actions[1]).toMatchObject({
      predicate: { lemma: "dry" }, args: [{ role: "manner", text: "thoroughly" }]
    });
    if (count === 56) expect(actions[2]).toMatchObject({
      predicate: { lemma: "remove" }, args: [{ role: "object", text: "contact lenses" }]
    });
    if (count === 10) expect(member.schedule?.recurrence?.courseLength?.value).toBe(5);
    if (source.endsWith("for 7 days")) expect(member.schedule?.recurrence?.courseLength?.value).toBe(7);
    expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
      "2027-01-04T08:00:00+00:00", count === 7 ? "2027-01-05T08:00:00+00:00" : "2027-01-04T22:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(count);
  }
});

it.each([
  ["Wash the arm and dry the skin, apply to the wound at bedtime.", undefined],
  ["Wash the arm in the morning and dry the skin, apply to the wound at bedtime.", ["MORN"]]
] as const)("keeps the application time on its own recipient in %s", (source, earlier) => {
  const parsed = parseSig(source);
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const steps = importCanonicalCourse(input).stages;
    expect(steps).toHaveLength(1);
    const members = steps[0].administrations;
    expect(members).toHaveLength(2);
    expect(members.map(m => [m.method?.text, m.target?.text, m.schedule?.recurrence?.anchors]))
      .toEqual([["Wash", "arm", earlier], ["Apply", "wound", ["HS"]]]);
    expect(members[0].syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(["wash", "dry"]);
  }
});

it("keeps hand preparation outside the eye-drop dose with a registered site provider", () => {
  const adapter = getInstructionActionLocaleAdapter("en");
  try {
    registerInstructionActionLocaleAdapter({
      ...adapter, bodySiteObject(features) { return adapter.bodySiteObject!(features); }
    });
    const parsed = parseSig("Wash hands, dry thoroughly and remove contact lenses; instill 2 drops into each eye every morning and at bedtime for 7 days");
    const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC" };
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const detached = JSON.parse(JSON.stringify(input));
      const stages = importCanonicalCourse(detached).stages;
      expect(stages).toHaveLength(1);
      expect(stages[0].administrations).toHaveLength(1);
      const member = stages[0].administrations[0];
      expect(member.target?.text).toBe("both eyes");
      expect(member.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(["wash", "dry", "remove"]);
      expect(nextDueDoses(detached, { ...query, limit: 16 })).toHaveLength(14);
      expect(calculateTotalUnits({ dosage: detached, ...query, durationValue: 10, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(56);
    }
  } finally {
    registerInstructionActionLocaleAdapter(adapter);
  }
});

it.each([
  ["ล้างมือและทำให้แห้งให้ทั่ว; หยอดตาซ้าย 1 หยด ทุกเช้า", "left eye", "ให้ทั่ว", "769407000", undefined],
  ["Wash hands and dry wardwise; instill 1 drop into the right eye each morning for 7 days",
    "right eye", "wardwise", "wardwise", { instructionConceptMap: {
      wardwise: { code: "wardwise", display: "Wardwise", role: "manner" }
    } }]
] as const)("keeps the original Manner on the preparation in %s", (text, target, manner, code, options) => {
  const parsed = parseSig(text, options), r6 = JSON.parse(JSON.stringify(parsed.fhirNext));
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, r6, toFhirR5Dosages(r6)]) {
    const stages = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages;
    const rows = stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const [dose] = rows;
    expect(dose.method?.text).toBe("Instill");
    expect(dose.target?.text).toBe(target);
    expect(dose.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
    const procedures = dose.syntax?.instructionGraph?.actions;
    expect(procedures?.map(action => action.predicate.lemma)).toEqual(["wash", "dry"]);
    expect(procedures?.[1].args).toMatchObject([{ role: "manner", text: manner, coding: { code } }]);
  }
});

it("keeps a preceding timed Site from becoming an untimed preparation operand", () => {
  const source = "Wash hands every morning, dry thoroughly and remove contact lenses; instill 2 drops into each eye at bedtime";
  const parsed = parseSig(source), r6 = JSON.parse(JSON.stringify(parsed.fhirNext));
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, r6, toFhirR5Dosages(r6)]) {
    const stages = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages;
    const measured = stages.flatMap(stage => stage.administrations).filter(member => member.amounts?.length);
    expect(measured).toHaveLength(1);
    expect(measured[0].target?.text).toBe("both eyes");
    expect(measured[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "drop" });
    expect(measured[0].schedule?.recurrence?.anchors).toEqual(["HS"]);
  }
});
