import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig } from "../src";

describe("unresolved workflow Event ownership", () => {
  it.each([
  {
    "id": "fronted-clean-apply",
    "source": "After cleaning wound with saline, apply 1 g gel BID",
    "body": "After cleaning wound with saline",
    "prefix": "After cleaning wound"
  },
  {
    "id": "fronted-rinse-tablet",
    "source": "After rinsing with water, take 1 tablet daily",
    "body": "After rinsing with water",
    "prefix": "After rinsing"
  },
  {
    "id": "thai-face-material-original",
    "source": "หยอด 1 หยด หลังล้างหน้าด้วยน้ำสบู่ ที่ตาขวา วันละ 2 ครั้ง",
    "body": "หลังล้างหน้าด้วยน้ำสบู่",
    "prefix": "หลังล้างหน้า"
  },
  {
    "id": "thai-face-before",
    "source": "หยอด 1 หยด ก่อนล้างหน้าด้วยน้ำสบู่ ที่ตาซ้าย วันละ 2 ครั้ง",
    "body": "ก่อนล้างหน้าด้วยน้ำสบู่",
    "prefix": "ก่อนล้างหน้า"
  },
  {
    "id": "thai-face-saline",
    "source": "หยอด 1 หยด หลังล้างหน้าด้วยน้ำเกลือ ที่ตาซ้าย วันละ 2 ครั้ง",
    "body": "หลังล้างหน้าด้วยน้ำเกลือ",
    "prefix": "หลังล้างหน้า"
  },
  {
    "id": "thai-face-clean-water",
    "source": "หยอด 1 หยด หลังล้างหน้าด้วยน้ำสะอาด ที่ตาขวา วันละ 2 ครั้ง",
    "body": "หลังล้างหน้าด้วยน้ำสะอาด",
    "prefix": "หลังล้างหน้า"
  },
  {
    "id": "thai-face-clinic-solution",
    "source": "หยอด 1 หยด หลังล้างหน้าด้วยน้ำยาของคลินิก ที่ตาขวา วันละ 2 ครั้ง",
    "body": "หลังล้างหน้าด้วยน้ำยาของคลินิก",
    "prefix": "หลังล้างหน้า"
  },
  {
    "id": "thai-face-topical",
    "source": "ทา 1 กรัม หลังล้างหน้าด้วยน้ำสะอาด ที่ใบหน้า วันละ 2 ครั้ง",
    "body": "หลังล้างหน้าด้วยน้ำสะอาด",
    "prefix": "หลังล้างหน้า"
  }
])("retains one complete governed preparation: $id", ({ source, body, prefix }) => {
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    const start = source.indexOf(body), end = start + body.length;
    expect(start).toBeGreaterThanOrEqual(0);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const graph = members[0].syntax?.instructionGraph;
      const owned = graph?.opaqueSpans?.filter(span => start <= span.start && span.end <= end);
      expect(owned).toEqual([{ start, end, text: body }]);
      for (const action of graph?.actions ?? []) {
        if (action.predicate.semanticClass !== "administration") continue;
        expect(action.args.some(argument => argument.span &&
          start <= argument.span.start && argument.span.end <= end)).toBe(false);
      }
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        expect(text.split(body.toLowerCase())).toHaveLength(2);
        expect(text.split(prefix.toLowerCase())).toHaveLength(2);
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});
