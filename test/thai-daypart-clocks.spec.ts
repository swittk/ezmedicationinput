import { expect, it } from "vitest";
import { parseSig } from "../src";
import { tokenize } from "../src/parser";

it.each([
  ["8 โมงเช้า", [["08:00:00"]]],
  ["๘.๓๐ โมงเช้า", [["08:30:00"]]],
  ["๘โมงเช้าและ๖โมงเย็น", [["08:00:00", "18:00:00"]]],
  ["8โมงเช้าหรือ6โมงเย็น", [["08:00:00"], ["18:00:00"]]],
  ["5.30 โมงเย็น", [["17:30:00"]]],
  ["เวลา 8โมงเช้าทุกวัน", [["08:00:00"]]]
] as const)("retains the qualified clock in %s", (words, expected) => {
  const source = "กิน 1 เม็ด " + words;
  const p = parseSig(source, { locale: "th" });
  expect(p.meta.leftoverText).toBeFalsy();
  expect(p.fhirNext.renderedInstruction).toBe(source);
  expect(p.fhir.map(d => d.timing?.repeat?.timeOfDay)).toEqual(expected);
});

it("keeps the meal choice separate from an authored hour", () => {
  const p = parseSig("กิน 1 เม็ด ก่อนอาหารเช้าหรือ 8 โมงเช้า", { locale: "th" });
  expect(p.meta.leftoverText).toBeFalsy();
  expect(p.fhir).toHaveLength(2);
  expect(p.fhir[0].timing?.repeat?.when).toEqual(["ACM"]);
  expect(p.fhir[1].timing?.repeat?.timeOfDay).toEqual(["08:00:00"]);
});

it("preserves both surface ranges in a compact window", () => {
  const source = "8โมงเช้าถึง6โมงเย็น";
  const words = tokenize(source, { locale: "th" });
  expect(words.map(t => source.slice(t.sourceStart, t.sourceEnd))).toEqual(["8โมงเช้า", "ถึง", "6โมงเย็น"]);
  expect(words[0].canonical).toBe("8am");
  expect(words[2].canonical).toBe("6pm");
});

it.each(["8 โมง", "4 โมงเช้า", "18 โมงเย็น", "1/8 โมงเช้า", "8:70 โมงเช้า", "25:08 โมงเช้า",
  "8 โมงเช้าครึ่ง", "8 โมงเช้า 30 นาที", "ทุก 8 ชั่วโมง"])("does not invent a clock for %s", tail => {
  const p = parseSig("กิน 1 เม็ด " + tail, { locale: "th" });
  for (const d of p.fhir) expect(d.timing?.repeat?.timeOfDay).toBeUndefined();
});
