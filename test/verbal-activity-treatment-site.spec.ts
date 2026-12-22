import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

it("keeps the wound with Apply and the sole after-use instruction with Rinse", () => {
  const result = parseSig("Rinse with clean water after use and apply to the wound.", { locale: "en" });
  const clauses = result.meta.canonical.clauses;
  expect(clauses).toHaveLength(1);
  const [clause] = clauses;
  expect(clause.method).toMatchObject({ text: "Apply", coding: { code: "738991002" } });
  expect(clause.site).toMatchObject({ text: "wound", range: { start: 50, end: 55 } });
  expect(clause.schedule?.activityTiming).toBeUndefined();
  expect(clause.instructionGraph?.actions).toMatchObject([{
    predicate: { lemma: "rinse" },
    args: [
      { role: "substance", relation: "with", conceptId: "clean_water" },
      { role: "activity", relation: "after", conceptId: "use", span: { start: 29, end: 32 } }
    ]
  }]);
  for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Rinse with clean water after use and apply the medication to the wound.");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toBe("ล้างด้วยน้ำสะอาดหลังใช้ และทาบริเวณแผล.");
  }
});

it("keeps a shared temporal relation on two genuine Activity nouns", () => {
  const source = "Rinse after use and application.";
  const result = parseSig(source, { locale: "en" });
  const [clause] = result.meta.canonical.clauses;
  expect(clause.method).toBeUndefined();
  expect(clause.site).toBeUndefined();
  expect(clause.instructionGraph?.actions).toMatchObject([{
    predicate: { lemma: "rinse" },
    args: [{ role: "activity", text: "use and application", relation: "after" }]
  }]);
  for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(source);
  }
});

it("retains the second explicit after-use expression and the disjunction on Apply", () => {
  const result = parseSig("Rinse with clean water after use or apply to the wound after use.", { locale: "en" });
  const [clause] = result.meta.canonical.clauses;
  expect(clause.method).toMatchObject({ text: "Apply", coding: { code: "738991002" } });
  expect(clause.site?.text).toBe("wound");
  expect(clause.schedule?.activityTiming).toMatchObject([{ relation: "after", activity: { text: "use" } }]);
  expect(clause.instructionGraph?.actions[0].args[1]).toMatchObject({ role: "activity", relation: "after", conceptId: "use" });
  for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Rinse with clean water after use or apply the medication after use to the wound.");
  }
});

