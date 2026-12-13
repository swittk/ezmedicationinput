import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

for (const mode of ["clock recurrence", "coordinated anchors", "coordinated clocks"]) it(
  "preserves each phase's independently owned " + mode + " through both standards", () => {
    const values: { amount: number; days: number; clock: string; schedule: string }[] = [];
    for (let i = 0; i < 6; i++) {
      const hour = i + 1, clock = String(hour).padStart(2, "0") + ":00:00";
      values.push({ amount: i % 3 + 1, days: i % 3 + 2, clock, schedule: mode === "clock recurrence" ?
        "at " + hour + " am daily" : mode === "coordinated anchors" ?
          "in the morning and at bedtime" : "at 8 am and at 8 pm" });
    }
    const source = values.map(p => "take " + p.amount + " tablet" + (p.amount > 1 ? "s" : "") + " " +
      p.schedule + " for " + p.days + " days").join(" then ") + ".";
    const parsed = parseSig(source, { locale: "en" });
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(parsed.warnings).toEqual([]);
    for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.map(m => [m.amounts?.[0]?.quantity?.value, m.schedule?.recurrence?.courseLength?.value,
        m.schedule?.recurrence?.frequency, m.schedule?.recurrence?.clocks, m.schedule?.recurrence?.anchors]))
        .toEqual(values.map(p => mode === "clock recurrence" ?
          [p.amount, p.days, 1, [p.clock], undefined] : mode === "coordinated anchors" ?
            [p.amount, p.days, undefined, undefined, ["MORN", "HS"]] :
            [p.amount, p.days, undefined, ["08:00:00", "20:00:00"], undefined]));
    }
  });
