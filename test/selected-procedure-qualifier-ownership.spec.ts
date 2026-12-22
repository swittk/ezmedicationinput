import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Wipe the scalp twice daily as needed, then take 1 capsule at bedtime.", "wipe", { frequency: 2, period: 1, periodUnit: "d" }, { anchors: ["HS"] }],
  ["Rinse the scalp every 6 hours then take 1 tablet at 08:00.", "rinse", { period: 6, periodUnit: "h" }, { clocks: ["08:00:00"] }]
] as const)("does not reassign a procedure's independently authored recurrence: %s", (source, action, own, following) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeUndefined();
  for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(2);
    expect(rows[0].amounts?.length ?? 0).toBe(0);
    expect(rows[0].syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual([action]);
    expect(rows[0].schedule?.recurrence).toMatchObject(own);
    expect(rows[0].syntax?.site?.coding?.code).toBe("41695006");
    expect(rows[1].amounts?.[0]?.quantity?.value).toBe(1);
    expect(rows[1].asNeeded ?? false).toBe(false);
    expect(rows[1].schedule?.recurrence).toMatchObject(following);
    expect(rows[1].schedule?.recurrence?.period).toBeUndefined();
    const directions = formatSig(wire, "long");
    expect(directions.toLowerCase()).toContain(action);
    expect(directions.toLowerCase()).not.toContain("use the medication");
  }
});

it("keeps a bound indication on its original governed Site without making the following dose PRN", () => {
  const p = parseSig("Massage into the scalp as needed then take 1 capsule at bedtime.");
  expect(p.meta.leftoverText).toBeUndefined();
  for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(2);
    expect(rows[0].syntax?.instructionGraph?.actions?.[0]?.args).toEqual([
      expect.objectContaining({ role: "site", relation: "into" }),
      expect.objectContaining({ role: "manner", asNeeded: true })
    ]);
    expect(rows[1].asNeeded ?? false).toBe(false);
    expect(rows[1].amounts?.[0]?.quantity?.value).toBe(1);
  }
});

it("keeps independent activity and dose on the registered anatomical source: เช็ดผิว วันละ 2 ครั้ง แล้วกิน 1 เม็ด ก่อนนอน", () => {
  const p = parseSig("เช็ดผิว วันละ 2 ครั้ง แล้วกิน 1 เม็ด ก่อนนอน");
  expect(p.meta.leftoverText).toBeUndefined();
  const from = "2027-01-04T00:00:00Z";
  const query = {
    from, orderedAt: from, timeZone: "UTC", limit: 12, durationValue: 2, durationUnit: FhirPeriodUnit.Day,
    frequencyDefaults: { byFrequency: { "freq:2/d": ["08:00", "20:00"] } }
  };
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const wire = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    const actions = rows.flatMap(row => (row.syntax?.instructionGraph?.actions ?? []).map((action, index) => ({ row, action, index })));
    const wipes = actions.filter(x => x.action.predicate.lemma === "wipe");
    expect(wipes).toHaveLength(1);
    const wipe = wipes[0];
    expect(wipe.action.args).toContainEqual(expect.objectContaining({ role: "site", coding: expect.objectContaining({ code: "181469002" }) }));
    const localTime = wipe.action.args?.find(a => a.role === "time" && a.text === "วันละ 2 ครั้ง");
    if (localTime) {
      expect(localTime.coding?.code).toBe("BID");
    } else {
      expect(wipe.row.amounts?.length ?? 0).toBe(0);
      expect(wipe.row.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    }
    const [dose] = rows.filter(row => (row.amounts?.length ?? 0) > 0);
    expect(rows.filter(row => (row.amounts?.length ?? 0) > 0)).toHaveLength(1);
    expect(dose.amounts?.map(a => a.quantity)).toEqual([expect.objectContaining({ value: 1, unit: "tab" })]);
    expect(dose.schedule?.recurrence?.anchors).toEqual(["HS"]);
    expect(dose.schedule?.recurrence?.frequency).toBeUndefined();
    expect(dose.target).toBeUndefined();
    expect(dose.syntax?.site).toBeUndefined();
    expect(dose.route?.coding?.[0]?.code).toBe("26643006");
    if (wipe.row === dose) {
      expect(wipe.row.syntax?.instructionGraph?.relations).toContainEqual(expect.objectContaining({
        kind: "then", toActionIndex: wipe.index, administrationTarget: true, text: "แล้ว"
      }));
    }
    expect(formatSig(wire, "long")).toMatch(/wipe (?:the )?skin twice daily[.;,]?\s+then take 1 tablet orally at bedtime/i);
    expect(nextDueDosesDetailed(wire, query).filter(d => d.time < "2027-01-06").map(d => [
      d.time.slice(0, 16), d.administration.amounts?.[0]?.quantity?.value
    ])).toEqual([["2027-01-04T22:00", 1], ["2027-01-05T22:00", 1]]);
    expect(calculateTotalUnits({ ...query, dosage: wire }).totalUnits).toBe(2);
  }
});

it.each([
  ["Rinse cliniczone twice daily then take 1 capsule at bedtime.", "rinse", "focus|local"]
])("keeps independent activity and dose on the registered anatomical source: %s", (text, lemma, siteCode) => {
  const p = parseSig(text, { siteCodeMap: { cliniczone: {
    text: "Clinic region", coding: { system: "urn:clinic", code: "focus|local" }
  } } });
  expect(p.meta.leftoverText).toBeUndefined();
  for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(2);
    expect(rows[0].syntax?.instructionGraph?.actions[0].predicate.lemma).toBe(lemma);
    expect(rows[0].syntax?.site?.coding?.code).toBe(siteCode);
    expect(rows[0].amounts?.length ?? 0).toBe(0);
    expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(rows[1].amounts?.[0]?.quantity?.value).toBe(1);
    expect(rows[1].schedule?.recurrence?.anchors).toEqual(["HS"]);
    expect(rows[1].schedule?.recurrence?.frequency).toBeUndefined();
  }
});
