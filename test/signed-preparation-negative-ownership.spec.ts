import { expect, it } from "vitest";
import {
  FhirPeriodUnit, calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const week = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
  timeZone: "UTC", limit: 4, durationValue: 7, durationUnit: FhirPeriodUnit.Day
};
const views = (parsed: ReturnType<typeof parseSig>) =>
  [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)].map(item => structuredClone(item));

it.each([
  ["Do not mix 1 sachet twice daily in water or take 1 tablet at 8 am or 8 pm", "en", "twice daily", "8 am or 8 pm"],
  ["Do not mix 1 sachet or take 1 tablet at 8 am or 8 pm.", "en", undefined, "8 am or 8 pm"],
  ["ห้ามผสมยา 1 ซอง วันละ 2 ครั้ง ในน้ำ หรือ รับประทานยา 1 เม็ด เวลา 08:00 หรือ 20:00", "th", "วันละ 2 ครั้ง", "08:00 หรือ 20:00"],
  ["ห้ามผสม1 ซองในน้ำวันละ 2 ครั้ง; ห้ามรับประทาน 1 เม็ด เวลา 08:00 หรือ 20:00.", "th", "วันละ 2 ครั้ง", "08:00 หรือ 20:00"],
  ["Do not mix 1 sachet of product in water twice daily; do not take 1 tablet at 08:00 หรือ 20:00.", "en", "twice daily", "08:00 หรือ 20:00"]
] as const)("keeps each prohibition, cadence and clock on its authored action: %s", (source, locale, cadence, clocks) => {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const dosage of views(parsed)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    const [mix, take] = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(rows.every(row => !row.amounts?.length && !row.choice)).toBe(true);
    expect(mix).toMatchObject({ predicate: { lemma: "mix" }, polarity: "negate" });
    expect(take).toMatchObject({ predicate: { lemma: "take" }, polarity: "negate" });
    expect(mix.args.filter(arg => arg.role === "time").map(arg => arg.text)).toEqual(cadence ? [cadence] : []);
    expect(take.args.filter(arg => arg.role === "time").map(arg => arg.text)).toEqual([clocks]);
    expect(take.args).toContainEqual(expect.objectContaining({ role: "amount", quantity: { value: 1, unit: "tab" } }));
    expect(nextDueDosesDetailed(dosage, week)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage, ...week })).toThrow(expect.objectContaining({ code: "missing-dose" }));
  }
});

