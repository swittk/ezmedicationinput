import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse, nextDueDoses,
  parseSig, parseSigAsync, projectCanonicalCourse, toFhirR5Dosages } from "../src";
import { parseClauseSign } from "../src/parser";

const query = { orderedAt: "2027-01-02T00:00:00Z", from: "2027-01-02T00:00:00Z", timeZone: "UTC",
  durationValue: 1, durationUnit: FhirPeriodUnit.Day, limit: 3 };
function views(p: ReturnType<typeof parseSig>) {
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  ["Take 1 tablet if fever and if nausea worsens", "fever and if nausea worsens",
    "fever and if nausea worsens", "มีไข้ และ คลื่นไส้มากขึ้น", undefined, "worsens"],
  ["Take 1 tablet if fever persists and if nausea worsens", "fever persists and if nausea worsens",
    "fever persists and if nausea worsens", "ยังมีไข้ และ คลื่นไส้มากขึ้น", "persists", "worsens"],
  ["Take 1 tablet if fever and nausea worsens", "fever and nausea worsens",
    "fever worsens and if nausea worsens", "ไข้มากขึ้น และ คลื่นไส้มากขึ้น", "worsens", "worsens"],
  ["กิน 1 เม็ด ถ้าเวียนศีรษะและถ้ายังมีไข้", "เวียนศีรษะและถ้ายังมีไข้",
    "dizziness and if fever persists", "เวียนศีรษะ และ ยังมีไข้", undefined, "persists"],
  ["กิน 1 เม็ด ถ้าปวดและถ้ายังมีไข้", "ปวดและถ้ายังมีไข้",
    "pain and if fever persists", "ปวด และ ยังมีไข้", undefined, "persists"]
] as const)("retains joint indications and the exact scope of each qualification in %s", (source, text, en, th, a, b) => {
  const sign = parseClauseSign(source)!;
  const requests = sign.synsem.valence.prn?.reasons?.[0].conjuncts;
  expect(requests).toHaveLength(2);
  const spans = requests!.map(r => r.range);
  const guard = sign.synsem.valence.instructionConditionAntecedents?.[0].clinicalCondition;
  expect(guard?.kind).toBe("all");
  if (guard?.kind !== "all") throw new Error("Missing joint reason");
  const names = guard.conditions.map(p => {
    if (p.kind !== "state") throw new Error("Expected a selected state");
    return p.name;
  });
  expect(names).toHaveLength(2);
  const cases = [[false, false], [true, false], [false, true], [true, true]];
  expect(cases.map(([first, second]) => evaluateMedicationCondition(guard, {
    [names[0]]: first, [names[1]]: second
  }))).toEqual([false, false, false, true]);
  for (const input of views(parseSig(source))) {
    const before = structuredClone(input);
    const c = importCanonicalCourse(input), row = c.stages[0].administrations[0];
    expect(row.asNeeded).toBe(true);
    expect(row.predicate).toBeUndefined();
    const reasons = row.syntax?.prn?.reasons;
    expect(reasons).toHaveLength(1);
    const reason = reasons![0];
    expect(reason.text).toBe(text);
    expect(reason.coding).toBeUndefined();
    expect(reason.predicate).toBeUndefined();
    expect(reason.conjunction?.operator).toBe("all");
    expect(reason.conjunction?.operands.map(p => "role" in p && p.aspect)).toEqual([a, b]);
    expect(reason.conjunction?.operands.map(p => p.span)).toEqual(spans);
    const wire = projectCanonicalCourse(c).fhirNext!.step![0].component![0].asNeededFor!;
    expect(wire.map(item => item.text)).toEqual([text]);
    expect(wire[0].coding ?? []).toEqual([]);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("as needed if " + en);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ใช้เมื่อ" + th);
    for (const locale of ["en", "th"]) expect(hasUntranslatedText(input, locale)).toBe(false);
    expect(nextDueDoses(input, query)).toEqual([]);
    expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect(input).toEqual(before);
  }
});

