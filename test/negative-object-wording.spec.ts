import { expect, it } from "vitest";
import { formatSig, parseSig } from "../src/index";

it.each([
  ["ห้ามแปะแผ่นแปะถ้ามีผื่น", "Do not apply patch if rash.", "ห้ามแปะแผ่นแปะถ้ามีผื่น."],
  ["ห้ามแปะ", "Do not apply patch.", "ห้ามแปะ."],
  ["Do not apply the gel to broken skin", "Do not apply gel to broken skin.", "ห้ามทาเจลไปยังผิวหนังที่มีแผล."],
  ["Do not apply the gel to broken skin before use", "Do not apply gel to broken skin before use.",
    "ห้ามทาเจลไปยังผิวหนังที่มีแผลก่อนใช้."],
  ["Do not apply the gel thinly to broken skin", "Do not apply gel thinly to broken skin.",
    "ห้ามทาเจลบางๆไปยังผิวหนังที่มีแผล."],
  ["Do not spread cream on broken skin", "Do not spread cream on broken skin.", "ห้ามเกลี่ยครีมบนผิวหนังที่มีแผล."],
  ["Do not apply to broken skin", "Do not apply to broken skin.", "ห้ามทาไปยังผิวหนังที่มีแผล."]
])("renders the selected product once in %s", (source, en, th) => {
  const parsed = parseSig(source, { locale: "th" });
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const copy = JSON.parse(JSON.stringify(view));
    expect(formatSig(copy, "long", { locale: "en", realizationMode: "normalized" })).toBe(en);
    expect(formatSig(copy, "long", { locale: "th", realizationMode: "normalized" })).toBe(th);
  }
});
