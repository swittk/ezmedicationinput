import { expect, it } from "vitest";
import { AdviceArgumentRole, getMedicationInstructionAction, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages } from "../src/index";

const drink = getMedicationInstructionAction("drink")!;
const provider = {
  instructionConceptMap: {
    "clinic nectar": { code: "clinic-nectar", role: AdviceArgumentRole.Substance, display: "clinic nectar" },
    "clinic tea": { code: "clinic-tea", role: AdviceArgumentRole.Substance, display: "clinic tea" }
  },
  instructionActionMap: { glossip: { ...drink, code: "glossip", display: "glossip", aliases: ["glossip"], i18n: { en: "glossip" } } }
};
function views(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
    JSON.parse(JSON.stringify(parsed.fhirNext))];
}
const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2,
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } } };
it.each([
  ["Take 1 tablet. Drink water and milk", "drink", "water and milk", ""],
  ["Take 1 tablet. Drink water OR milk daily", "drink", "water or milk", "QD"],
  ["Take 1 tablet. Drink water and milk in the evening", "drink", "water and milk", "EVE"],
  ["กินยา 1 เม็ด; ดื่มน้ำหรือนมวันละครั้ง", "drink", "water or milk", "QD"],
  ["Take 1 tablet. Glossip clinic nectar or clinic tea BID", "glossip", "clinic nectar or clinic tea", "BID"],
  ["Take 1 tablet. Drink water or milk or clinic tea BID", "drink", "water or milk or clinic tea", "BID"]
])("keeps the prior tablet and the whole coordinated material: %s", (source, lemma, object, time) => {
  for (const view of views(parseSig(source, provider))) {
    const members = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const [tablet] = members;
    expect(tablet.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(tablet.schedule?.recurrence).toBeUndefined();
    expect(tablet.syntax?.instructionGraph?.actions).toHaveLength(1);
    const action = tablet.syntax!.instructionGraph!.actions[0];
    expect(action.predicate.lemma).toBe(lemma);
    expect(action.args[0]).toMatchObject({ role: AdviceArgumentRole.Substance, normalized: object });
    expect(action.args[0].coding).toBeUndefined(); // an OR is not equivalent to either code
    if (time) expect(action.args[1]).toMatchObject({ role: AdviceArgumentRole.Time, normalized: time });
    if (object === "water or milk" || object === "water and milk") {
      expect(action.args[0].components?.map(c => c.coding?.code ?? c.text)).toEqual([
        "11713004", object.split(" ")[1], "70813002"
      ]);
    }
    expect(nextDueDoses(view, query)).toEqual([]);
  }
});
it("keeps a separate next dose and does not turn the local course into a tablet schedule", () => {
  const parsed = parseSig("Take 1 tablet. Drink water OR milk daily for 3 days. Take 2 capsules every morning");
  for (const view of views(parsed)) {
    const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(rows[0].schedule?.recurrence).toBeUndefined();
    expect(rows[0].syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { normalized: "water or milk" }, { normalized: "QD" }, { quantity: { value: 3, unit: "d" } }
    ]);
    expect(rows[1].amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "cap" });
    expect(rows[1].schedule?.recurrence?.anchors).toEqual(["MORN"]);
  }
});
it("gives a supplied whole nominal priority over its possible component readings", () => {
  const parsed = parseSig("Take 1 tablet. Drink water or milk daily", { instructionConceptMap: {
    "water or milk": { code: "clinic-composite", display: "clinic blend", role: AdviceArgumentRole.Substance }
  } });
  for (const view of views(parsed)) {
    const [row] = importCanonicalCourse(view).stages[0].administrations;
    expect(row.amounts?.[0]?.quantity?.value).toBe(1);
    expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { conceptId: "clinic-composite" }, { normalized: "QD" }
    ]);
  }
});