it.each(["and", "or"])("keeps the authored %s between reasons independent of the six-hour ceiling", join => {
  const source = "Take 1 tablet every 6 hours if fever " + join + " if nausea worsens";
  for (const input of views(parseSig(source))) {
    const row = importCanonicalCourse(input).stages[0].administrations[0];
    const reasons = row.syntax?.prn?.reasons!;
    expect(reasons.map(r => r.text)).toEqual(join === "and" ? ["fever and if nausea worsens"] : ["fever", "nausea worsens"]);
    expect(row.predicate).toBeUndefined();
    expect(nextDueDoses(input, query).map(t => t.slice(11, 16))).toEqual(["00:00", "06:00", "12:00"]);
    expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: 4, quantityKind: "maximum" });
  }
});

it("does not translate an unknown qualification as a finding alone", () => {
  const text = "fever and if pain persists despite rest";
  for (const input of views(parseSig("Take 1 tablet if " + text))) {
    const row = importCanonicalCourse(input).stages[0].administrations[0];
    expect(row.syntax?.prn?.reasons?.map(r => r.text)).toEqual([text]);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(text);
    expect(hasUntranslatedText(input, "th")).toBe(true);
  }
});

it("gives the caller the complete joint indication before considering the members", async () => {
  const text = "fever and if nausea worsens", source = "Take 1 tablet if " + text;
  const definition = { text, coding: { system: "urn:clinic", code: "joint" }, i18n: { th: "มีไข้ร่วมกับคลื่นไส้มากขึ้น" } };
  const calls: string[] = [];
  const asyncResult = await parseSigAsync(source, { prnReasonResolvers: [async r => {
    calls.push(r.text);
    if (r.text === text) return definition;
  }] });
  expect(calls).toEqual([text]);
  for (const p of [parseSig(source, { symptomMap: { [text]: definition } }), asyncResult]) for (const v of views(p)) {
    const reasons = importCanonicalCourse(v).stages[0].administrations[0].syntax?.prn?.reasons;
    expect(reasons).toMatchObject([{ text, coding: definition.coding }]);
    expect(formatSig(v, "long", { locale: "th", realizationMode: "normalized" })).toContain(definition.i18n.th);
  }
});

it.each([
  ["Take 1 tablet every 6 hours if fever and if nausea worsens up to 2 doses",
    ["fever and if nausea worsens"], true],
  ["Take 1 tablet every 6 hours if fever or if nausea worsens, up to 2 doses",
    ["fever", "nausea worsens"], true],
  ["Take 1 tablet if fever or if Zorbix up to 2 doses", ["fever", "Zorbix"], false],
  ["Take 1 tablet PRN pain and PRN fever up to 2 doses", ["pain and PRN fever"], false],
  ["กิน 1 เม็ด ถ้าเวียนศีรษะและถ้ายังมีไข้ ไม่เกิน 2 ครั้ง", ["เวียนศีรษะและถ้ายังมีไข้"], false]
] as const)("binds a complete limit to one measured administration in %s", (source, reasons, scheduled) => {
  for (const v of views(parseSig(source))) {
    const stages = importCanonicalCourse(v).stages;
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.choice).toBeUndefined();
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.syntax?.prn?.reasons?.map(r => r.text)).toEqual(reasons);
    expect(row.schedule?.recurrence?.countMax).toBe(2);
    expect(nextDueDoses(v, query).map(t => t.slice(11, 16))).toEqual(scheduled ? ["00:00", "06:00"] : []);
    expect(calculateTotalUnits({ dosage: v, ...query })).toMatchObject({ totalUnits: 2, quantityKind: "maximum" });
  }
});

it.each([
  "every 8 hours", "for 2 days"
])("keeps the same joint indication before %s", tail => {
  const source = "Take 1 tablet if fever and if nausea worsens " + tail;
  for (const v of views(parseSig(source))) {
    const row = importCanonicalCourse(v).stages[0].administrations[0];
    expect(row.syntax?.prn?.reasons?.map(r => r.text)).toEqual(["fever and if nausea worsens"]);
    expect(formatSig(v, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain(tail + " as needed if fever and if nausea worsens");
  }
});