it.each([
  "Do not mix 1 sachet twice daily in water or take 1 tablet at 8 am or 8 pm. Take 2 tablets at 22:00.",
  "ห้ามผสมยา 1 ซอง วันละ 2 ครั้ง ในน้ำ หรือ รับประทานยา 1 เม็ด เวลา 08:00 หรือ 20:00. รับประทานยา 2 เม็ด เวลา 22:00."
])("does not execute the prohibited choice before a separate clocked dose: %s", source => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const detached = views(parsed);
  detached[3] = JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)));
  for (const dosage of detached) {
    const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    const authored = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
    const warnings = authored.filter(action => action.polarity === "negate");
    expect(warnings.map(action => action.predicate.lemma)).toEqual(["mix", "take"]);
    expect(warnings[0].args.find(arg => arg.role === "theme")?.quantity).toMatchObject({ value: 1, unit: "sachet" });
    expect(warnings[0].args.find(arg => arg.role === "time")?.normalized).toBe("BID");
    expect(warnings[1].args.find(arg => arg.role === "amount")?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(warnings[1].args.find(arg => arg.role === "time")?.text).toMatch(/8.*(8|20)/);
    expect(members.flatMap(member => member.syntax?.instructionGraph?.connectorSpans ?? [])
      .filter(marker => marker.coordination === "disjunction")).toHaveLength(2);
    expect(nextDueDosesDetailed(dosage, { ...week, limit: 2 }).map(d => d.time)).toEqual(["2027-01-04T22:00:00+00:00", "2027-01-05T22:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage, ...week })).toMatchObject({ totalUnits: 14, unit: "tab" });
  }
});


it.each(["en", "th"] as const)("keeps the real 22:00 dose after normalized %s warnings", locale => {
  const p = parseSig("Do not mix 1 sachet twice daily in water or take 1 tablet at 8 am or 8 pm. Take 2 tablets at 22:00.");
  let dosage = JSON.parse(JSON.stringify(p.fhirNext));
  for (let generation = 0; generation < 2; generation++) {
    const text = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
    const converted = parseSig(text, { locale });
    for (const wire of views(converted)) {
      const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
      expect(rows.flatMap(r => r.syntax?.instructionGraph?.actions ?? [])
        .filter(a => a.polarity === "negate").map(a => a.predicate.lemma)).toEqual(["mix", "take"]);
      expect(nextDueDosesDetailed(wire, { ...week, limit: 2 }).map(d => [d.time, d.administration.amounts?.[0]?.quantity?.value]))
        .toEqual([["2027-01-04T22:00:00+00:00", 2], ["2027-01-05T22:00:00+00:00", 2]]);
      expect(calculateTotalUnits({ dosage: wire, ...week })).toMatchObject({ totalUnits: 14, unit: "tab" });
    }
    dosage = JSON.parse(JSON.stringify(converted.fhirNext));
  }
});

it.each([
  ["en", "Do not mix 1 sachet twice daily in water or take 5 mL orally daily", "Take 2 tablets at 22:00."],
  ["th", "ห้ามผสมยา 1 ซอง วันละ 2 ครั้ง ในน้ำ หรือ รับประทานยา 5 มิลลิลิตร ทางปาก วันละครั้ง",
    "รับประทานยา 2 เม็ด เวลา 22:00."]
] as const)("keeps the actual oral route and local frequency on the %s prohibition before a real dose",
  (locale, source, next) => {
    for (const sequel of ["", " " + next]) {
      let parsed = parseSig(source + "." + sequel);
      for (let generation = 0; generation < 3; generation++) {
        for (const view of views(parsed)) {
          const rows = importCanonicalCourse(view).stages.flatMap(s => s.administrations);
          const warnings = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])
            .filter(action => action.polarity === "negate");
          expect(warnings.map(action => action.predicate.lemma)).toEqual(["mix", "take"]);
          expect(warnings[0].args).toEqual(expect.arrayContaining([
            expect.objectContaining({ role: "time", normalized: "BID" })
          ]));
          expect(warnings[1].args).toEqual(expect.arrayContaining([
            expect.objectContaining({ role: "amount", quantity: { value: 5, unit: "mL" } }),
            expect.objectContaining({ role: "time", normalized: "QD" }),
            expect.objectContaining({ role: "object", coding: expect.objectContaining({ code: "26643006" }) })
          ]));
          if (!generation) expect(rows.flatMap(row => row.syntax?.instructionGraph?.connectorSpans ?? [])
            .filter(marker => marker.coordination === "disjunction")).toHaveLength(1);
          if (sequel) {
            expect(calculateTotalUnits({ ...week, dosage: view })).toMatchObject({ totalUnits: 14, unit: "tab" });
            expect(nextDueDosesDetailed(view, { ...week, limit: 2 }).map(d => [d.time, d.administration.amounts?.[0]?.quantity?.value]))
              .toEqual([["2027-01-04T22:00:00+00:00", 2], ["2027-01-05T22:00:00+00:00", 2]]);
          } else {
            expect(nextDueDosesDetailed(view, week)).toEqual([]);
            expect(() => calculateTotalUnits({ ...week, dosage: view })).toThrow(expect.objectContaining({ code: "missing-dose" }));
          }
        }
        if (generation < 2) parsed = parseSig(formatSig(parsed.meta.canonical.course!, "long",
          { locale, realizationMode: "normalized" }), { locale });
      }
    }
  });

