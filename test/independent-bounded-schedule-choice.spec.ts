import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

for (const mode of ["named", "clock"]) it(
  "retains bounded " + mode + " alternatives as a separate native group for each phase", () => {
    const connector = " or ", first = mode === "named" ? "in the morning" : "at 8 am";
    const second = mode === "named" ? "at bedtime" : "at 8 pm";
    const parts: { start: number; edge: number; right: number; qty: number; days: number }[] = [];
    let source = "";
    for (let i = 0; i < 8; i++) {
      if (i) source += " then ";
      const start = source.length, qty = i % 3 + 1, days = i % 3 + 2;
      source += "take " + qty + " tablet" + (qty > 1 ? "s" : "") + " " + first;
      const edge = source.length + 1;
      source += connector;
      const right = source.length;
      source += second + " for " + days + " days";
      parts.push({ start, edge, right, qty, days });
    }
    const parsed = parseSig(source + ".", { locale: "en" });
    expect(parsed.warnings).toEqual([]);
    expect(parsed.meta.leftoverText).toBeUndefined();
    const timings = mode === "named" ? ["MORN", "HS"] : ["08:00:00", "20:00:00"];
    for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
      expect(course.stages.map(stage => stage.administrations.map(m => [
        m.amounts?.[0]?.quantity?.value, m.schedule?.recurrence?.courseLength?.value,
        (mode === "named" ? m.schedule?.recurrence?.anchors : m.schedule?.recurrence?.clocks)?.[0],
        m.choice?.groupId, m.choice?.branchId
      ]))).toEqual(parts.map(p => timings.map((timing, i) =>
        [p.qty, p.days, timing, "choice-" + p.edge, "branch-" + (i ? p.right : p.start)])));
    }
  });
