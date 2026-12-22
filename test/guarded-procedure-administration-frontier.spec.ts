import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

it("keeps each guarded procedure and separate measured alternative across an authored period", () => {
  const input = "If irritated, clean skin before rinse with water or if dizzy, take 2 tablets. " +
    "If nauseated, take 3 tablets or if irritated, clean skin before rinse with water.";
  const parsed = parseSig(input, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(view)));
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity.value)).toEqual([2, 3]);
    expect(rows.map(row => row.asNeeded)).toEqual([true, true]);
    for (let i = 0; i < rows.length; i++) {
      const syntax = rows[i].syntax!, graph = syntax.instructionGraph!;
      const advice = i, dose = 1 - i;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(i === 0 ? ["clean", "take"] : ["take", "clean"]);
      expect(graph.actions[advice].args).toContainEqual(expect.objectContaining({
        role: "activity", relation: "before", text: "rinse with water"
      }));
      expect(graph.primaryOwnership).toMatchObject({ administrationActionIndex: dose, dose: { actionIndex: dose } });
      expect(graph.connectorSpans).toContainEqual(expect.objectContaining({
        coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
      }));
      expect(graph.relations).toMatchObject([{
        kind: "if", toActionIndex: advice, condition: { text: "irritated", coding: { code: "257553007" } }
      }]);
      expect(syntax.prn?.reason?.text).toBe(i === 0 ? "dizziness" : "nauseated");
    }
    expect(nextDueDoses(view, {
      orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 3
    })).toEqual([]);
  }
});

it("keeps each Thai face Object and contingent dose's own interval", () => {
  const first = "ถ้าปวด กิน 1 เม็ด ทุก 4 ชั่วโมง";
  const second = "ถ้าปวด กิน 2 เม็ด ทุก 6 ชั่วโมง";
  const input = "ถ้าผิวแดง เช็ดหน้า หลังเขย่าขวด หรือ" + first + ". " +
    second + " หรือถ้าผิวแดง เช็ดหน้า.";
  const parsed = parseSig(input, { locale: "th" });
  const measuredOnly = parseSig(first + ". " + second + ".", { locale: "th" });
  const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 5 };
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(view)));
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity.value)).toEqual([1, 2]);
    expect(rows.map(row => [row.schedule?.recurrence?.period, row.schedule?.recurrence?.periodUnit])).toEqual([[4, "h"], [6, "h"]]);
    for (let i = 0; i < rows.length; i++) {
      const syntax = rows[i].syntax!, graph = syntax.instructionGraph!;
      const procedure = graph.actions[i];
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(i === 0 ? ["wipe", "take"] : ["take", "wipe"]);
      expect(procedure.args.map(arg => [arg.role, arg.relation, arg.text])).toEqual(i === 0 ?
        [["object", undefined, "หน้า"], ["activity", "after", "เขย่าขวด"]] : [["object", undefined, "หน้า"]]);
      expect(graph.relations).toMatchObject([{ kind: "if", toActionIndex: i, condition: { text: "ผิวแดง" } }]);
      expect(syntax.prn?.reason?.text).toBe("ปวด");
      expect(graph.primaryOwnership?.dose?.actionIndex).toBe(1 - i);
      expect(graph.connectorSpans).toContainEqual(expect.objectContaining({
        coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
      }));
    }
    expect(nextDueDoses(view, query)).toEqual(nextDueDoses(measuredOnly.meta.canonical.course!, query));
  }
});

it("preserves two separate signed handling and medication guards without transferring negation", () => {
  const input = "If red, do not wash face or if red, stop and call a doctor. " +
    "If red, do not wash face and if dizzy, take 2 tablets.";
  const parsed = parseSig(input);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(view)));
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity.value)).toEqual([undefined, 2]);
    const [handling, medicine] = rows.map(row => row.syntax!.instructionGraph!);
    expect(handling.actions.map(action => [action.predicate.lemma, action.polarity])).toEqual([
      ["wash", "negate"], ["stop", undefined], ["call", undefined]
    ]);
    expect(handling.connectorSpans).toMatchObject([
      { coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 } },
      { coordination: "conjunction", actionEndpoints: { leftActionIndex: 1, rightActionIndex: 2 } }
    ]);
    const relations = handling.relations!;
    expect(relations.map(edge => [edge.kind, edge.toActionIndex, edge.condition?.text])).toEqual([
      ["if", 0, "red"], ["if", 1, "red"], ["if", 2, "red"]
    ]);
    expect(relations[1].span).toEqual(relations[2].span);
    expect(relations[0].span).not.toEqual(relations[1].span);
    expect(medicine.actions.map(action => [action.predicate.lemma, action.polarity])).toEqual([
      ["wash", "negate"], ["take", undefined]
    ]);
    expect(medicine.primaryOwnership?.dose?.actionIndex).toBe(1);
    expect(rows[1].syntax?.prn?.reason?.text).toBe("dizziness");
    expect(nextDueDoses(view, {
      orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 3
    })).toEqual([]);
  }
});
