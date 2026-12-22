import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it.each([
  ["en", "at 9 am", "time", "9 am"],
  ["en", "on day 3", "time", "on day 3"],
  ["en", "after 2 days", "duration", "2 days"],
  ["th", "เวลา 08:00", "time", "08:00"],
  ["th", "หลัง 4 วัน", "duration", "4 วัน"]
] as const)("keeps %s %s on the wash before separate applications", (locale, qualifier, role, text) => {
  const source = locale === "en"
    ? "Pour 3 mL into the palm, mix with water, then " + qualifier +
      " wash the face before use and apply to the wound and apply to the scalp. Use in the evening."
    : "เท 3 มิลลิลิตรลงฝ่ามือ, ผสมน้ำ, แล้ว " + qualifier +
      " ล้างมือก่อนใช้ และทาที่แผล และทาที่หนังศีรษะ. ใช้ในตอนเย็น.";
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    expect(course.stages).toHaveLength(1);
    const rows = course.stages[0].administrations;
    expect(rows.map(row => row.target?.text)).toEqual([undefined, undefined, "wound", "scalp", undefined]);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([3, undefined, undefined, undefined, undefined]);
    expect(rows[0].syntax!.instructionGraph!.actions.map(a => a.predicate.lemma)).toEqual(["pour", "mix"]);
    const wash = rows[1].syntax!.instructionGraph!.actions[0];
    expect(wash.predicate.lemma).toBe("wash");
    expect(wash.args).toContainEqual(expect.objectContaining({ role: "activity", relation: "before" }));
    const times = wash.args.filter(a => a.role === role);
    expect(times).toMatchObject([{ text }]);
    expect(source.slice(times[0].span!.start, times[0].span!.end)).toBe(text);
    expect(rows.slice(0, 4).some(row => row.schedule?.recurrence || row.delayMinutes)).toBe(false);
    expect(rows[4].schedule?.recurrence?.anchors).toEqual(["EVE"]);
  }
});
