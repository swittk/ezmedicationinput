import { expect, it } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const at = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 3 };
const provider: ParseOptions = {instructionConceptMap: {
  "station round": {code: "round", display: "station round", role: AdviceArgumentRole.Activity,
    coding: {system: "urn:clinic", code: "visit-round"}}
}};
function publications(source: string, options?: ParseOptions) {
  const parsed = parseSig(source, options);
  expect(parsed.meta.leftoverText).toBeUndefined();
  return [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext), fresh(toFhirR5Dosages(parsed.fhir, parsed.course))];
}
it.each([
  ["Apply 1 g to skin on right knee after showering.", undefined, "right knee", "after", "showering", undefined, undefined],
  ["Apply 1 g to skin on right knee 30 minutes after bathing.", undefined, "right knee", "after", "129002005", 30, undefined],
  ["Apply 1 g to skin on right knee within 30 minutes before showering for 3 days.", undefined, "right knee", "before", "showering", undefined, 30],
  ["ทา 1 กรัม ที่ผิวหนัง บน แขนขวา หลังอาบน้ำ", {locale: "th"}, "right arm", "after", "showering", undefined, undefined],
  ["Apply 1 g to skin on right knee before station round.", provider, "right knee", "before", "visit-round", undefined, undefined]
] as const)("keeps the measured recipient with its own named Activity: %s", (source, options, site, relation, code, exact, max) => {
  for (const wire of publications(source, options)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({value: 1, unit: "g"});
    expect(rows[0].siteSpatialRelation?.targetText).toBe(site);
    const activity = rows[0].schedule?.recurrence?.activityTiming;
    expect(activity).toHaveLength(1);
    expect(activity![0]).toMatchObject({relation, activity: {coding: {code}}});
    expect(activity![0].offset).toBe(exact);
    expect(activity![0].offsetMax).toBe(max);
    expect(nextDueDoses(wire, at)).toEqual([]); // No calendar time was authored for the Activity.
  }
});
it("does not distribute one Activity across two independently qualified Actions", () => {
  for (const wire of publications("Apply 1 g to skin on the right knee before showering. Apply 2 g to skin on the left foot after bathing.")) {
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows.map(r => [r.amounts?.[0]?.quantity?.value, r.siteSpatialRelation?.targetText,
      r.schedule?.recurrence?.activityTiming?.map(a => [a.relation, a.activity?.coding?.code])])).toEqual([
      [1, "right knee", [["before", "showering"]]], [2, "left foot", [["after", "129002005"]]]
    ]);
    expect(nextDueDoses(wire, at)).toEqual([]);
  }
});
it("keeps a shared Activity on a real anatomical disjunction without manufacturing two doses", () => {
  for (const wire of publications("Apply 1 g to skin on left arm or to skin on right knee after bathing.")) {
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts[0].quantity?.value).toBe(1);
    expect(rows[0].target?.text).toBe("skin on left arm or skin on right knee");
    expect(rows[0].schedule?.recurrence?.activityTiming).toMatchObject([{relation: "after", activity: {coding: {code: "129002005"}}}]);
    expect(nextDueDoses(wire, at)).toEqual([]);
  }
});


it.each(["roundbell", "station round", "ward station round", "clinic patrol"])("keeps every ordered alternative when registered Activity %s times a shared dose", name => {
  const sites = ["left arm", "right knee", "left foot", "right arm", "left knee", "right foot", "left arm", "right knee"];
  const text = sites.map(site => "to skin on " + site).join(" or ");
  const parsed = parseSig("Apply 1 g " + text + " before " + name + ".", { instructionConceptMap: {
    [name]: {code: "round", display: "ward round", role: AdviceArgumentRole.Activity,
      coding: {system: "urn:clinic", code: "visit-round"}}
  } });
  expect(parsed.meta.leftoverText).toBeUndefined();
  const group = parsed.meta.canonical.clauses[0].administrationTargetGroup!;
  expect(group.coordination).toBe("disjunction");
  expect(group.targets.map(t => t.spatialRelation?.targetText)).toEqual(sites);
  for (const t of group.targets) expect(t.spatialRelation?.targetCoding?.code).toBeTruthy();
  for (const wire of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext),
      fresh(toFhirR5Dosages(parsed.fhir, parsed.course))]) {
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts[0].quantity).toMatchObject({value: 1, unit: "g"});
    expect(rows[0].target?.text).toBe(sites.map(site => "skin on " + site).join(" or "));
    expect(rows[0].schedule?.recurrence?.activityTiming).toMatchObject([
      {relation: "before", activity: {coding: {system: "urn:clinic", code: "visit-round"}}}
    ]);
    expect(nextDueDoses(wire, at)).toEqual([]);
  }
});

