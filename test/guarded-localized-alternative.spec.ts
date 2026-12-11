import { expect, it } from "vitest";
import { formatSig, parseSig } from "../src";

it.each(["เช็ดหน้า", "เช็ดหน้า หลังเขย่าขวด", "ล้างมือ"])(
  "keeps an explicit alternative when the right row already contains its predicate after %s", left => {
    const parsed = parseSig("ถ้าผิวแดง " + left + " หรือถ้าปวด ให้หยุดยา", { locale: "th" });
    for (const view of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
      const text = formatSig(JSON.parse(JSON.stringify(view)), "long", {
        locale: "th", realizationMode: "normalized"
      });
      expect(text.split("หรือ")).toHaveLength(2);
      expect(text).toMatch(/ถ้าผิวแดง.*หรือ\s*ถ้าปวด.*หยุด/u);
    }
  }
);

it("preserves a guarded alternative with an unmarked imperative", () => {
  const parsed = parseSig("ถ้าผิวแดง เช็ดหน้า หลังเขย่าขวด หรือถ้าปวด หยุดยา", { locale: "th" });
  for (const view of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
    const text = formatSig(JSON.parse(JSON.stringify(view)), "long", {
      locale: "th", realizationMode: "normalized"
    });
    expect(text.split("หรือ")).toHaveLength(2);
  }
});

it("keeps a separately authored sentence boundary without a selected alternative", () => {
  const parsed = parseSig("ถ้าผิวแดง เช็ดหน้า. ถ้าปวด ให้หยุดยา", { locale: "th" });
  for (const view of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
    const text = formatSig(JSON.parse(JSON.stringify(view)), "long", {
      locale: "th", realizationMode: "normalized"
    });
    expect(text).not.toContain("หรือ");
    expect(text).toContain("ถ้าปวด");
  }
});

it.each([
  "If irritated, avoid contact with eyes or wash hands",
  "If irritated, wash hands or avoid contact with eyes",
  "Avoid contact with eyes or stop and call a doctor",
  "Avoid contact with water or rinse with water"
])("joins the two selected affirmative actions across warning status in %s", source => {
  const parsed = parseSig(source, { locale: "en" });
  for (const view of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
    const text = formatSig(JSON.parse(JSON.stringify(view)), "long", {
      locale: "en", realizationMode: "normalized"
    });
    expect(text.split(" or ")).toHaveLength(2);
  }
});

it.each(["Avoid contact with the eyes then rinse with water", "Avoid contact with the eye after use"])(
  "keeps the complete anatomical complement inside the warning in %s", source => {
    const parsed = parseSig(source, { locale: "en" });
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.site).toBeUndefined();
    expect(clause.dose).toBeUndefined();
    expect(clause.instructionGraph!.actions[0].args).toContainEqual(expect.objectContaining({
      role: "site", conceptId: "eye", relation: "with"
    }));
    for (const view of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
      const text = formatSig(JSON.parse(JSON.stringify(view)), "long", {
        locale: "en", realizationMode: "normalized"
      });
      expect(text).not.toMatch(/instill|take with/i);
      expect(text).toContain("contact with the eye");
    }
  }
);

const choice = "1 tablet now, may repeat dose after 6 hours or call the clinic";

it.each([
  choice,
  "Take 1 tablet now, can repeat the dose after 6 hours or call the clinic",
  "1 tablet now may repeat dose after 6 hours or call the clinic",
  "กิน 1 เม็ดทันที อาจกินซ้ำขนาดยาหลัง 6 ชั่วโมง หรือโทรหาแพทย์"
])("preserves the selected alternative after a localized modal row in %s", source => {
  const parsed = parseSig(source);
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const view = structuredClone(input);
    const before = JSON.stringify(view);
    const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
    expect(en).toMatch(/repeat .*dose after 6 hours or call/i);
    expect(en.split(" or ")).toHaveLength(2);
    expect(th).toMatch(/ซ้ำ.*6 ชั่วโมง\s*หรือ\s*โทร/u);
    expect(th.split("หรือ")).toHaveLength(2);
    expect(JSON.stringify(view)).toBe(before);
  }
});
