import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

describe("separately authored directives with identical conditions", () => {
  it.each([
    ["Take 1 tablet daily. ", "Call clinic if dizzy", "call clinic", "if dizzy", "โทรติดต่อคลินิกถ้าเวียนศีรษะ"],
    ["Take 1 tablet daily. ", "Contact your doctor if fever persists", "contact your doctor", "if fever persists", "ติดต่อแพทย์ของคุณถ้ายังมีไข้"],
    ["Take 1 tablet daily. ", "Repeat if pain persists", "repeat", "if pain persists", "ทำซ้ำถ้ายังปวด"],
    ["Take 1 tablet daily. ", "Stop if dizzy", "stop", "if dizzy", "หยุดใช้ถ้าเวียนศีรษะ"],
    ["Take 1 tablet daily. ", "If dizzy, stop", "stop", "if dizzy", "ถ้าเวียนศีรษะให้หยุดใช้"],
    ["Take 1 tablet daily. ", "Stop if pulse < 60", "stop", "if pulse < 60", "หยุดใช้ถ้าชีพจร < 60"],
    ["Take 1 tablet daily. ", "Do not drive if dizzy", "do not drive", "if dizzy", "ห้ามขับรถถ้าเวียนศีรษะ"],
    ["Take 1 tablet at 08:00 and 2 tablets at 18:00. ", "Stop if dizzy", "stop", "if dizzy", "หยุดใช้ถ้าเวียนศีรษะ"],
    ["", "หยุดยาถ้าเวียนศีรษะ", "stop", "if dizziness", "หยุดใช้ถ้าเวียนศีรษะ"]
  ])("selects both occurrences of %s%s with one guard each", (lead, directive, action, guard, thai) => {
    const source = lead + directive + ". " + directive + ".";
    const p = parseSig(source);
    for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const input = structuredClone(view);
      const ids = new Set<string>();
      for (const stage of importCanonicalCourse(input).stages) for (const member of stage.administrations) {
        const graph = member.syntax?.instructionGraph;
        for (const edge of graph?.relations ?? []) if (edge.kind === "if") {
          const id = graph!.actions[edge.toActionIndex].authoredOccurrenceId;
          expect(id).toBeTruthy();
          ids.add(id!);
        }
      }
      expect(ids.size).toBe(2);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(en.split(action)).toHaveLength(3);
      expect(en.split(guard)).toHaveLength(3);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }).split(thai)).toHaveLength(3);
      expect(input).toEqual(view);
    }
  });

  it("keeps different qualifications on otherwise identical directives", () => {
    const p = parseSig("Take 1 tablet daily. Stop if dizzy. Stop if fever.");
    for (const view of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext)]) {
      expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/Stop if dizzy; stop if fever\.$/);
    }
  });

  it("keeps an independent instruction after two identical patient directives", () => {
    const p = parseSig("Take 1 tablet daily. Call clinic if dizzy. Call clinic if dizzy. Follow Zorbix protocol.");
    for (const view of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext)]) {
      const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.toLowerCase().split("call clinic if dizzy")).toHaveLength(3);
      expect(en.split("Zorbix")).toHaveLength(2);
    }
  });
});

const eyeChoice = "instill 1 drop in both eyes at 06:00 or instill 2 drops in both eyes at 07:00";
const withhold = "if eye pain, omit the right eye at 07:00 if needed";