it("keeps different measured alternatives and attaches the external Activity only to its own branch", () => {
  const source = "Apply 1 g to skin on left arm or apply 2 g to skin on right knee after bathing.";
  for (const wire of publications(source)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows.map(row => [row.amounts[0].quantity?.value, row.siteSpatialRelation?.targetText,
      row.schedule?.recurrence?.activityTiming?.map(t => t.activity?.coding?.code) ?? []])).toEqual([
      [1, "left arm", []], [2, "right knee", ["129002005"]]
    ]);
  }
});


it("keeps two independently measured recipients and their distinct registered temporal references", () => {
  const source = "Apply 1 g to skin on left arm before station round OR apply 2 g to skin on right knee after bathing.";
  for (const wire of publications(source, provider)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows.map(r => [r.amounts[0].quantity?.value, r.siteSpatialRelation?.targetText,
      r.schedule?.recurrence?.activityTiming?.map(a => [a.relation, a.activity?.coding?.code])])).toEqual([
      [1, "left arm", [["before", "visit-round"]]], [2, "right knee", [["after", "129002005"]]]
    ]);
  }
});

const topical = "Apply 1 g to skin 30 minutes before station round", guarded = "Take 2 tablets if dizzy";
const ocular = "Instill 3 drops in the left eye 15 minutes after bathing";
it.each([
  [topical + ". " + guarded + ".", [1, 2]],
  [guarded + ". " + topical + ".", [2, 1]],
  [topical + ". " + guarded + ". " + ocular + ".", [1, 2, 3]],
  [guarded + ". " + topical + ". " + ocular + ".", [2, 1, 3]]
] as const)("keeps the original indication, dose and Activity on their own sentence: %s", (source, order) => {
  for (const wire of publications(source, provider)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts[0].quantity?.value)).toEqual(order);
    for (const row of rows) {
      const value = row.amounts[0].quantity!.value;
      const activity = row.schedule?.recurrence?.activityTiming;
      if (value === 2) {
        expect(row.asNeeded).toBe(true);
        expect(row.syntax?.prn?.reason?.coding?.code).toBe("404640003");
        expect(activity).toBeUndefined();
      } else {
        expect(row.asNeeded).toBeUndefined();
        expect(row.target?.text).toBe(value === 1 ? "skin" : "left eye");
        expect(activity).toMatchObject([value === 1
          ? {relation: "before", activity:{coding:{code:"visit-round"}}, offset:30}
          : {relation: "after", activity:{coding:{code:"129002005"}}, offset:15}]);
      }
    }
    expect(nextDueDoses(wire, at)).toEqual([]);
  }
});

it("keeps the separate Thai oral indication off the timed eye drops", () => {
  const text = "หยอด 2 หยด ในตาขวา 30 นาที หลังอาบน้ำ. รับประทาน 1 เม็ด ถ้าปวด.";
  for (const wire of publications(text, {locale:"th"})) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    expect(rows[0].amounts[0].quantity).toMatchObject({value:2, unit:"drop"});
    expect(rows[0].target?.coding?.[0].code).toBe("1290032005");
    expect(rows[0].schedule?.recurrence?.activityTiming).toMatchObject([{relation:"after",offset:30}]);
    expect(rows[0].asNeeded).toBeUndefined();
    expect(rows[1].amounts[0].quantity).toMatchObject({value:1, unit:"tab"});
    expect(rows[1].syntax?.prn?.reason?.coding?.code).toBe("22253000");
    expect(rows[1].asNeeded).toBe(true);
    expect(rows[1].schedule?.recurrence?.activityTiming).toBeUndefined();
  }
});
