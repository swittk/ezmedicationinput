import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const medicinalQuery = { from, orderedAt: from, timeZone: "UTC", limit: 20,
  durationValue: 2, durationUnit: FhirPeriodUnit.Day };
function procedureViews(p: ReturnType<typeof parseSig>) {
  const r6 = structuredClone(p.fhirNext);
  return [p.meta.canonical.course!, structuredClone(p.fhir), r6, toFhirR5Dosages(r6)];
}

function expectLeadingProcedure(
  wire: ReturnType<typeof procedureViews>[number],
  lemma: string,
  siteCode: string,
  time: string,
  unit: string,
  following: { readonly anchors: readonly string[] } | { readonly clocks: readonly string[] },
  prn: boolean,
  cadence?: { text: string; recurrence: { frequency?: number; period: number; periodUnit: string } }
) {
  const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
  const procedures = rows.flatMap(row => (row.syntax?.instructionGraph?.actions ?? [])
    .filter(action => action.predicate.lemma === lemma).map(action => ({ row, action })));
  expect(procedures).toHaveLength(1);
  const [{ row: procedure, action }] = procedures;
  const measured = rows.filter(row => (row.amounts?.length ?? 0) > 0);
  expect(measured).toHaveLength(1);
  const [dose] = measured;
  expect(dose.amounts?.map(amount => amount.quantity)).toEqual([expect.objectContaining({ value: 1, unit })]);
  expect(dose.asNeeded ?? false).toBe(false);
  expect(dose.schedule?.recurrence).toMatchObject(following);
  expect(dose.schedule?.recurrence?.period).toBeUndefined();
  expect(dose.target).toBeUndefined();
  expect(dose.syntax?.site).toBeUndefined();

  const site = action.args.find(arg => arg.role === "site");
  expect(site).toBeDefined();
  expect(site?.coding?.code ?? (procedure !== dose ? procedure.syntax?.site?.coding?.code : undefined)).toBe(siteCode);
  expect(action.args.some(arg => arg.role === "manner" && arg.asNeeded) ||
    (procedure !== dose && (procedure.asNeeded ?? false))).toBe(prn);
  if (cadence) {
    if (procedure === dose) {
      expect(action.args).toContainEqual(expect.objectContaining({ role: "time", text: cadence.text }));
    } else {
      expect(procedure.schedule?.recurrence).toMatchObject(cadence.recurrence);
    }
  }
  const directions = formatSig(wire, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
  expect(directions.indexOf(lemma)).toBeGreaterThanOrEqual(0);
  expect(directions.indexOf("then take")).toBeGreaterThan(directions.indexOf(lemma));
  expect(directions).not.toContain("use the medication");

  // A separately authored procedure may expose reminders; only the true
  // medication should contribute quantities to the two-day execution query.
  const medicines = nextDueDosesDetailed(wire, medicinalQuery)
    .filter(due => due.time < "2027-01-06" && Boolean(due.administration.amounts?.length));
  expect(medicines.map(due => [due.time.slice(0, 16), due.administration.amounts?.[0]?.quantity?.value]))
    .toEqual([["2027-01-04T" + time, 1], ["2027-01-05T" + time, 1]]);
  expect(calculateTotalUnits({ ...medicinalQuery, dosage: wire })).toMatchObject({ totalUnits: 2, unit });
}

it.each([
  ["Wipe the scalp twice daily as needed, then take 1 capsule at bedtime.", "wipe", "twice daily",
    { frequency: 2, period: 1, periodUnit: "d" }, true, "22:00", "cap", { anchors: ["HS"] }],
  ["Rinse the scalp every 6 hours then take 1 tablet at 08:00.", "rinse", "every 6 hours",
    { period: 6, periodUnit: "h" }, false, "08:00", "tab", { clocks: ["08:00:00"] }]
] as const)("does not reassign a procedure's independently authored recurrence: %s",
  (source, action, cadence, own, prn, time, unit, following) => {
    const p = parseSig(source);
    expect(p.meta.leftoverText).toBeUndefined();
    for (const wire of procedureViews(p)) {
      expectLeadingProcedure(wire, action, "41695006", time, unit, following, prn, { text: cadence, recurrence: own });
    }
  });

it("keeps a bound indication on its original governed Site without making the following dose PRN", () => {
  const p = parseSig("Massage into the scalp as needed then take 1 capsule at bedtime.");
  expect(p.meta.leftoverText).toBeUndefined();
  for (const wire of procedureViews(p)) {
    const massage = importCanonicalCourse(wire).stages.flatMap(s => s.administrations)
      .flatMap(row => row.syntax?.instructionGraph?.actions ?? []).find(action => action.predicate.lemma === "massage");
    expect(massage?.args).toContainEqual(expect.objectContaining({ role: "site", relation: "into" }));
    expectLeadingProcedure(wire, "massage", "41695006", "22:00", "cap", { anchors: ["HS"] }, true);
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
  for (const wire of procedureViews(p)) {
    expectLeadingProcedure(wire, lemma, siteCode, "22:00", "cap", { anchors: ["HS"] }, false,
      { text: "twice daily", recurrence: { frequency: 2, period: 1, periodUnit: "d" } });
  }
});
