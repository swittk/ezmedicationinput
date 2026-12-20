import { expect, it } from "vitest";
import { getMedicationInstructionAction, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const thai: ParseOptions = { locale: "th" };
const provider: ParseOptions = { ...thai, instructionActionMap: {
  wardDose: { ...getMedicationInstructionAction("take")!, code: "wardDose", i18n: { th: "ฮุบยา" }, aliases: ["ฮุบยา"] }
} };
const due = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
const control = "กิน 2 เม็ด เวลา 21:00";

it.each([
  ["ห้ามขยี้ตาหรือการกิน 1 เม็ด. ห้ามล้างหน้าหรือการล้างด้วยน้ำ", thai,
    ["rub", "take", "wash", "rinse"], [[0, 1, "หรือ"], [2, 3, "หรือ"]], [[1, 1, undefined, undefined]], false],
  ["ห้ามขยี้ตาหรือการกิน 1 เม็ดทุกวัน. ห้ามล้างหน้าหรือการล้างด้วยน้ำ", thai,
    ["rub", "take", "wash", "rinse"], [[0, 1, "หรือ"], [2, 3, "หรือ"]], [[1, 1, "QD", undefined]], false],
  ["ห้ามล้างหน้าหรือการล้างด้วยน้ำ. ห้ามขยี้ตาหรือการกิน 1 เม็ดทุกวัน", thai,
    ["wash", "rinse", "rub", "take"], [[0, 1, "หรือ"], [2, 3, "หรือ"]], [[3, 1, "QD", undefined]], false],
  ["ห้ามขยี้ตาและการกลืน 1 เม็ดวันละ 2 ครั้ง. ห้ามจับปลายหลอดหรือการล้างมือ", thai,
    ["rub", "swallow", "touch", "wash"], [[0, 1, "และ"], [2, 3, "หรือ"]], [[1, 1, "BID", undefined]], false],
  ["ห้ามขยี้ตาหรือการฮุบยา 1 เม็ดทุกวัน. ห้ามล้างหน้าหรือการล้างด้วยน้ำ", provider,
    ["rub", "wardDose", "wash", "rinse"], [[0, 1, "หรือ"], [2, 3, "หรือ"]], [[1, 1, "QD", undefined]], false],
  ["ห้ามขยี้ตาหรือการกิน 1 เม็ดทุกวันเป็นเวลา 5 วัน. ห้ามล้างหน้าหรือการล้างด้วยน้ำ", thai,
    ["rub", "take", "wash", "rinse"], [[0, 1, "หรือ"], [2, 3, "หรือ"]], [[1, 1, "QD", 5]], false],
  ["ห้ามขยี้ตาหรือการกิน 1 เม็ดทุกวัน. กิน 2 เม็ด เวลา 21:00", thai,
    ["rub", "take"], [[0, 1, "หรือ"]], [[1, 1, "QD", undefined]], true],
  ["กิน 2 เม็ด เวลา 21:00. ห้ามขยี้ตาหรือการกิน 1 เม็ดทุกวัน", thai,
    ["rub", "take"], [[0, 1, "หรือ"]], [[1, 1, "QD", undefined]], true],
  ["ห้ามขยี้ตาหรือการกิน 1 เม็ดทุกวัน. ห้ามขยี้ตาหรือการกลืน 2 เม็ดวันละ 2 ครั้ง. ห้ามล้างหน้าหรือการล้างด้วยน้ำ",
    thai, ["rub", "take", "rub", "swallow", "wash", "rinse"], [[0, 1, "หรือ"], [2, 3, "หรือ"], [4, 5, "หรือ"]],
    [[1, 1, "QD", undefined], [3, 2, "BID", undefined]], false]
] as const)("keeps the dependent Amount and its selected recurrence across hard boundaries: %s",
  (source, options, words, links, expectedAmounts, independentDose) => {
    const parsed = parseSig(source, options);
    expect(parsed.meta.leftoverText).toBeUndefined();
    const expectedDue = independentDose ? nextDueDoses(parseSig(control, options).fhirNext, due) : [];
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
      toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const wire = JSON.parse(JSON.stringify(input));
      const course = importCanonicalCourse(wire);
      expect(course.instruction).toBe(source);
      const rows = course.stages.flatMap(stage => stage.administrations);
      const graphs = rows.flatMap(row => row.syntax?.instructionGraph ? [row.syntax.instructionGraph] : []);
      const actions = graphs.flatMap(graph => graph.actions);
      expect(actions.map(action => [action.predicate.lemma, action.polarity]))
        .toEqual(words.map(lemma => [lemma, "negate"]));
      const actualLinks: [number, number, string][] = [];
      let offset = 0;
      for (const graph of graphs) {
        for (const link of graph.connectorSpans ?? []) {
          if (!link.actionEndpoints) continue;
          expect(source.slice(link.start, link.end)).toBe(link.text);
          expect(link.coordination).toBe(link.text === "และ" ? "conjunction" : "disjunction");
          actualLinks.push([offset + link.actionEndpoints.leftActionIndex, offset + link.actionEndpoints.rightActionIndex, link.text]);
        }
        offset += graph.actions.length;
      }
      expect(actualLinks).toEqual(links);
      const quantities = [];
      for (let i = 0; i < actions.length; i++) {
        const args = actions[i].args;
        const amount = args.find(arg => arg.role === "amount");
        const time = args.find(arg => arg.role === "time");
        const duration = args.find(arg => arg.role === "duration");
        if (!amount) {
          expect(time ?? duration).toBeUndefined();
          continue;
        }
        expect(amount.quantity?.unit).toBe("tab");
        if (duration) expect(duration.quantity?.unit).toBe("d");
        quantities.push([i, amount.quantity?.value, time?.normalized, duration?.quantity?.value]);
      }
      expect(quantities).toEqual(expectedAmounts);
      expect(rows.flatMap(row => row.amounts ?? []).map(amount => amount.quantity.value)).toEqual(independentDose ? [2] : []);
      expect(nextDueDoses(wire, due)).toEqual(expectedDue);
    }
  });
