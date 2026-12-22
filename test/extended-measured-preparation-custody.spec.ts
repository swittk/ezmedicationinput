import { expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceRelation, FhirPeriodUnit, calculateTotalUnits, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const original = "ใช้ 1-2 มล. เช้าเย็น. เขย่าขวดก่อนใช้. เทลงฝ่ามือ. ผสมน้ำเล็กน้อยแล้วถูให้เกิดฟอง. ใช้ล้างเฉพาะอวัยวะเพศภายนอก. แล้วล้างออกด้วยน้ำสะอาด. ห้ามสวนล้างช่องคลอด";
const noon = "Take 2 tablets at noon.";
const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 2, durationUnit: FhirPeriodUnit.Day,
  eventClock: { MORN: "08:00", EVE: "18:00" }, limit: 6 };

function views(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]
    .map(value => structuredClone(value));
}

it.each([
  ["standalone", original],
  ["before a separate dose", original + "; " + noon],
  ["after a separate dose", noon + " " + original]
] as const)("keeps measured preparation and every local step %s", (variant, text) => {
  const at = variant === "after a separate dose" ? 1 : 0;
  const separate = variant !== "standalone";
  function verify(value: ReturnType<typeof views>[number]) {
    const rows = importCanonicalCourse(value).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(separate ? 2 : 1);
    const use = rows[at], graph = use.syntax!.instructionGraph!;
    expect(use.amounts?.[0].range).toMatchObject({ low: { value: 1, unit: "mL" }, high: { value: 2, unit: "mL" } });
    expect(use.schedule?.recurrence?.anchors).toEqual(["MORN", "EVE"]);
    expect(graph.actions.map(action => action.predicate.lemma))
      .toEqual(["shake", "pour", "mix", "rub", "wash", "rinse", "douche"]);
    expect(graph.actions[0].args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Activity, relation: AdviceRelation.Before, conceptId: "use",
    }));
    expect(graph.actions[1].args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Destination, conceptId: "palm",
    }));
    expect(graph.actions[2].args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Amount, conceptId: "small_amount",
    }));
    expect(graph.actions[2].args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity).toBeUndefined();
    expect(graph.actions[3].args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Result, conceptId: "foam",
    }));
    expect(graph.actions[4].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Site }));
    expect(graph.actions[5].args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Substance, relation: AdviceRelation.With, conceptId: "clean_water",
    }));
    const sequence = graph.relations?.filter(edge => edge.kind === AdviceRelation.Then && !edge.implicit);
    expect(sequence?.map(edge => [edge.fromActionIndex, edge.toActionIndex])).toEqual([[2, 3], [4, 5]]);
    expect(graph.actions[6].polarity).toBe("negate");
    const due = nextDueDosesDetailed(value, { ...query, limit: separate ? 6 : 4 });
    expect(due.map(entry => entry.time.slice(11, 16))).toEqual(
      separate ? ["08:00", "12:00", "18:00", "08:00", "12:00", "18:00"] : ["08:00", "18:00", "08:00", "18:00"]);
    if (separate) {
      const oral = rows[1 - at];
      expect(oral.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(oral.syntax?.instructionGraph?.actions?.length ?? 0).toBe(0);
      expect(due.filter(entry => entry.time.slice(11, 16) === "12:00").map(entry => entry.administration.amounts?.[0].quantity?.value))
        .toEqual([2, 2]);
      expect(() => calculateTotalUnits({ ...query, dosage: value })).toThrow(expect.objectContaining({ code: "incompatible-dose-units" }));
    } else expect(calculateTotalUnits({ ...query, dosage: value })).toMatchObject({ totalUnits: 8, unit: "mL", quantityKind: "maximum" });
  }

  const parsed = parseSig(text, { locale: "th", recordId: 42 });
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const view of views(parsed)) {
    verify(view);
    for (const locale of ["en", "th"] as const) {
      for (const realizationMode of ["normalized", "roundtrip"] as const) {
        const generated = parseSig(formatSig(view, "long", { locale, realizationMode }), { locale });
        expect(generated.meta.leftoverText).toBeUndefined();
        for (const replay of views(generated)) verify(replay);
      }
    }
  }
});
