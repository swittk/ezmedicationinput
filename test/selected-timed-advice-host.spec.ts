import { expect, it } from "vitest";
import { getMedicationInstructionAction, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function views(parsed: ReturnType<typeof parseSig>) {
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]
    .map(result => importCanonicalCourse(JSON.parse(JSON.stringify(result))).stages.flatMap(stage => stage.administrations));
}

const zirk = { ...getMedicationInstructionAction("shake")!, code: "zirk", display: "Zirk", aliases: ["zirk"] };

it("keeps the selected Time on its own real administration with more than one local advice Action", () => {
  const source = "Use 2 mL morning and evening, zirk the bottle before use and rinse with water. Take 1 tablet at bedtime.";
  for (const rows of views(parseSig(source, { instructionActionMap: { zirk } }))) {
    expect(rows).toHaveLength(2);
    const [liquid, tablet] = rows;
    expect(liquid.amounts).toMatchObject([{ quantity: { value: 2, unit: "mL" } }]);
    expect(liquid.schedule?.recurrence).toMatchObject({ anchors: ["MORN", "EVE"] });
    expect(liquid.syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { lemma: "zirk" }, args: [{ role: "container", text: "the bottle" }, { role: "activity", relation: "before", text: "use" }] },
      { predicate: { lemma: "rinse" }, args: [{ role: "substance", relation: "with", text: "water" }] }
    ]);
    expect(tablet.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    expect(tablet.schedule?.recurrence).toMatchObject({ anchors: ["HS"] });
    expect(tablet.syntax?.instructionGraph?.actions).toBeUndefined();
  }
});

it("preserves adjacent no-dose clinical Actions and the independent timed liquid in Thai", () => {
  for (const rows of views(parseSig("ใช้ 2 มล. เช้าเย็น. เขย่าขวดก่อนใช้ ล้างมือ."))) {
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts).toMatchObject([{ quantity: { value: 2, unit: "mL" } }]);
    expect(rows[0].schedule?.recurrence).toMatchObject({ anchors: ["MORN", "EVE"] });
    expect(rows[0].syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { lemma: "shake" }, args: [{ role: "container", text: "ขวด" }, { role: "activity", relation: "before", text: "ใช้" }] },
      { predicate: { lemma: "wash" }, args: [{ role: "site", text: "มือ" }] }
    ]);
  }
});

it("does not turn the signed AND peers into a positive scheduled procedure", () => {
  for (const rows of views(parseSig("Use 2 mL morning and evening. Do not crush or chew."))) {
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts).toMatchObject([{ quantity: { value: 2, unit: "mL" } }]);
    expect(rows[0].schedule?.recurrence).toMatchObject({ anchors: ["MORN", "EVE"] });
    expect(rows[0].syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { lemma: "crush" }, polarity: "negate" },
      { predicate: { lemma: "chew" }, polarity: "negate" }
    ]);
  }
});
