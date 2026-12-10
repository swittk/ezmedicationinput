import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

function forms(source: string) {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!,
    JSON.parse(JSON.stringify(parsed.items.map(item => item.fhir))),
    JSON.parse(JSON.stringify(parsed.fhirNext))];
}

describe("measured Time has one quantity owner", () => {
  it("keeps each complete first-dose measurement without inventing a treatment course", () => {
    const fixtures = [
      ["Take 1 tablet at least 1 week after the first dose", { value: 1, unit: "wk", comparator: ">=" }],
      ["Take 2 tablets once, then take 1 tablet at least 1 week after the first dose",
        { value: 1, unit: "wk", comparator: ">=" }],
      ["Take 2 tablets once, then take 1 tablet at most 1 week after the first dose",
        { value: 1, unit: "wk", comparator: "<=" }],
      ["Take 2 tablets once, then take 1 tablet 1 week after the first dose",
        { value: 1, unit: "wk" }]
    ] as const;
    for (const [source, quantity] of fixtures) for (const input of forms(source)) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      const measured = actions.filter(action => action.args.some(argument =>
        argument.role === "time" && argument.conceptId === "after-first-administration"));
      expect(measured).toHaveLength(1);
      expect(measured[0].predicate.lemma).toBe("take");
      const time = measured[0].args.find(argument =>
        argument.role === "time" && argument.conceptId === "after-first-administration")!;
      expect(time.quantity).toEqual(quantity);
      expect(source.slice(time.span!.start, time.span!.end)).toBe(time.text);
      expect(measured[0].args.find(argument => argument.role === "amount")?.quantity)
        .toMatchObject({ value: 1, unit: "tab" });
      for (const member of members) expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/1 week after the first (?:dose|administration)/u);
      expect(th).toContain("หลังครั้งแรก");
      expect(th).toContain("1 สัปดาห์");
      expect(en).not.toContain("for ");
      expect(en).not.toContain("Use ");
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it("retains an independent course outside the measured Time source span", () => {
    const source = "Take 2 tablets once, then take 1 tablet at least 1 week after the first dose for 3 days";
    for (const input of forms(source)) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      const follow = members.find(member => member.syntax?.instructionGraph?.actions.some(action =>
        action.args.some(argument => argument.role === "time" && argument.conceptId === "after-first-administration")))!;
      expect(follow).toBeDefined();
      const action = follow.syntax!.instructionGraph!.actions.find(candidate =>
        candidate.args.some(argument => argument.role === "time" && argument.quantity))!;
      const time = action.args.find(argument => argument.role === "time" && argument.quantity)!;
      expect(time.quantity).toMatchObject({ value: 1, unit: "wk", comparator: ">=" });
      expect(time.span!.end).toBeLessThan(source.indexOf("for 3 days"));
      const duration = action.args.find(argument => argument.role === "duration")!;
      expect(duration.quantity).toMatchObject({ value: 3, unit: "d" });
      expect(duration.span!.start).toBeGreaterThan(time.span!.end);
      expect(source.slice(duration.span!.start, duration.span!.end)).toBe("for 3 days");
      for (const member of members) expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toMatch(/at least 1 week after the first (?:dose|administration)/u);
      expect(en).toContain("for 3 days");
      expect(en).not.toContain("for >=1 week");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("3 วัน");
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it("keeps postposed and Thai measurements as Time through fresh wire input", () => {
    for (const source of [
      "Take 2 tablets once, then take 1 tablet after the first dose at least 1 week",
      "รับประทาน 2 เม็ด ครั้งเดียว แล้วรับประทานอีก 1 เม็ดหลังครั้งแรกอย่างน้อย 1 สัปดาห์"
    ]) for (const input of forms(source)) {
      const saved = JSON.stringify(input), members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      const times = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
        .flatMap(action => action.args).filter(argument => argument.role === "time" &&
          argument.conceptId === "after-first-administration");
      expect(times).toHaveLength(1);
      expect(times[0].quantity).toMatchObject({ value: 1, unit: "wk", comparator: ">=" });
      for (const member of members) expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("at least 1 week");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("อย่างน้อย 1 สัปดาห์");
      expect(JSON.stringify(input)).toBe(saved);
    }
  });
  it("does not activate a delayed follow-up from a later meal or clock", () => {
    const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4 };
    for (const tail of [" at bedtime", " after breakfast", " with food", " at bedtime for 3 days"]) {
      const source = "Take 2 tablets once, then take 1 tablet 7 days after the first dose" + tail;
      for (const input of forms(source)) {
        const saved = JSON.stringify(input);
        expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
        const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(text).toMatch(/7 days after the first (?:dose|administration)/u);
        expect(text).toContain(tail.trim());
        expect(JSON.stringify(input)).toBe(saved);
      }
    }
  });

  it("retains an independent second dosage when no reference binds the amounts", () => {
    const source = "Take 2 tablets once, then take 1 tablet daily for 3 days";
    for (const input of forms(source)) {
      const saved = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members[0].amounts?.[0].quantity?.value).toBe(2);
      expect(members[1].amounts?.[0].quantity?.value).toBe(1);
      expect(members[1].schedule?.recurrence?.frequency).toBe(1);
      const duration = members[1].schedule?.recurrence?.courseLength;
      expect(duration?.value).toBe(3);
      expect(duration?.code ?? duration?.unit).toBe("d");
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

});
