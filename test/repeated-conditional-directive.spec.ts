import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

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
