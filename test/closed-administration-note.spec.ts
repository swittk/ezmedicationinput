import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig, type ParseOptions } from "../src";

const options: ParseOptions = { instructionActionMap: { redrop: {
  code: "redrop", display: "Redrop", semanticClass: "administration", procedural: false,
  acceptsAmount: true, definesDose: true, primaryAdministrationHead: true,
  administrationMethod: { system: "https://example.test/method", code: "local-redrop", display: "Redrop" }
} } };

describe("closed authored advice in an administration", () => {
  it.each(["or", "and", "then"])("retains both measured heads and the actual %s relation", link => {
    const text = "Take 1 tablet daily store in refrigerator " + link + " redrop 2 drops daily";
    const p = parseSig(text, options);
    for (const input of [p.meta.canonical.course!, JSON.parse(JSON.stringify(p.fhir)), JSON.parse(JSON.stringify(p.fhirNext))]) {
      const c = importCanonicalCourse(input);
      expect(c.stages).toHaveLength(link === "then" ? 2 : 1);
      const [first, second] = c.stages.flatMap(stage => stage.administrations);
      expect(first.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(second.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "drop" });
      expect(second.method?.coding?.[0].code).toBe("local-redrop");
      expect(first.additionalInstructions?.map(note => note.text)).toEqual(["store in refrigerator"]);
      expect(second.additionalInstructions ?? []).toHaveLength(0);
      if (link === "or") {
        expect(first.choice?.groupId).toBeTruthy();
        expect(second.choice?.groupId).toBe(first.choice!.groupId);
        expect(first.choice?.branchId).not.toBe(second.choice?.branchId);
      } else {
        expect(first.choice).toBeUndefined();
        expect(second.choice).toBeUndefined();
      }
    }
  });
  it("closes only the unscheduled dose that owns the note", () => {
    const p = parseSig("Take 1 tablet store out of sunlight then take 2 capsules each evening");
    for (const input of [p.meta.canonical.course!, JSON.parse(JSON.stringify(p.fhir)), JSON.parse(JSON.stringify(p.fhirNext))]) {
      const c = importCanonicalCourse(input);
      expect(c.stages).toHaveLength(2);
      const first = c.stages[0].administrations[0], next = c.stages[1].administrations[0];
      expect(first.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(first.schedule?.recurrence).toBeUndefined();
      expect(first.additionalInstructions?.map(note => note.text)).toEqual(["store out of sunlight"]);
      expect(next.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "cap" });
      expect(next.schedule?.recurrence?.anchors).toEqual(["EVE"]);
      expect(next.additionalInstructions ?? []).toHaveLength(0);
    }
  });
  it("does not turn a real selected Site into uncoded wording", () => {
    const p = parseSig("Apply 1 drop into left eye");
    for (const input of [p.meta.canonical.course!, JSON.parse(JSON.stringify(p.fhir)), JSON.parse(JSON.stringify(p.fhirNext))]) {
      const m = importCanonicalCourse(input).stages[0].administrations[0];
      expect(m.target?.coding?.[0].code).toBe("1290031003");
      expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
      expect(m.additionalInstructions ?? []).toHaveLength(0);
    }
  });
  it("preserves unregistered wording without converting it into an action or time", () => {
    const p = parseSig("Take 1 tablet daily curious green label as needed for pain");
    for (const input of [p.meta.canonical.course!, JSON.parse(JSON.stringify(p.fhir)), JSON.parse(JSON.stringify(p.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const m = members[0];
      expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(m.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(m.schedule?.recurrence?.anchors).toBeUndefined();
      expect(m.additionalInstructions?.map(note => note.text)).toEqual(["curious green label"]);
      expect(m.asNeeded).toBe(true);
    }
  });
});
