import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

describe("anatomical recipient of an explicitly linked calendar hold", () => {
  const regimen = "Instill 1 drop in the right eye at 08:00 and 1 drop in the left eye at 20:00 daily for 7 days. ";
  const first = "Skip the drops in the right eye on Mondays";
  const second = "skip the drops in the right eye on Fridays";
  const query = { orderedAt: "2026-11-23T00:00:00Z", from: "2026-11-23T00:00:00Z", timeZone: "UTC", limit: 20 };
  const expected: string[] = [];
  for (let day = 23; day <= 29; day++) {
    if (day !== 23 && day !== 27) expected.push(`2026-11-${day}T08:00:00+00:00`);
    expected.push(`2026-11-${day}T20:00:00+00:00`);
  }

  it.each(["", " May cause drowsiness.", " Do not drive."])(
    "applies both holds to the earlier recipient with the authored suffix '%s'", suffix => {
      const program = first + ", then " + second + "." + suffix;
      const parsed = parseSig(regimen + program, { locale: "en" });
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const before = JSON.stringify(input);
        // The final “daily for 7 days” may scope over both eyes or
        // only the adjacent left eye. Both readings have the same first week.
        const dates=nextDueDoses(input,query);
        expect(dates.filter(day=>day<"2026-11-30")).toEqual(expected);
        for(const later of dates.filter(day=>day>="2026-11-30")) {
          expect(later.slice(11,16)).toBe("08:00");
          expect([1,5]).not.toContain(new Date(later).getUTCDay());
        }
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 12, unit: "drop" });
        const members = importCanonicalCourse(input).stages.flatMap(stage=>stage.administrations);
        const right=members.find(m=>m.target?.coding?.some(c=>c.code==="1290032005"));
        const left=members.find(m=>m.target?.coding?.some(c=>c.code==="1290031003"));
        expect(right?.excludedWeekdays).toEqual(expect.arrayContaining(["mon","fri"]));
        expect(left?.schedule?.recurrence?.courseLength?.value).toBe(7);
        expect(left?.excludedWeekdays??[]).not.toContain("mon");
        expect(left?.excludedWeekdays??[]).not.toContain("fri");
        const graph=right?.syntax?.instructionGraph;
        const then=graph?.relations?.find(edge=>edge.kind==="then");
        expect(then).toBeDefined();
        for(const i of [then!.fromActionIndex,then!.toActionIndex]){
          const a=graph!.actions[i];expect(a.predicate.lemma).toBe("withhold-administration");
          expect(a.args.some(arg=>arg.role==="site"&&arg.coding?.code==="1290032005")).toBe(true);
        }
        if(suffix.includes("drive"))expect(members.some(m=>m.syntax?.instructionGraph?.actions.some(a=>a.predicate.lemma==="drive"&&a.polarity==="negate"))).toBe(true);
        if(suffix.includes("drowsiness"))expect(JSON.stringify(input)).toContain("drowsiness");
        expect(JSON.stringify(input)).toBe(before);
      }
    }
  );
});
