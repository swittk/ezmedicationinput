import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

it.each([
  ["Wash hands; instill 1 drop into the right eye each morning for 7 days", "right eye", "hands", 7, 1],
  ["Wash hands and dry thoroughly; instill 1 drop into the right eye every morning and at bedtime", "right eye", "hands", 14, 1],
  ["Wash hands and dry thoroughly; instill 1 drop into the right eye every morning and at bedtime for 5 days", "right eye", "hands", 10, 1],
  ["Wash hands, dry thoroughly and remove contact lenses; instill 2 drops into each eye every morning and at bedtime", "both eyes", "hands", 56, 2],
  ["ล้างมือ; หยอดตาซ้าย 1 หยด ทุกเช้า", "left eye", "มือ", 7, 1]
] as const)("keeps each handwashing step on its own action before the selected dose: %s", (source, eye, hands, count, dose) => {
  const parsed = parseSig(source);
  const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC" };
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const member = members[0];
    expect(member.method?.text).toBe("Instill");
    expect(member.target?.text).toBe(eye);
    expect(member.route?.text).toBe("ophthalmic");
    expect(member.amounts?.[0].quantity).toMatchObject({ value: dose, unit: "drop" });
    expect(member.schedule?.recurrence?.anchors).toEqual(count !== 7 ? ["MORN", "HS"] : ["MORN"]);
    const actions = member.syntax?.instructionGraph?.actions ?? [];
    expect(actions[0]).toMatchObject({ predicate: { lemma: "wash" }, args: [{ role: "site", text: hands }] });
    if (count !== 7) expect(actions[1]).toMatchObject({
      predicate: { lemma: "dry" }, args: [{ role: "manner", text: "thoroughly" }]
    });
    if (count === 56) expect(actions[2]).toMatchObject({
      predicate: { lemma: "remove" }, args: [{ role: "object", text: "contact lenses" }]
    });
    if (count === 10) expect(member.schedule?.recurrence?.courseLength?.value).toBe(5);
    expect(nextDueDoses(input, { ...query, limit: 2 })).toHaveLength(2);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }).totalUnits).toBe(count);
  }
});
