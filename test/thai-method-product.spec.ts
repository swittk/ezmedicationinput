import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig } from "../src";
import { lexInput } from "../src/lexer/lex";

it.each([
  ["สอดยาเหน็บ 1 เม็ด ทางทวารหนัก ก่อนนอน เมื่อท้องผูก", "rectal", true],
  ["สอดยาเหน็บช่องคลอด 1 เม็ด ก่อนนอน 7 คืน", "vaginal", false]
] as const)("keeps the method and complete Thai product at their own source boundaries: %s", (source, route, prn) => {
  const tokens = lexInput(source, { locale: "th" });
  expect(tokens[0]).toMatchObject({ original: "สอด", sourceStart: 0, sourceEnd: 3 });
  expect(tokens[1]).toMatchObject({ original: prn ? "ยาเหน็บ" : "ยาเหน็บช่องคลอด", sourceStart: 3 });
  const parsed = parseSig(source, { locale: "th" });
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const member = members[0];
    expect(member.method?.text).toBe("Insert");
    expect(member.route?.text).toBe(route);
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(member.schedule?.recurrence?.anchors).toEqual(["HS"]);
    expect(Boolean(member.asNeeded)).toBe(prn);
    if (!prn) {
      const duration = member.schedule?.recurrence?.courseLength;
      expect(duration?.value).toBe(7);
      expect(duration?.code ?? duration?.unit).toBe("d");
      expect(nextDueDoses(input, { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
        timeZone: "UTC", eventClock: { HS: "21:00" }, limit: 8 })).toHaveLength(7);
    }
  }
});
