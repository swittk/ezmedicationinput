import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig } from "../src";

function forms(source: string) {
  const parsed = parseSig(source);
  expect(parsed.items[0].fhir.doseAndRate).toBeUndefined();
  expect(parsed.items[0].fhir.timing?.repeat?.frequency).toBeUndefined();
  return [parsed.meta.canonical.course!,
    JSON.parse(JSON.stringify(parsed.items.map(item => item.fhir))),
    JSON.parse(JSON.stringify(parsed.fhirNext))];
}

function selectedWait(input: Parameters<typeof importCanonicalCourse>[0]) {
  const actions = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations)
    .flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
  expect(actions).toHaveLength(1);
  expect(actions[0].predicate.lemma).toBe("wait");
  return actions[0];
}

describe("complete Duration governor and following interval", () => {
  it("keeps a leading Duration and its following Activity in fresh canonical and wire inputs", () => {
    for (const source of ["Wait for 5 minutes between eye drops", "Wait for five minutes between eye drops"]) {
      for (const input of forms(source)) {
        const before = JSON.stringify(input), action = selectedWait(input);
        expect(action.args.find(arg => arg.role === "duration")).toMatchObject({
          relation: "for", quantity: { value: 5, unit: "min" }
        });
        const activity = action.args.find(arg => arg.role === "activity")!;
        expect(activity).toMatchObject({ relation: "between", conceptId: "eye_drop_administration" });
        expect(source.slice(activity.span!.start, activity.span!.end)).toBe("eye drops");
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toMatch(/^Wait (?:for )?5 minutes between eye drops\.$/u);
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toMatch(/รอ.*5.*นาที.*ระหว่าง.*การหยอดตา/u);
        expect(JSON.stringify(input)).toBe(before);
      }
    }
  });

  it("retains every range endpoint and comparator before the interval Activity", () => {
    for (const [source, quantity] of [
      ["Wait for 5-10 minutes between eye drops", { range: { low: 5, high: 10 }, unit: "min" }],
      ["Wait for at least 5 minutes between eye drops", { value: 5, comparator: ">=", unit: "min" }]
    ] as const) {
      for (const input of forms(source)) {
        const action = selectedWait(input);
        expect(action.args.find(arg => arg.role === "duration")?.quantity).toMatchObject(quantity);
        expect(action.args.find(arg => arg.role === "activity"))
          .toMatchObject({ relation: "between", conceptId: "eye_drop_administration" });
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("between eye drops");
      }
    }
  });

  it("keeps the selected Object's interval relation independent of the Duration lead", () => {
    for (const input of forms("Wait for 10 seconds between doses")) {
      const before = JSON.stringify(input), action = selectedWait(input);
      expect(action.args.find(arg => arg.role === "duration"))
        .toMatchObject({ relation: "for", quantity: { value: 10, unit: "s" } });
      expect(action.args.find(arg => arg.role === "object"))
        .toMatchObject({ relation: "between", conceptId: "medication-dose" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/^Wait (?:for )?10 seconds between .*dose/u);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/รอ.*10.*วินาที.*ระหว่าง.*ยา/u);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("uses the same selected Duration and interval ownership for authored Thai", () => {
    const source = "รอเป็นเวลา 5 นาที ระหว่างการหยอดตา";
    for (const input of forms(source)) {
      const before = JSON.stringify(input), action = selectedWait(input);
      expect(action.args.find(arg => arg.role === "duration"))
        .toMatchObject({ relation: "for", quantity: { value: 5, unit: "min" } });
      const activity = action.args.find(arg => arg.role === "activity")!;
      expect(activity).toMatchObject({ relation: "between", conceptId: "eye_drop_administration" });
      expect(source.slice(activity.span!.start, activity.span!.end)).toBe("การหยอดตา");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/รอ.*5.*นาที.*ระหว่าง.*การหยอดตา/u);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("between eye drops");
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});
