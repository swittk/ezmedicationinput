import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig } from "../src/index";

it.each([
  ["Dissolve 1 tablet in water and drink immediately for 7 days", 1, 7, "d"],
  ["Dissolve 2 tablets in water and drink immediately for 10 days", 2, 10, "d"],
  ["Dissolve 1 tablet in water and drink immediately for 2 weeks", 1, 2, "wk"],
  ["ละลายยา 1 เม็ดในน้ำ และดื่มทันทีเป็นเวลา 7 วัน", 1, 7, "d"],
] as const)("retains the prepared Dose and Course without an order-time dose: %s", (input, dose, amount, unit) => {
  const parsed = parseSig(input);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const projection of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(projection));
    const members = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const member = members[0];
    expect(member.amounts?.[0]?.quantity).toMatchObject({ value: dose, unit: "tab" });
    const recurrence = member.schedule?.recurrence;
    const course = recurrence?.courseLength;
    expect(course?.value).toBe(amount);
    expect(course?.code ?? course?.unit).toBe(unit);
    expect(recurrence?.anchors ?? []).not.toContain("IMD");
    const [preparation, consumer] = member.syntax?.instructionGraph?.actions ?? [];
    expect(preparation?.predicate.lemma).toBe("dissolve");
    expect(consumer?.predicate.lemma).toBe("drink");
    expect(consumer?.args.some(argument => argument.role === "time" &&
      (argument.conceptId === "immediacy" || argument.normalized === "immediately"))).toBe(true);
    const from = "2027-01-01T09:00:00Z";
    expect(nextDueDoses(wire, { from, orderedAt: from, timeZone: "UTC", limit: 2 })).toEqual([]);
  }
});

it("keeps an unclosed signed duration out of the independent course receiver", () => {
  const parsed = parseSig("measure 10 mL, swish vigorously for 1 minute then spit out; do not swallow; do not eat or drink for 30 minutes");
  const from = "2027-01-01T09:00:00Z";
  for (const projection of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(projection));
    const members = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(members.flatMap(m => m.syntax?.instructionGraph?.actions?.map(a => a.predicate.lemma) ?? []))
      .toEqual(["swish", "spit"]);
    const retained = members.flatMap(m => m.syntax?.instructionGraph?.opaqueSpans?.map(s => s.text) ?? []);
    expect(retained.join(" ")).toContain("do not eat or drink for 30 minutes");
    expect(nextDueDoses(wire, { from, orderedAt: from, timeZone: "UTC", limit: 2 })).toEqual([]);
  }
});
