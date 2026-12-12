import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
function q622901Views(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)];
}
function expectRightEyeException(option: string, locale: "en" | "th") {
  expect(option).toMatch(locale === "en"
    ? /right eye[^.;\n]*\bunless\s+(?:eye pain|pain in (?:the )?eye)(?=\s*(?:[.;)]|$))/iu
    : /ตาขวา[^.;\n]*เว้นแต่\s*ปวดตา(?=\s*(?:[.;)]|$))/u);
}

function q622901Alternatives(text: string, locale: "en" | "th") {
  const prefix = locale === "en" ? "Choose one: " : "เลือกอย่างใดอย่างหนึ่ง: ";
  expect(text.split(prefix)).toHaveLength(2);
  return text.split(prefix)[1].split(locale === "en" ? /\s+or\s+/iu : /\s+หรือ\s+/u);
}

describe("FULL622901 complete timing and successor owners", () => {
  it("B21 retains the right-eye exception inside each complete timing option", () => {
    const source = "Instill 1 drop in both eyes 30 minutes before or 60 minutes after breakfast; if eye pain, omit the right eye.";
    const parsed = parseSig(source), original = structuredClone(parsed);
    for (const input of q622901Views(parsed)) {
      const before = structuredClone(input), members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(4);
      expect(members.map(member => Boolean(member.predicate))).toEqual([false, false, true, true]);
      expect(members.map(member => member.target?.coding?.[0].code))
        .toEqual(["1290031003", "1290031003", "1290032005", "1290032005"]);
      for (const locale of ["en", "th"] as const) {
        const alternatives = q622901Alternatives(formatSig(input, "long", { locale, realizationMode: "normalized" }), locale);
        expect(alternatives).toHaveLength(2);
        for (const [index, option] of alternatives.entries()) {
          const timing = locale === "en"
            ? index === 0 ? /(?<![\d.])30 minutes before breakfast\b/iu : /(?<![\d.])(?:60 minutes|1 hour) after breakfast\b/iu
            : index === 0 ? /ก่อนอาหารเช้า\s*30\s*นาที(?=\s*(?:เว้นแต่|\)|$))/u
              : /หลังอาหารเช้า\s*(?:60\s*นาที|1\s*ชั่วโมง)(?=\s*(?:เว้นแต่|\)|$))/u;
          // Check each instillation, not an eye mentioned only in a withholding clause.
          const directions = option.match(locale === "en" ? /\bInstill\b[^.;,\n]*/giu : /หยอด[^.;,\n]*/gu) ?? [];
          if (directions.length === 1) {
            expect(directions[0]).toMatch(locale === "en"
              ? /\bleft eye and (?:the )?right eye\b/iu : /ตาซ้าย\s*ครั้งละ\s*1\s*หยด[^.;,\n]*และ\s*ตาขวา/u);
          } else {
            expect(directions).toHaveLength(2);
            expect(directions[1]).toMatch(locale === "en"
              ? /^Instill\s+1\s+drop\b[^.;,\n]*\bright eye\b/iu : /^หยอดตาขวา\s*ครั้งละ\s*1\s*หยด/u);
          }
          for (const direction of directions) {
            expect(direction.match(locale === "en" ? /\bdrops?\b/giu : /หยด/gu)).toHaveLength(1);
            expect(direction).toMatch(timing);
          }
          expect(option).toMatch(locale === "en"
            ? /\bInstill\s+1\s+drop\b[^.;\n]*\bleft eye\b/iu : /หยอดตาซ้าย\s*ครั้งละ\s*1\s*หยด/u);
          expect(option).not.toMatch(locale === "en"
            ? /\b(?:unless|if|except|omit|skip|withhold)\b[^.;\n]*\bleft eye\b/iu
            : /(?:เว้นแต่|ถ้า|หาก|งด)[^.;\n]*ตาซ้าย/u);
          expect(option.match(locale === "en" ? /\bunless\b/giu : /เว้นแต่/gu)).toHaveLength(1);
          const left = option.match(locale === "en"
            ? /left eye(?:(?!right eye|[.;\n]).)*/iu : /ตาซ้าย(?:(?!ตาขวา|[.;\n]).)*/u)?.[0];
          expect(left).not.toMatch(locale === "en" ? /\b(?:unless|if|except|omit|skip|pain)\b/iu
            : /เว้นแต่|ถ้า|หาก|งด|ปวดตา/u);
          expectRightEyeException(option, locale);
        }
      }
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
  });
});
