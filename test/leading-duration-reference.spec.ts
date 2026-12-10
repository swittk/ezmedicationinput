import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

function forms(source: string) {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!,
    JSON.parse(JSON.stringify(parsed.items.map(item => item.fhir))),
    JSON.parse(JSON.stringify(parsed.fhirNext))];
}

describe("governed Duration before measured first-dose Time", () => {
  it("preserves both quantities and their authored source through fresh wire input", () => {
    const fixtures = [
      ["Take 1 tablet for 3 days at least 1 week after the first dose",
        { value: 3, unit: "d" }, { value: 1, unit: "wk", comparator: ">=" }, "3 days"],
      ["Take 2 tablets once, then take 1 tablet for 3 days at least 1 week after the first dose",
        { value: 3, unit: "d" }, { value: 1, unit: "wk", comparator: ">=" }, "3 days"],
      ["Take 2 tablets once, then take 1 tablet for 3 days 7 days after the first dose",
        { value: 3, unit: "d" }, { value: 7, unit: "d" }, "3 days"],
      ["รับประทาน 2 เม็ด ครั้งเดียว แล้วรับประทาน 1 เม็ด นาน 3 วัน หลังครั้งแรกอย่างน้อย 1 สัปดาห์",
        { value: 3, unit: "d" }, { value: 1, unit: "wk", comparator: ">=" }, "3 days"],
      ["Take 1 tablet for 3-5 days at least 1 week after the first dose",
        { range: { low: 3, high: 5 }, unit: "d" }, { value: 1, unit: "wk", comparator: ">=" }, "3-5 days"]
    ] as const;
    for (const [source, localQuantity, offsetQuantity, durationText] of fixtures) {
      for (const input of forms(source)) {
        const saved = JSON.stringify(input);
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
        const measured = actions.filter(action => action.args.some(argument =>
          argument.role === "time" && argument.conceptId === "after-first-administration"));
        expect(measured).toHaveLength(1);
        expect(measured[0].predicate.lemma).toBe("take");
        const time = measured[0].args.find(argument =>
          argument.role === "time" && argument.conceptId === "after-first-administration")!;
        const duration = measured[0].args.find(argument => argument.role === "duration")!;
        expect(time.quantity).toEqual(offsetQuantity);
        expect(duration.quantity).toEqual(localQuantity);
        expect(duration.span!.end).toBeLessThan(time.span!.start);
        expect(source.slice(time.span!.start, time.span!.end)).toBe(time.text);
        expect(source.slice(duration.span!.start, duration.span!.end)).toBe(duration.text);
        expect(measured[0].args.find(argument => argument.role === "amount")?.quantity)
          .toMatchObject({ value: 1, unit: "tab" });
        for (const member of members) expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(en).toContain("for " + durationText);
        expect(en).toMatch(/after the first (?:dose|administration)/u);
        expect(en).not.toContain("for >=1 week");
        expect(en).not.toContain("Use ");
        expect(th).toContain("หลังครั้งแรก");
        expect(th).toContain("3");
        expect(JSON.stringify(input)).toBe(saved);
      }
    }
  });

  it("keeps a postposed measurement distinct from the preceding three-day course", () => {
    const source = "Take 2 tablets once, then take 1 tablet for 3 days after the first dose at least 1 week";
    for (const input of forms(source)) {
      const saved = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      const measured = actions.filter(action => action.args.some(argument =>
        argument.role === "time" && argument.conceptId === "after-first-administration"));
      expect(measured).toHaveLength(1);
      const time = measured[0].args.find(argument => argument.role === "time")!;
      const duration = measured[0].args.find(argument => argument.role === "duration")!;
      expect(time.quantity).toEqual({ value: 1, unit: "wk", comparator: ">=" });
      expect(duration.quantity).toEqual({ value: 3, unit: "d" });
      expect(source.slice(time.span!.start, time.span!.end)).toBe("after the first dose at least 1 week");
      expect(source.slice(duration.span!.start, duration.span!.end)).toBe("for 3 days");
      for (const member of members) {
        const course = member.schedule?.recurrence?.courseLength;
        if (course) {
          expect(course.value).toBe(3);
          expect(course.unit).toMatch(/^(?:d|days)$/u);
        }
      }
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/(?:at least 1 week after the first administration|after the first dose at least 1 week)/u);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("หลังครั้งแรกอย่างน้อย 1 สัปดาห์");
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it("does not execute the delayed action on the initial administration day", () => {
    const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
      timeZone: "UTC", limit: 4, conditionSatisfied: true };
    for (const source of [
      "Take 2 tablets once, then take 1 tablet for 3 days at least 1 week after the first dose",
      "Take 2 tablets once, then take 1 tablet for 3 days 7 days after the first dose",
      "Take 2 tablets once, then take 1 tablet for 3 days after the first dose at least 1 week",
      "รับประทาน 2 เม็ด ครั้งเดียว แล้วรับประทาน 1 เม็ด นาน 3 วัน หลังครั้งแรกอย่างน้อย 1 สัปดาห์"
    ]) for (const input of forms(source)) {
      const saved = JSON.stringify(input);
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
      expect(JSON.stringify(input)).toBe(saved);
    }
  });
});