it.each([
  ["Wash the hands after use", "Wash hands after use", "ล้างมือหลังใช้"],
  ["Rinse the mouth after eating", "Rinse the mouth after eating", "ล้างปากหลังรับประทานอาหาร"]
])("keeps the application optional beside %s", (procedure, label, thai) => {
  const result = parseSig(procedure + " or apply to the face twice daily.", { locale: "en" });
  const start = "2026-01-01T00:00:00Z";
  const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 2 };
  for (const view of [result.meta.canonical.course!, result.fhir, result.fhirNext,
    toFhirR5Dosages(result.fhir, result.course), toFhirR5Dosages(result.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    const [local, application] = rows;
    expect(local.method).toBeUndefined();
    expect(local.schedule).toBeUndefined();
    expect(application.target?.text).toBe("face");
    expect(application.schedule?.recurrence?.frequency).toBe(2);
    const group = local.choice!.groupId;
    expect(application.choice?.groupId).toBe(group);
    expect(application.choice?.branchId).not.toBe(local.choice!.branchId);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Choose one: " + label + " or Apply the medication twice daily to the face.");
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
      .toContain(thai + " หรือ ทาบริเวณใบหน้า วันละ 2 ครั้ง");
    expect(() => nextDueDosesDetailed(dosage, query)).toThrow(/choose one branch/i);
    expect(() => calculateTotalUnits({ ...query, dosage, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
      .toThrow(/choose one branch/i);
    const due = (branch: string) => nextDueDosesDetailed(dosage, { ...query, alternativeChoices: { [group]: branch } });
    expect(due(local.choice!.branchId)).toEqual([]);
    expect(due(application.choice!.branchId).map(d => d.time.slice(11, 16))).toEqual(["08:00", "20:00"]);
  }
});

it("keeps both prohibitions and their local times under one signed disjunction", () => {
  const result = parseSig("Do not wash the hands after use or apply to the face twice daily.", { locale: "en" });
  const start = "2026-01-01T00:00:00Z";
  for (const view of [result.meta.canonical.course!, result.fhir, result.fhirNext,
    toFhirR5Dosages(result.fhir, result.course), toFhirR5Dosages(result.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].schedule).toBeUndefined();
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.connectorSpans).toMatchObject([{
      coordination: "disjunction", text: "or", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
    }]);
    expect(graph?.actions).toMatchObject([{
      predicate: { lemma: "wash" }, polarity: "negate",
      args: [{ role: "site", conceptId: "hands" }, { role: "activity", conceptId: "use", relation: "after" }]
    }, {
      predicate: { lemma: "apply" }, polarity: "negate", polaritySource: "shared",
      args: [{ role: "site", conceptId: "face" }, { role: "time", text: "twice daily" }]
    }]);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Do not wash the hands after use; do not apply to the face twice daily.");
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
      .toBe("ห้ามล้างมือหลังใช้; ห้ามทาไปยังใบหน้าวันละ 2 ครั้ง.");
    expect(nextDueDosesDetailed(dosage, { orderedAt: start, from: start, timeZone: "UTC", limit: 2 })).toEqual([]);
  }
});

it.each([
  ["and", "conjunction"],
  ["or", "disjunction"]
] as const)("retains an explicit %s between two locally timed prohibitions", (word, coordination) => {
  const source = "Do not wash the hands after use " + word + " do not apply to the face twice daily.";
  const result = parseSig(source, { locale: "en" });
  const start = "2026-01-01T00:00:00Z";
  for (const view of [result.meta.canonical.course!, result.fhir, result.fhirNext,
    toFhirR5Dosages(result.fhir, result.course), toFhirR5Dosages(result.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].schedule).toBeUndefined();
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.connectorSpans).toMatchObject([{
      coordination, text: word, actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
    }]);
    expect(graph?.actions).toMatchObject([{
      predicate: { lemma: "wash" }, polarity: "negate",
      args: [{ role: "site", conceptId: "hands" }, { role: "activity", conceptId: "use", relation: "after" }]
    }, {
      predicate: { lemma: "apply" }, polarity: "negate",
      args: [{ role: "site", conceptId: "face" }, { role: "time", text: "twice daily" }]
    }]);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe(word === "and"
        ? "Do not wash the hands after use. do not apply to the face twice daily."
        : "Do not wash the hands after use or do not apply to the face twice daily.");
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
      .toBe(word === "and"
        ? "ห้ามล้างมือหลังใช้. ห้ามทาไปยังใบหน้าวันละ 2 ครั้ง."
        : "ห้ามล้างมือหลังใช้ หรือ ห้ามทาไปยังใบหน้าวันละ 2 ครั้ง.");
    expect(nextDueDosesDetailed(dosage, { orderedAt: start, from: start, timeZone: "UTC", limit: 2 })).toEqual([]);
  }
});

it("keeps two separate procedure/application choices across a full stop", () => {
  const parsed = parseSig("Wash the hands after use or apply to the face twice daily. " +
    "Rinse the mouth after eating or apply to the arm once daily.", { locale: "en" });
  expect(parsed.meta.leftoverText).toBeUndefined();
  const start = "2026-01-01T00:00:00Z";
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course), toFhirR5Dosages(parsed.fhirNext)]) {
    const input = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(4);
    const [wash, face, rinse, arm] = rows;
    expect(wash.syntax?.instructionGraph?.actions).toMatchObject([{
      predicate: { lemma: "wash" }, args: [{ role: "site" }, { role: "activity", relation: "after", text: "use" }]
    }]);
    expect(rinse.syntax?.instructionGraph?.actions).toMatchObject([{
      predicate: { lemma: "rinse" }, args: [{ role: "site" }, { role: "activity", relation: "after", text: "eating" }]
    }]);
    expect(rows.flatMap(row => row.amounts ?? [])).toEqual([]);
    expect([wash.schedule, rinse.schedule]).toEqual([undefined, undefined]);
    expect([face.target?.text, face.schedule?.recurrence?.frequency]).toEqual(["face", 2]);
    expect([arm.target?.text, arm.schedule?.recurrence?.frequency]).toEqual(["arm", 1]);
    expect(wash.choice?.groupId).toBe(face.choice?.groupId);
    expect(rinse.choice?.groupId).toBe(arm.choice?.groupId);
    expect(wash.choice?.groupId).not.toBe(rinse.choice?.groupId);
    const due = (a: typeof wash, b: typeof rinse) => nextDueDosesDetailed(input, {
      orderedAt: start, from: start, timeZone: "UTC", limit: 1,
      alternativeChoices: { [a.choice!.groupId]: a.choice!.branchId, [b.choice!.groupId]: b.choice!.branchId }
    });
    expect(due(wash, rinse)).toEqual([]);
    expect(due(wash, arm)).toHaveLength(1);
    expect(due(face, rinse)).toHaveLength(1);
  }
});
