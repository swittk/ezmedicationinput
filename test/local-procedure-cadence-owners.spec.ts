import { expect, it } from "vitest";
import { AdviceArgumentRole, AdviceRelation, calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Rub into the scalp", "rub"],
  ["Massage into the scalp", "massage"],
  ["Rinse the scalp", "rinse"],
  ["Wipe the scalp", "wipe"]
])("keeps the actual anatomical Action and its independently selected cadence: %s", (instruction, lemma) => {
  const parsed = parseSig(instruction + " twice daily as needed");
  expect(parsed.meta.leftoverText).toBeUndefined();
  const views = (p: typeof parsed) => [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)];
  const readings = [{ result: parsed, locale: "original" }];
  for (const locale of ["en", "th"]) {
    const labels = new Set(views(parsed).map(wire => formatSig(wire, "long", { locale, realizationMode: "normalized" })));
    for (const label of labels) readings.push({ result: parseSig(label, { locale }), locale });
  }
  for (const { result, locale } of readings) {
    expect(result.meta.leftoverText).toBeFalsy();
    for (const view of views(result)) {
      const fresh = JSON.parse(JSON.stringify(view));
      const rows = importCanonicalCourse(fresh).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.length ?? 0).toBe(0);
      expect(rows[0].asNeeded).toBe(true);
      expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      const actions = rows[0].syntax?.instructionGraph?.actions ?? [];
      expect(actions).toHaveLength(1);
      // Thai ล้าง denotes both wash and rinse. Preserve the actual anatomical action.
      const choices = locale === "th" && lemma === "rinse" ? ["rinse", "wash"] : [lemma];
      expect(choices).toContain(actions[0].predicate.lemma);
      expect(actions[0].args).toContainEqual(expect.objectContaining({
        role: "site", coding: expect.objectContaining({ code: "41695006" })
      }));
      const q = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2,
        frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] } } };
      expect(nextDueDosesDetailed(fresh, q).map(d => d.time)).toEqual([
        "2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"
      ]);
      expect(() => calculateTotalUnits({ dosage: fresh, ...q, durationValue: 2, durationUnit: "d" }))
        .toThrow(expect.objectContaining({ code: "missing-dose" }));
    }
  }
});

it.each([
  ["Rub into the scalp twice daily. Take 2 tablets at 8 pm.", "rub", 2, undefined, { clocks: ["20:00:00"] }],
  ["Rinse the scalp twice daily as needed. Take 1 capsule at noon on Tuesday.", "rinse", 1, true,
    { anchors: ["NOON"], dayOfWeek: ["tue"] }],
  ["Wipe the scalp twice daily as needed, then take 1 capsule at bedtime.", "wipe", 1, true,
    { anchors: ["HS"] }]
])("keeps the local qualifiers off a following independently timed administration: %s",
  (source, lemma, quantity, asNeeded, recurrence) => {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeUndefined();
    if (lemma === "wipe") {
      const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
      const r6 = fresh(parsed.fhirNext);
      const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC",
        limit: 8, eventClock: { HS: "22:00" }, frequencyDefaults: {
          byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] }
        } };
      for (const view of [fresh(parsed.meta.canonical.course!), fresh(parsed.fhir), r6, fresh(toFhirR5Dosages(r6))]) {
        const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
        const dosed = rows.filter(member => member.amounts?.length);
        expect(dosed).toHaveLength(1);
        const [medication] = dosed;
        expect(medication.amounts?.map(amount => amount.quantity)).toEqual([
          expect.objectContaining({ value: quantity, unit: "cap" })
        ]);
        expect(medication.asNeeded ?? false).toBe(false);
        expect(medication.target).toBeUndefined();
        expect(medication.schedule?.recurrence).toMatchObject(recurrence);
        expect(medication.schedule?.recurrence?.frequency).not.toBe(2);
        const wipes = rows.flatMap(member => (member.syntax?.instructionGraph?.actions ?? [])
          .flatMap((action, index) => action.predicate.lemma === "wipe" ? [{ member, action, index }] : []));
        expect(wipes).toHaveLength(1);
        const [{ member, action, index }] = wipes;
        expect(action.args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Site, coding: expect.objectContaining({ code: "41695006" })
        }));
        expect(action.args.some(arg => arg.role === AdviceArgumentRole.Amount)).toBe(false);
        if (member !== medication) {
          expect(member.asNeeded || undefined).toBe(asNeeded);
          expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        } else {
          for (const [role, value] of [[AdviceArgumentRole.Time, "twice daily"], [AdviceArgumentRole.Manner, "as needed"]] as const) {
            const argument = action.args.find(arg => arg.role === role);
            expect(argument?.text).toBe(value);
            expect(argument?.span && source.slice(argument.span.start, argument.span.end)).toBe(value);
            if (role === AdviceArgumentRole.Time) expect(argument?.normalized).toBe("BID");
            else expect(argument?.asNeeded).toBe(true);
          }
          const then = member.syntax?.instructionGraph?.relations?.find(link =>
            link.kind === AdviceRelation.Then && link.toActionIndex === index && link.administrationTarget);
          expect(then?.span && source.slice(then.span.start, then.span.end)).toBe(", then");
        }
        const medicineDue = nextDueDosesDetailed(view, query)
          .filter(dose => dose.time < "2027-01-06" && dose.administration.amounts?.length);
        expect(medicineDue.map(dose => dose.time)).toEqual([
          "2027-01-04T22:00:00+00:00", "2027-01-05T22:00:00+00:00"
        ]);
        expect(medicineDue.map(dose => dose.administration.amounts?.[0].quantity)).toEqual([
          expect.objectContaining({ value: 1, unit: "cap" }), expect.objectContaining({ value: 1, unit: "cap" })
        ]);
        expect(calculateTotalUnits({ dosage: view, ...query, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 2, unit: "cap" });
      }
      return;
    }
    for (const view of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
      const rows = importCanonicalCourse(JSON.parse(JSON.stringify(view)) as typeof view)
        .stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(2);
      const [procedure, medication] = rows;
      expect(procedure.amounts?.length ?? 0).toBe(0);
      expect(procedure.asNeeded || undefined).toBe(asNeeded);
      expect(procedure.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      const actions = procedure.syntax?.instructionGraph?.actions ?? [];
      expect(actions.map(action => action.predicate.lemma)).toEqual([lemma]);
      expect(actions[0].args).toContainEqual(expect.objectContaining({
        role: "site", coding: expect.objectContaining({ code: "41695006" })
      }));
      expect(medication.amounts?.[0]?.quantity?.value).toBe(quantity);
      expect(medication.asNeeded ?? false).toBe(false);
      expect(medication.schedule?.recurrence).toMatchObject(recurrence);
      expect(medication.syntax?.instructionGraph?.actions ?? []).toHaveLength(0);
    }
  });
