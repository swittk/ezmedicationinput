import { describe, expect, it } from "vitest";

import * as release626347 from "../src/index";

describe("FULL6263473258 Release selected labels and effective timing", () => {
  const release626347Fixtures: any[] = [
  {
    "id": "B18-code-only-AM",
    "finding": "B18",
    "r5": [
      {
        "method": {
          "text": "Take"
        },
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          },
          "code": {
            "coding": [
              {
                "system": "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
                "code": "AM"
              }
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "additionalInstruction": [
          {
            "coding": [
              {
                "system": "http://snomed.info/sct",
                "code": "73775008",
                "display": "Morning"
              }
            ]
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Take"
              },
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                },
                "code": {
                  "coding": [
                    {
                      "system": "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
                      "code": "AM"
                    }
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "additionalInstruction": [
                {
                  "coding": [
                    {
                      "system": "http://snomed.info/sct",
                      "code": "73775008",
                      "display": "Morning"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "single-position",
      "position": "MORN",
      "instructionCode": "73775008",
      "singleClinicalPosition": true,
      "clock": null,
      "timingCode": "AM",
      "dose": {
        "value": 1,
        "unit": "tab"
      }
    },
    "callbackDefaults": true,
    "callbackLocales": [
      "en",
      "th"
    ]
  }
];

  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const query = {"orderedAt": "2027-01-01T00:00:00Z", "from": "2027-01-01T00:00:00Z", "timeZone": "UTC", "limit": 6, "eventClock": {"CM": "08:00", "CV": "18:00", "HS": "22:00", "MORN": "08:00"}, "frequencyDefaults": {"byFrequency": {"freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"]}}};
  for (const fixture of release626347Fixtures) it(fixture.id, () => {
    const fixtureBefore = structuredClone(fixture);
    const stock = fixture.provider ? release626347.getInstructionActionLocaleAdapter("th") : undefined;
    let selected: ReturnType<typeof release626347.getInstructionActionLocaleAdapter> | undefined;
    const modifierCalls: Array<{ args: unknown[]; after: unknown[]; arity: number; result: string }> = [];
    if (stock) {
      release626347.registerInstructionActionLocaleAdapter({ ...stock,
        bodySiteNominalModifiers: fixture.provider.mode === "missing" ? undefined : function(head: string, modifiers: readonly string[]) {
          const args = structuredClone(Array.from(arguments));
          const result = fixture.provider.mode === "sentinel" ? fixture.provider.result
            : fixture.provider.mode === "empty" ? ""
            : stock.bodySiteNominalModifiers!.call(this, head, modifiers);
          modifierCalls.push({ args, after: structuredClone(Array.from(arguments)),
            arity: arguments.length, result });
          return result;
        }
      });
      selected = release626347.getInstructionActionLocaleAdapter("th");
    }
    try {
      const parseOptions = structuredClone(fixture.parseOptions ?? {}), parseOptionsBefore = structuredClone(parseOptions);
      const parsed = fixture.source === undefined ? undefined : release626347.parseSig(fixture.source, parseOptions);
      const parsedBefore = parsed && structuredClone(parsed);
      const inputs: any[] = parsed
        ? [parsed.meta.canonical.course, fresh(release626347.toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]
        : fixture.r5
          ? [release626347.importCanonicalCourse(fresh(fixture.r5)), fresh(fixture.r5), fresh(fixture.r6)]
          : [release626347.importCanonicalCourse(fresh(fixture.r6)), fresh(release626347.toFhirR5Dosages(fresh(fixture.r6))), fresh(fixture.r6)];
      for (const input of inputs) {
        const before = structuredClone(input), course = release626347.importCanonicalCourse(input), courseBefore = structuredClone(course);
        const member = course.stages[0].administrations[0], expected = fixture.expected;
        const text = (locale: string, style: "short" | "long") =>
          release626347.formatSig(input, style, { locale, realizationMode: "normalized" });
        if (expected.dose) expect(member.amounts?.[0].quantity).toMatchObject(expected.dose);
        if (expected.kind === "site-modifier") {
          for (const style of ["short", "long"] as const) {
            expect(text("en", style)).toContain("hand only");
            const th = text("th", style);
            expect(th).toMatch(/(?<![\d.])1\s*g/u);
            if (expected.mode === "missing") {
              // No optional method: the complete authored nominal remains.
              expect(th).toContain("hand only");
              expect(th).not.toContain("มือเท่านั้น");
            } else if (expected.mode === "empty") {
              // A missing modifier fragment cannot veto the complete authored site.
              expect(th).toContain("hand only");
              expect(th).not.toContain("มือเท่านั้น");
            } else {
              const wording = expected.mode === "sentinel" ? fixture.provider.result : "มือเท่านั้น";
              expect(th.split(wording)).toHaveLength(2);
              if (expected.mode === "sentinel") expect(th).not.toContain("มือเท่านั้น");
            }
          }
        } else if (expected.kind === "single-position") {
          const projection = release626347.projectCanonicalCourse(course);
          for (const timing of [projection.fhir[0].timing, projection.fhirNext.step![0].component[0].timing]) {
            if (expected.timingCode) {
              expect(timing?.code?.coding).toContainEqual(expect.objectContaining({
                system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: expected.timingCode
              }));
            }
            if (fixture.r5?.[0].timing?.repeat?.when?.length)
              expect(timing?.repeat?.when).toStrictEqual(fixture.r5[0].timing.repeat.when);
            if (expected.clock) {
              if (fixture.r5?.[0].timing?.repeat?.when?.length) {
                expect(timing?.repeat?.timeOfDay).toBeUndefined();
                expect(timing?.repeat?.extension?.filter(item =>
                  item.url === "urn:ezmedicationinput:StructureDefinition:medication-timing-additional-clock"
                ).map(item => item.valueTime)).toStrictEqual([expected.clock]);
              } else expect(timing?.repeat?.timeOfDay).toStrictEqual([expected.clock]);
            }
          }
          const en = text("en", "long"), th = text("th", "long");
          expect(en.match(expected.position === "HS" ? /at bedtime/g : /in the morning/g)).toHaveLength(1);
          expect(th.match(expected.position === "HS" ? /ก่อนนอน/g : /ตอนเช้า/g)).toHaveLength(1);
          expect(en).toContain("1 tablet");
          expect(th).toContain("1 เม็ด");
          expect(en).toContain("once daily");
          expect(th).toContain("วันละครั้ง");
          if (expected.clock) {
            expect(en.match(/10:00 pm/g)).toHaveLength(1);
            expect(th.match(/22:00/g)).toHaveLength(1);
          }
          expect(text("en", "short")).toContain(expected.position);
          expect(text("th", "short")).toContain(expected.position === "HS" ? "ก่อนนอน" : "ตอนเช้า");
        } else if (expected.kind === "selected-site") {
          expect(member.syntax?.site?.i18n).toMatchObject(expected.i18n);
          expect(member.syntax?.site?.text).toBe("left eye");
          expect(member.syntax?.site?.coding?.code).toBe("81745001");
          for (const style of ["short", "long"] as const) {
            expect(text("en", style)).toContain("left eye");
            expect(text("en", style)).not.toContain("left left");
            expect(text("th", style)).toContain("ตาซ้าย");
          }
        } else if (expected.kind === "regional-site") {
          for (const style of ["short", "long"] as const) {
            const options = { realizationMode: "normalized" as const, ...structuredClone(fixture.formatOptions) };
            const optionsBefore = structuredClone(options);
            expect(release626347.formatSig(input, style, options).split(expected.wording)).toHaveLength(2);
            expect(options).toStrictEqual(optionsBefore);
          }
          let calls = 0;
          const returned = release626347.formatSig(input, "long", {
            locale: expected.locale, realizationMode: "normalized", i18n: {
              formatLong: context => {
                calls++;
                const clauseBefore = structuredClone(context.clause);
                expect(context.defaultText).toContain(expected.wording);
                expect(context.formatDefault("long")).toBe(context.defaultText);
                expect(context.clause).toStrictEqual(clauseBefore);
                return "Clinic-selected complete regional instruction.";
              }
            }
          });
          expect(calls).toBe(1);
          expect(returned).toBe("Clinic-selected complete regional instruction.");
        } else if (expected.kind === "expression") {
          for (const style of ["short", "long"] as const) {
            const th = text("th", style);
            expect(th).toContain("unevaluated dose expression: " + expected.detail);
          }
          expect(member.amounts?.[0].quantity).toBeUndefined();
          expect(member.amounts?.[0].expression).toStrictEqual(fixture.r6.step[0].component[0].doseAndRate[0].doseExpression);
          expect(release626347.nextDueDoses(input, structuredClone(query))).toStrictEqual([]);
          let error: any;
          try {
            release626347.calculateTotalUnits({ ...structuredClone(query), dosage: input, durationValue: 4, durationUnit: "d" });
          } catch (caught) { error = caught; }
          expect(error).toMatchObject({ code: "dose-expression-needs-evaluation",
            message: "The prescription contains a calculated dose/rate expression. Provide the evaluated patient-specific dose before calculating medication supply." });
        } else if (expected.kind === "selected-route") {
          expect(member.route).toMatchObject(fixture.r5[0].route);
          for (const style of ["short", "long"] as const) {
            const th = text("th", style);
            expect(th.split(expected.thai)).toHaveLength(2);
            expect(th).toContain("1 เม็ด");
            if (expected.wholeConcept) expect(th).not.toContain("ทางปากด้วยกระบอกที่ให้มา");
          }
          expect(release626347.hasUntranslatedText(input, "th")).toBe(false);
          // The chosen whole route also owns every default exposed to a custom formatter.
          for (const style of ["short", "long"] as const) {
            let calls = 0;
            const callback = (context: any) => {
              calls++;
              const clause = context.clause, clauseBefore = structuredClone(clause);
              const defaultText = context.defaultText, formatDefault = context.formatDefault;
              for (const value of [defaultText, context.formatDefault("short"), context.formatDefault("long")]) {
                expect(value.split(expected.thai)).toHaveLength(2);
                expect(value).toContain("1 เม็ด");
                if (expected.wholeConcept) expect(value).not.toContain("ทางปากด้วยกระบอกที่ให้มา");
              }
              expect(context.formatDefault(style)).toBe(defaultText);
              expect(context.clause).toBe(clause);
              expect(context.clause).toStrictEqual(clauseBefore);
              expect(context.defaultText).toBe(defaultText);
              expect(context.formatDefault).toBe(formatDefault);
              return "Clinic-selected complete route instruction.";
            };
            const options = { locale: "th", realizationMode: "normalized" as const,
              i18n: style === "short" ? { formatShort: callback } : { formatLong: callback } };
            const optionsBefore = { ...options, i18n: { ...options.i18n } };
            expect(release626347.formatSig(input, style, options)).toBe("Clinic-selected complete route instruction.");
            expect(calls).toBe(1);
            expect(options).toStrictEqual(optionsBefore);
          }
        }
        if (expected.kind !== "expression") {
          const amOnly = fixture.id === "B18-code-only-AM";
          const execution = structuredClone(query);
          if (amOnly) {
            execution.eventClock.MORN = "07:00";
            execution.frequencyDefaults.byFrequency["freq:1/d"] = ["09:00"];
          }
          const time = expected.position === "HS" ? "22:00:00" : amOnly ? "07:00:00" : "08:00:00";
          const due = ["01", "02", "03", "04", "05", "06"].map(day => "2027-01-" + day + "T" + time + "+00:00");
          expect(release626347.nextDueDoses(input, structuredClone(execution))).toStrictEqual(due);
          if (expected.position === "HS") {
            const earlier = { ...structuredClone(query), eventClock: { ...query.eventClock, HS: "21:00" } };
            const explicit = fixture.id === "O02-bedtime-clock";
            const expectedTimes = explicit ? due : due.map(value => value.replace("T22:", "T21:"));
            expect(release626347.nextDueDoses(input, earlier)).toStrictEqual(expectedTimes);
            expect(release626347.calculateTotalUnits({ ...earlier, dosage: input, durationValue: 4, durationUnit: "d" }))
              .toMatchObject({ totalUnits: 4, unit: expected.dose.unit, quantityKind: "scheduled" });
            const detailed = release626347.nextDueDosesDetailed(input, structuredClone(query));
            expect(detailed.map(dose => dose.time)).toStrictEqual(due);
            const origins = fixture.id === "O02-bedtime-clock"
              ? [{ kind: "anchor", code: "HS" }, { kind: "clock", clock: "22:00:00" }]
              : [{ kind: "anchor", code: "HS" }];
            for (const dose of detailed) {
              expect(dose.origins).toHaveLength(origins.length);
              expect(dose.origins).toEqual(expect.arrayContaining(origins));
            }
          }
          expect(release626347.calculateTotalUnits({ ...execution, dosage: input, durationValue: 4, durationUnit: "d" }))
            .toMatchObject({ totalUnits: 4, unit: expected.dose.unit, quantityKind: "scheduled" });
        }
        expect(input).toStrictEqual(before);
        expect(course).toStrictEqual(courseBefore);
      }
      if (stock) {
        if (fixture.provider.mode === "missing") expect(modifierCalls).toHaveLength(0);
        else {
          expect(modifierCalls.some(call => JSON.stringify(call.args) === JSON.stringify(["มือ", ["only"]]))).toBe(true);
          for (const call of modifierCalls) {
            expect(call.arity).toBe(2);
            expect(call.after).toStrictEqual(call.args);
            expect(typeof call.result).toBe("string");
          }
        }
      }
      if (parsed) expect(parsed).toStrictEqual(parsedBefore);
      expect(parseOptions).toStrictEqual(parseOptionsBefore);
    } finally {
      if (stock) {
        release626347.registerInstructionActionLocaleAdapter(stock);
        expect(release626347.getInstructionActionLocaleAdapter("th")).toStrictEqual(stock);
      }
    }
    expect(fixture).toStrictEqual(fixtureBefore);
  });
});