it.each([
  [eyeChoice, withhold, "if eye pain", "if needed", "ถ้าปวดตา", "ถ้าจำเป็น"],
  [eyeChoice, "if eye pain, omit the right eye at 07:00 if dizzy", "if eye pain", "if dizzy", "ถ้าปวดตา", "ถ้าเวียนศีรษะ"],
  ["Take 1 tablet daily", "if fever, stop if dizzy", "if fever", "if dizzy", "ถ้ามีไข้", "ถ้าเวียนศีรษะ"],
  ["Take 1 tablet daily", "if fever, call the clinic if dizzy", "if fever", "if dizzy", "ถ้ามีไข้", "ถ้าเวียนศีรษะ"]
])("preserves both guards once per occurrence in %s followed by two copies of %s",
  (lead, action, pre, post, preTh, postTh) => {
    const p = parseSig([lead, action, action].join("; ") + ".", { locale: "en" });
    for (const original of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const view = structuredClone(original);
      const selected = [];
      for (const stage of importCanonicalCourse(view).stages) {
        for (const row of stage.administrations) if (row.syntax?.instructionGraph?.actions.length) selected.push(row);
      }
      expect(selected).toHaveLength(1);
      const graph = selected[0].syntax!.instructionGraph!;
      expect(graph.actions).toHaveLength(2);
      expect(graph.actions[0].authoredOccurrenceId).not.toEqual(graph.actions[1].authoredOccurrenceId);
      expect(graph.relations?.map(edge => edge.toActionIndex)).toEqual([0, 0, 1, 1]);
      if (lead === eyeChoice) {
        expect(selected[0].schedule?.recurrence?.clocks).toEqual(["07:00:00"]);
        expect(selected[0].predicate).toMatchObject({ kind: "not", condition: { kind: "all" } });
      }
      const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      const th = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.split(pre)).toHaveLength(3);
      expect(en.split(post)).toHaveLength(3);
      expect(th.split(preTh)).toHaveLength(3);
      expect(th.split(postTh)).toHaveLength(3);
      expect(th.toLowerCase()).not.toContain(pre);
      expect(view).toEqual(original);
    }
  });

it("keeps a separately supplied translation on its selected occurrence", () => {
  const p = parseSig([eyeChoice, withhold, withhold].join("; ") + ".", { locale: "en" });
  const course = importCanonicalCourse(structuredClone(p.fhirNext));
  const row = course.stages[0].administrations.find(m => m.syntax?.instructionGraph?.actions.length)!;
  row.syntax!.additionalInstructions![0].i18n = { th: "คำเตือนพิเศษ" };
  const th = formatSig(course, "long", { locale: "th", realizationMode: "normalized" });
  expect(th.split("คำเตือนพิเศษ")).toHaveLength(2);
  expect(th.split("ถ้าปวดตา")).toHaveLength(3);
  expect(th.split("ถ้าจำเป็น")).toHaveLength(3);
});


it("does not schedule the earlier unresolved cadence on a separately authored guarded Repeat", () => {
  const p = parseSig("Take 1 tablet daily. Repeat if pain persists every 6 hours. Repeat if dizziness persists.");
  const from = "2027-01-01T00:00:00Z";
  for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const due = nextDueDosesDetailed(structuredClone(view), { from, orderedAt: from, timeZone: "UTC", limit: 3 });
    for (const hit of due) {
      // An independently resolved standing dose may be recovered later.
      // An unheaded interval may never create a new six-hour dose.
      expect(hit.administration.amounts?.[0].quantity?.value).toBe(1);
      expect(hit.administration.schedule?.recurrence?.periodUnit).toBe("d");
    }
  }
});

it.each([
  ["ถ้ามีไข้ ให้หยุดยาถ้าเวียนศีรษะ", "stop"],
  ["ถ้ามีไข้, โทรติดต่อคลินิกถ้าเวียนศีรษะ", "call"]
])("keeps both original clinical predicates on each undosed Thai directive: %s", (advice, action) => {
  const parsed = parseSig("กิน 1 เม็ดทุกวัน; " + advice + "; " + advice + ".", { locale: "th" });
  const from = "2027-01-01T00:00:00Z";
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const original of [parsed.meta.canonical.course!, parsed.fhir, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const wire = structuredClone(original);
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.predicate).toBeUndefined();
    expect(row.asNeeded).toBeUndefined();
    const graph = row.syntax!.instructionGraph!;
    expect(graph.actions.map(frame => frame.predicate.lemma)).toEqual([action, action]);
    expect(graph.actions[0].authoredOccurrenceId).not.toBe(graph.actions[1].authoredOccurrenceId);
    expect(graph.relations?.map(edge => [edge.kind, edge.toActionIndex])).toEqual([["if", 0], ["if", 0], ["if", 1], ["if", 1]]);
    for (const satisfied of [false, true]) {
      const hits = nextDueDosesDetailed(wire, {
        from, orderedAt: from, timeZone: "UTC", limit: 2, evaluateCondition: () => satisfied
      });
      expect(hits.map(hit => [hit.time, hit.administration.amounts?.[0]?.quantity?.value, hit.administration.amounts?.[0]?.quantity?.unit])).toEqual([
        ["2027-01-01T09:00:00+00:00", 1, "tab"],
        ["2027-01-02T09:00:00+00:00", 1, "tab"]
      ]);
    }
  }
});
