import { expect, it } from "vitest";
import { AdviceArgumentRole, AdviceRelation, calculateTotalUnits, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

function views(source: string) {
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeFalsy();
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]
    .map(value => importCanonicalCourse(JSON.parse(JSON.stringify(value))).stages.flatMap(s => s.administrations));
}

it.each([
  ["Wash hands for 30 seconds", "hands", "for 30 seconds", 30, "s"],
  ["ล้างมือ 30 วินาที", "มือ", "30 วินาที", 30, "s"],
  ["Wash the wound for 5 minutes", "the wound", "for 5 minutes", 5, "min"],
  ["ล้างแผลนาน 5 นาที", "แผล", "นาน 5 นาที", 5, "min"],
] as const)("keeps the complete Site and elapsed quantity of %s", (text, site, duration, value, unit) => {
  for (const rows of views(text)) {
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.amounts?.length ?? 0).toBe(0);
    expect(row.schedule?.recurrence).toBeUndefined();
    expect(row.syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: "wash" }, args: [
      { role: "site", text: site }, { role: "duration", text: duration, quantity: { value, unit } }
    ] }]);
  }
});

it("retains each original care step and does not carry its interval to the next site", () => {
  for (const rows of views("Wash hands for 30 seconds then wash the wound for 5 minutes")) {
    expect(rows.flatMap(r => r.syntax?.instructionGraph?.actions ?? []).map(a =>
      [a.predicate.lemma, a.args[0].text, a.args[1].quantity])).toEqual([
      ["wash", "hands", { value: 30, unit: "s" }], ["wash", "the wound", { value: 5, unit: "min" }]
    ]);
  }
});

it.each(["Wash hands for 30 seconds then apply 1 g to the wound daily",
  "ล้างแผลนาน 5 นาที แล้วทา 1 กรัม วันละครั้ง"])("keeps the application separate from the wash time in %s", text => {
  for (const rows of views(text)) {
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
    expect(row.target?.text).toBe("wound");
    expect(row.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(row.syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: "wash" },
      args: [{ role: "site" }, { role: "duration" }] }]);
  }
});

it("keeps an authored range and preserves negative force on a separate prohibition", () => {
  for (const rows of views("Wash hands for 10-20 seconds"))
    expect(rows[0].syntax?.instructionGraph?.actions[0].args[1].quantity).toEqual({ range: { low: 10, high: 20 }, unit: "s" });
  for (const rows of views("Do not wash hands for 30 seconds"))
    expect(rows[0].syntax?.instructionGraph?.actions[0]).toMatchObject({ predicate: { lemma: "wash" }, polarity: "negate",
      args: [{ role: "site" }, { role: "duration", quantity: { value: 30, unit: "s" } }] });
});

it.each([
  ["en", "Wash hands for 20 seconds BID", "Take 1 tablet at noon", ", then ", "hands", "BID"],
  ["th", "ล้างมือ 20 วินาที วันละ 2 ครั้ง", "กิน 1 เม็ด ตอนเที่ยง", " แล้ว", "มือ", "วันละ 2 ครั้ง"]
] as const)("does not execute the care cadence as a dose or defer the actual tablet in %s",
  (locale, wash, tablet, then, site, cadence) => {
    const from = "2027-01-04T00:00:00Z";
    const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: "d" as const, limit: 7,
      eventClock: { NOON: "12:00" }, frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] } } };
    const noon = Array.from({ length: 7 }, (_, i) => ["2027-01-" +
      String(i + 4).padStart(2, "0") + "T12:00:00+00:00", 1]);
    for (const [source, timedDose, ordered] of [
      [wash + ".", false, false], [wash + ". " + tablet + ".", true, false],
      [tablet + ". " + wash + ".", true, false], [wash + then + tablet.toLowerCase() + ".", true, true]
    ] as const) {
      const parsed = parseSig(source, { locale });
      expect(parsed.meta.leftoverText).toBeFalsy();
      for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
        toFhirR5Dosages(parsed.fhir, parsed.course)]) {
        const wire = JSON.parse(JSON.stringify(value));
        const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
        const steps = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])
          .filter(action => action.predicate.lemma === "wash");
        expect(steps).toHaveLength(1);
        const step = steps[0];
        expect(step.args.find(arg => arg.role === AdviceArgumentRole.Site)?.text).toBe(site);
        expect(step.args.find(arg => arg.role === AdviceArgumentRole.Duration)?.quantity)
          .toMatchObject({ value: 20, unit: "s" });
        const localTime = step.args.find(arg => arg.role === AdviceArgumentRole.Time)?.span;
        expect(localTime && source.slice(localTime.start, localTime.end)).toBe(cadence);
        if (ordered) {
          const links = rows.flatMap(row => row.syntax?.instructionGraph?.relations ?? []);
          const edge = links.find(candidate => candidate.kind === AdviceRelation.Then && candidate.administrationTarget);
          expect(edge?.span && source.slice(edge.span.start, edge.span.end)).toBe(then.trim());
        }
        const due = nextDueDosesDetailed(wire, query);
        expect(due.map(item => [item.time, item.administration.amounts?.[0]?.quantity.value]))
          .toEqual(timedDose ? noon : []);
        expect(calculateTotalUnits({ dosage: wire, ...query })).toMatchObject(
          timedDose ? { totalUnits: 7, unit: "tab" } : { totalUnits: 0 });
      }
    }
  });

it.each(["en", "th"] as const)("keeps four independent care cadences and four different stated doses in %s", locale => {
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: "d" as const, limit: 28,
    frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] } } };
  for (const then of [false, true]) {
    const source = Array.from({ length: 4 }, (_, i) => locale === "en"
      ? "Wash hands for " + (20 + i) + " seconds BID" + (then ? ", then take " : ". Take ") +
        (i + 1) + (i ? " tablets" : " tablet") + " at 0" + (6 + i) + ":00."
      : "ล้างมือ " + (20 + i) + " วินาที วันละ 2 ครั้ง" + (then ? " แล้วกิน " : ". กิน ") +
        (i + 1) + " เม็ด เวลา 0" + (6 + i) + ":00.").join(" ");
    const parsed = parseSig(source, { locale });
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
      toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const wire = JSON.parse(JSON.stringify(value));
      const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      const durations = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []).filter(action =>
        action.predicate.lemma === "wash").map(action => action.args.find(arg => arg.role === AdviceArgumentRole.Duration)?.quantity?.value);
      expect(durations).toEqual([20, 21, 22, 23]);
      expect(nextDueDosesDetailed(wire, query).map(item => [item.time.slice(11, 16), item.administration.amounts?.[0]?.quantity.value]))
        .toEqual(Array.from({ length: 28 }, (_, i) => ["0" + (6 + i % 4) + ":00", 1 + i % 4]));
      expect(calculateTotalUnits({ dosage: wire, ...query })).toMatchObject({ totalUnits: 70, unit: "tab" });
    }
  }
});
