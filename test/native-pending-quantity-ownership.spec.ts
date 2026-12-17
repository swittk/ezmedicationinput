import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse } from "../src";

it.each([
  [30, 15, "mg", 3, 3, 3, 3],
  [8, 4, "mL", 2, 2, 7, 2],
  [12, 6, "mg", 4, 2, 2, 1],
  [2, 1, "g", 2, 2, 4, 5],
  [6, 3, "mL", 3, 3, 3, 1],
  [60, 30, "mg", 3, 2, 1, 5]
] as const)("retains both measured phases, their exact local division and their Method: %s/%s %s",
  (first, second, unit, firstCount, secondCount, firstDays, secondDays) => {
    const written = "Take " + first + " " + unit + " daily in " + firstCount + " divided doses for " +
      firstDays + (firstDays === 1 ? " day" : " days") + ", then " + second + " " + unit + " daily in " +
      secondCount + " divided doses for " + secondDays + (secondDays === 1 ? " day" : " days");
    const parsed = parseSig(written), course = parsed.meta.canonical.course!;
    expect(parsed.meta.leftoverText).toBeFalsy();
    const wire = projectCanonicalCourse(course);
    const orderedAt = "2027-01-01T00:00:00Z";
    const query = { orderedAt, from: orderedAt, timeZone: "UTC", limit: 80 };
    const due = nextDueDoses(course, query);
    expect(due).toHaveLength(firstCount * firstDays + secondCount * secondDays);
    expect(due[firstCount * firstDays - 1].slice(0, 10))
      .toBe("2027-01-" + String(firstDays).padStart(2, "0"));
    expect(due[firstCount * firstDays].slice(0, 10))
      .toBe("2027-01-" + String(firstDays + 1).padStart(2, "0"));
    for (const source of [course, wire.fhir, wire.fhirNext]) {
      const fresh = JSON.parse(JSON.stringify(source));
      const rows = importCanonicalCourse(fresh).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(2);
      expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([first / firstCount, second / secondCount]);
      expect(rows.map(row => row.schedule?.recurrence?.frequency)).toEqual([firstCount, secondCount]);
      expect(rows.map(row => row.schedule?.recurrence?.courseLength?.value)).toEqual([firstDays, secondDays]);
      expect(rows.map(row => row.route?.text)).toEqual(["by mouth", "by mouth"]);
      expect(nextDueDoses(fresh, query)).toEqual(due);
    }
  });