it.each([["en", 2], ["th", 2], ["en", 8], ["th", 8]] as const)(
  "preserves %s original signed preparation groups before one measured dose (count %i)", (locale, count) => {
    const pieces = Array.from({ length: count }, (_, i) => locale === "th"
      ? "ห้ามผสมยา " + (i + 1) + " ซอง วันละ 2 ครั้ง ในน้ำ หรือ รับประทานยา " +
        (i + 5) + " มิลลิลิตร ทางปาก วันละครั้ง."
      : "Do not mix " + (i + 1) + (i ? " sachets" : " sachet") +
        " twice daily in water or take " + (i + 5) + " mL orally daily.");
    pieces.push(locale === "th" ? "รับประทาน 2 เม็ด เวลา 22:00." : "Take 2 tablets at 22:00.");
    let parsed = parseSig(pieces.join(" "), { locale });
    for (let generation = 0; generation < 3; generation++) {
      expect(parsed.meta.leftoverText).toBeFalsy();
      for (const dosage of views(parsed)) {
        const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
        const warnings = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])
          .filter(action => action.polarity === "negate");
        expect(warnings.map(a => a.predicate.lemma)).toEqual(Array.from({ length: count }, () => ["mix", "take"]).flat());
        for (let i = 0; i < count; i++) {
          const [mix, take] = [warnings[2 * i], warnings[2 * i + 1]];
          expect(mix.args).toEqual(expect.arrayContaining([
            expect.objectContaining({ role: "theme", quantity: { value: i + 1, unit: "sachet" } })
          ]));
          expect(take.args).toEqual(expect.arrayContaining([
            expect.objectContaining({ role: "amount", quantity: { value: i + 5, unit: "mL" } }),
            expect.objectContaining({ role: "time", normalized: "QD" }),
            expect.objectContaining({ role: "object", coding: expect.objectContaining({ code: "26643006" }) })
          ]));
        }
        if (!generation) expect(rows.flatMap(row => row.syntax?.instructionGraph?.connectorSpans ?? [])
          .filter(marker => marker.coordination === "disjunction")).toHaveLength(count);
        expect(nextDueDosesDetailed(dosage, { ...week, limit: 2 }).map(d => [d.time, d.administration.amounts?.[0]?.quantity?.value]))
          .toEqual([["2027-01-04T22:00:00+00:00", 2], ["2027-01-05T22:00:00+00:00", 2]]);
        expect(calculateTotalUnits({ ...week, dosage })).toMatchObject({ totalUnits: 14, unit: "tab" });
      }
      if (generation < 2) parsed = parseSig(formatSig(parsed.meta.canonical.course!, "long",
        { locale, realizationMode: "normalized" }), { locale });
    }
  });

it.each([["en", 2], ["th", 2], ["en", 8], ["th", 8]] as const)(
  "does not turn %s repeated signed preparation into a dose without a measured regimen (count %i)",
  (locale, count) => {
    const text = Array.from({ length: count }, (_, i) => locale === "th"
      ? "ห้ามผสมยา " + (i + 1) + " ซอง วันละ 2 ครั้ง ในน้ำ หรือ รับประทานยา " +
        (i + 5) + " มิลลิลิตร ทางปาก วันละครั้ง."
      : "Do not mix " + (i + 1) + (i ? " sachets" : " sachet") +
        " twice daily in water or take " + (i + 5) + " mL orally daily.").join(" ");
    let parsed = parseSig(text, { locale });
    for (let generation = 0; generation < 3; generation++) {
      expect(parsed.meta.leftoverText).toBeFalsy();
      for (const dosage of views(parsed)) {
        const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
        const graphs = rows.flatMap(row => row.syntax?.instructionGraph ?? []);
        const actions = graphs.flatMap(graph => graph.actions);
        expect(actions.map(a => [a.predicate.lemma, a.polarity])).toEqual(
          Array.from({ length: count }, () => [["mix", "negate"], ["take", "negate"]]).flat());
        for (let i = 0; i < count; i++) {
          expect(actions[2 * i].args).toEqual(expect.arrayContaining([
            expect.objectContaining({ role: "theme", quantity: { value: i + 1, unit: "sachet" } }),
            expect.objectContaining({ role: "time", normalized: "BID" }),
            expect.objectContaining({ coding: expect.objectContaining({ code: "11713004" }) })
          ]));
          expect(actions[2 * i + 1].args).toEqual(expect.arrayContaining([
            expect.objectContaining({ role: "amount", quantity: { value: i + 5, unit: "mL" } }),
            expect.objectContaining({ role: "time", normalized: "QD" }),
            expect.objectContaining({ role: "object", coding: expect.objectContaining({ code: "26643006" }) })
          ]));
        }
        if (!generation)
          expect(graphs.flatMap(graph => graph.connectorSpans ?? [])
            .filter(marker => marker.coordination === "disjunction")).toHaveLength(count);
        expect(rows.every(row => !row.amounts?.length && !row.method && !row.schedule)).toBe(true);
        expect(nextDueDosesDetailed(dosage, week)).toEqual([]);
        expect(() => calculateTotalUnits({ ...week, dosage })).toThrow(expect.objectContaining({
          code: expect.stringMatching(/^(missing-dose|timing-required)$/)
        }));
      }
      if (generation < 2) parsed = parseSig(formatSig(parsed.meta.canonical.course!, "long",
        { locale, realizationMode: "normalized" }), { locale });
    }
  });
