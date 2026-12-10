import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const prefix = "Take 2 tablets once, then take 1 tablet ";
const anchor = "7 days after the first dose";
function forms(source: string) {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!,
    JSON.parse(JSON.stringify(parsed.items.map(item => item.fhir))),
    JSON.parse(JSON.stringify(parsed.fhirNext))];
}

// Imported repeats retain the original FHIR object as provenance.
function expectInitialOnly(recurrence: unknown) {
  const { provenance, ...meaning } = recurrence as Record<string, unknown>;
  expect(meaning).toEqual({ count: 1 });
  if (provenance) expect(provenance).toEqual({ count: 1 });
}

describe("selected reference cadence", () => {
  it("keeps the initial administration independent of the referenced recurrence in either order", () => {
    for (const [source, spelling, code, thai] of [
      [prefix + anchor + " twice daily", "twice daily", "BID", "วันละ 2 ครั้ง"],
      [prefix + anchor + " every 6 hours", "every 6 hours", "Q6H", "ทุก 6 ชั่วโมง"],
      [prefix + "daily " + anchor, "daily", "QD", "วันละครั้ง"],
      ["รับประทาน 2 เม็ด ครั้งเดียว แล้วรับประทาน 1 เม็ด หลังครั้งแรก 7 วัน วันละ 2 ครั้ง",
        "วันละ 2 ครั้ง", "BID", "วันละ 2 ครั้ง"]
    ]) for (const input of forms(source)) {
      const saved = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const initial = members[0];
      expect(initial.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expectInitialOnly(initial.schedule?.recurrence);
      const actions = initial.syntax!.instructionGraph!.actions;
      const dependent = actions.filter(action => action.args.some(arg =>
        arg.conceptId === "after-first-administration"));
      expect(dependent).toHaveLength(1);
      const args = dependent[0].args;
      expect(args.find(arg => arg.role === "amount")?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(args.filter(arg => arg.role === "time")).toHaveLength(2);
      const cadence = args.find(arg => arg.coding?.code === code)!;
      expect(source.slice(cadence.span!.start, cadence.span!.end)).toBe(spelling);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("7 วัน " + thai);
      expect(nextDueDoses(input, { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
        timeZone: "UTC", limit: 4, conditionSatisfied: true })).toEqual(["2027-01-01T00:00:00+00:00"]);
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it("keeps nonstandard intervals measurable without inventing a timing code", () => {
    for (const [wording, quantity, th] of [
      ["every 5 hours", { value: 5, unit: "h" }, "ทุก 5 ชั่วโมง"],
      ["every 5-7 hours", { range: { low: 5, high: 7 }, unit: "h" }, "ทุก 5-7 ชั่วโมง"]
    ] as const) for (const input of forms(prefix + anchor + " " + wording)) {
      const initial = importCanonicalCourse(input).stages[0].administrations[0];
      expectInitialOnly(initial.schedule?.recurrence);
      const time = initial.syntax!.instructionGraph!.actions[0].args.find(arg => arg.text === wording)!;
      expect(time.role).toBe("time");
      expect(time.quantity).toEqual(quantity);
      expect(time.coding).toBeUndefined();
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(th);
    }
  });

  it("keeps the complete local course before an independent Stop", () => {
    for (const input of forms(prefix + anchor + " twice daily for 3 days, then stop")) {
      const initial = importCanonicalCourse(input).stages[0].administrations[0];
      expectInitialOnly(initial.schedule?.recurrence);
      const actions = initial.syntax!.instructionGraph!.actions;
      expect(actions.map(action => action.predicate.lemma)).toEqual(["take", "stop"]);
      expect(actions[0].args.find(arg => arg.role === "duration")?.quantity).toEqual({ value: 3, unit: "d" });
      expect(actions[0].args.find(arg => arg.coding?.code === "BID")?.text).toBe("twice daily");
      expect(actions[1].args).toEqual([]);
    }
  });

  it("keeps both clock daughters local and a later independent administration separate", () => {
    for (const input of forms(prefix + anchor + " twice daily at 08:00 and 20:00")) {
      const initial = importCanonicalCourse(input).stages[0].administrations[0];
      expectInitialOnly(initial.schedule?.recurrence);
      const args = initial.syntax!.instructionGraph!.actions[0].args;
      expect(args.filter(arg => arg.text === "08:00" || arg.text === "20:00").map(arg => arg.normalized))
        .toEqual(["08:00:00", "20:00:00"]);
    }
    const source = prefix + anchor + " twice daily; then take 2 tablets daily for 5 days";
    for (const input of forms(source)) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(2);
      const initial = stages[0].administrations[0];
      expectInitialOnly(initial.schedule?.recurrence);
      const cadence = initial.syntax!.instructionGraph!.actions[0].args.find(arg => arg.coding?.code === "BID")!;
      expect(source.slice(cadence.span!.start, cadence.span!.end)).toBe("twice daily");
      const last = stages[1].administrations[0];
      expect(last.schedule?.recurrence?.frequency).toBe(1);
      expect(last.schedule?.recurrence?.courseLength?.value).toBe(5);
    }
  });

  it("does not project the referenced three-day duration onto the initial administration", () => {
    for (const tail of ["for 3 days after the first dose at least 1 week",
      "daily at least 1 week after the first dose for 3 days"]) for (const input of forms(prefix + tail)) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expectInitialOnly(members[0].schedule?.recurrence);
      const args = members[0].syntax!.instructionGraph!.actions[0].args;
      expect(args.find(arg => arg.conceptId === "after-first-administration")?.quantity)
        .toEqual({ value: 1, unit: "wk", comparator: ">=" });
      expect(args.find(arg => arg.role === "duration")?.quantity).toEqual({ value: 3, unit: "d" });
    }
  });
  it("distinguishes nonstandard counts and complete PRN reasons from unknown wording", () => {
    for (const [tail, thai] of [
      ["five times daily", "วันละ 5 ครั้ง"],
      ["twice weekly", "สัปดาห์ละ 2 ครั้ง"],
      ["2-3 times daily", "วันละ 2-3 ครั้ง"],
      ["twice daily as needed", "เมื่อจำเป็น"],
      ["twice daily as needed for pain", "เมื่อปวด"],
      ["twice daily as needed for zorb", "as needed for zorb"]
    ]) for (const input of forms(prefix + anchor + " " + tail)) {
      const initial = importCanonicalCourse(input).stages[0].administrations[0];
      expectInitialOnly(initial.schedule?.recurrence);
      expect(initial.asNeeded).not.toBe(true);
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th.indexOf(thai)).toBeGreaterThan(th.indexOf("หลังครั้งแรก"));
      expect(th).toContain("หลังครั้งแรก");
    }
  });
});
