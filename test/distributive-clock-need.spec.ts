import { expect, it } from "vitest";
import {
  importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const start = "2027-01-04T00:00:00Z";
const options = { from: start, orderedAt: start, timeZone: "UTC", limit: 2 };

it.each([
  { source: "รับประทาน 1 เม็ด เวลา 20:00 น. หยอดตาทั้งสองข้าง ข้างละ 2 หยด เวลา 08:00 น. หรือ 09:00 น. เมื่อมีอาการปวด", link: "adjacent" },
  { source: "รับประทาน 1 เม็ด เวลา 20:00 น. และหยอดตาทั้งสองข้าง ข้างละ 2 หยด เวลา 08:00 น. หรือ 09:00 น. เมื่อมีอาการปวด", link: "and" },
  { source: "รับประทาน 1 เม็ด เวลา 20:00 น. หรือหยอดตาทั้งสองข้าง ข้างละ 2 หยด เวลา 08:00 น. หรือ 09:00 น. เมื่อมีอาการปวด", link: "or" },
  { source: "รับประทาน 1 เม็ด เวลา 20:00 น. หยอดตาทั้งสองข้าง ข้างละ 2 หยด เวลา 08:00 น. หรือ 09:00 น. เมื่อจำเป็น", link: "adjacent" },
  { source: "รับประทาน 1 เม็ด เวลา 20:00 น. หยอดตาทั้งสองข้าง ข้างละ 2 หยด เวลา 08:00 น. หรือ เวลา 09:00 น. เมื่อมีอาการปวด", link: "adjacent" }
])("keeps the signed per-eye dose and the actual choice in $source", ({ source, link }) => {
  const result = parseSig(source, { locale: "th" });
  expect(result.meta.leftoverText).toBeFalsy();
  for (const view of [result.meta.canonical.course!, result.fhir, result.fhirNext,
    toFhirR5Dosages(result.fhir), toFhirR5Dosages(result.fhirNext)]) {
    const input = JSON.parse(JSON.stringify(view)) as typeof view;
    const { stages } = importCanonicalCourse(input);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(r => [r.amounts?.[0]?.quantity?.unit, !!r.asNeeded, !!r.choice])).toEqual([
      ["tab", link === "and", link === "or"], ["drop", true, true], ["drop", true, true]
    ]);
    expect(rows[0].amounts?.[0]?.quantity?.value).toBe(1);
    expect(rows[0].schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
    const group = rows[1].choice!.groupId;
    expect(rows[2].choice!.groupId).toBe(group);
    const ids = new Set<string>();
    for (let i = link === "or" ? 0 : 1; i < rows.length; i++) {
      const choice = rows[i].choice!;
      expect(choice.groupId).toBe(group);
      ids.add(choice.branchId);
      const due = nextDueDosesDetailed(input, { ...options, alternativeChoices: { [group]: choice.branchId } });
      const firstDay = due.filter(d => d.time.slice(0, 10) === "2027-01-04");
      const time = ["20:00", "08:00", "09:00"][i];
      expect(firstDay.map(d => d.time.slice(11, 16))).toEqual(link === "or" ? [time] : [time, "20:00"]);
      if (i) {
        expect(rows[i].amounts?.[0]?.quantity?.value).toBe(2);
        expect(rows[i].targetCount).toBe(2);
        expect(rows[i].doseAllocation).toBe("per-target");
      }
    }
    expect(ids.size).toBe(link === "or" ? 3 : 2);
  }
});
