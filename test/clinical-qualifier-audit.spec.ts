import { expect, it } from "vitest";
import {
  AdviceArgumentRole, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, projectCanonicalCourse, toFhirR5Dosages
} from "../src";
import type { EzDosage, FhirR6DosageInstruction } from "../src/types";

function wire<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

function checkSuccessor(source: string, frequency: 1 | 2) {
  const parsed = parseSig(source), original = structuredClone(parsed);
  const native = parsed.meta.canonical.course!, projected = projectCanonicalCourse(native);
  for (const input of [native, wire(projected.fhir), wire(projected.fhirNext)]) {
    const before = structuredClone(input);
    const { stages } = importCanonicalCourse(input);
    expect(stages).toHaveLength(2);
    const first = stages[0].administrations, second = stages[1].administrations;
    expect(first.map(member => member.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["PCM"]]);
    expect(first.map(member => member.schedule?.recurrence?.offset)).toEqual([30, 60]);
    expect(first.map(member => member.amounts?.[0].quantity?.value)).toEqual([1, 1]);
    const [a, b] = first.map(member => member.choice!);
    expect(a.groupId).toBe(b.groupId);
    expect(a.branchId).not.toBe(b.branchId);
    expect(second).toHaveLength(frequency === 1 ? 2 : 1);
    for (const member of second) {
      expect(member.schedule?.recurrence?.frequency).toBe(frequency);
      expect(member.amounts).toMatchObject([{ quantity: { value: 2, unit: "tab" } }]);
    }
    for (const [i, choice] of [a, b].entries()) {
      if (frequency === 1) expect(second[i].choice).toEqual(choice);
      else {
        expect(second[0].choice).toBeUndefined();
        expect(second[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
      }
      const query = {
        orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-08T00:00:00Z",
        timeZone: "UTC", eventClock: { CM: "08:00" }, limit: frequency + 1,
        alternativeChoices: { [choice.groupId]: choice.branchId },
        config: { frequencyDefaults: { byCode: { BID: ["09:00", "17:00"] } } }
      };
      const expected = frequency === 2
        ? ["2027-01-08T09:00:00+00:00", "2027-01-08T17:00:00+00:00", "2027-01-09T09:00:00+00:00"]
        : i === 0
          ? ["2027-01-08T07:30:00+00:00", "2027-01-09T07:30:00+00:00"]
          : ["2027-01-08T09:00:00+00:00", "2027-01-09T09:00:00+00:00"];
      const due = nextDueDosesDetailed(input, query);
      expect(due.map(dose => dose.time)).toEqual(expected);
      for (const dose of due)
        expect(dose.administration.amounts).toMatchObject([{ quantity: { value: 2, unit: "tab" } }]);
    }
    expect(input).toStrictEqual(before);
  }
  expect(parsed).toStrictEqual(original);
}

it("continues each selected daily breakfast time on January 9 without an extra dose", () => {
  checkSuccessor("Take 1 tablet 30 minutes before or 1 hour after breakfast for 7 days, then take 2 tablets daily at the same times", 1);
});

it("continues twice daily at 09:00 on January 9 after the 17:00 dose", () => {
  checkSuccessor("Take 1 tablet 30 minutes before or 1 hour after breakfast for 7 days, then take 2 tablets twice daily at the same times", 2);
});

function checkDrops(r5: EzDosage[], r6: FhirR6DosageInstruction, each: boolean, translated: boolean) {
  const original = structuredClone([r5, r6]);
  for (const input of [importCanonicalCourse(wire(r5)), r5, r6]) {
    const before = structuredClone(input);
    const [member] = importCanonicalCourse(input).stages[0].administrations;
    expect(member.amounts?.[0].range).toMatchObject({
      low: { value: 1, unit: "drop" }, high: { value: 2, unit: "drop" }
    });
    expect(member.doseAllocation).toBe(each ? "per-target" : "total");
    expect(member.target?.coding).toEqual(r5[0].site!.coding);
    for (const style of ["short", "long"] as const) {
      const en = formatSig(input, style, { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, style, { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/(?:^|[^\d.])1\s*(?:to|[–-])\s*2(?![\d.])/u);
      if (translated) expect(en).toContain("ophthalmic drops");
      if (each) {
        expect(en).toContain("each eye");
        expect(en).not.toContain("across 2 sites");
        expect(th).toContain("ตาข้างละ");
      } else {
        expect(en).toMatch(/\bboth eyes\b/i);
        expect(en).not.toMatch(/\beach eye\b/i);
        expect(th).toContain("ตาทั้งสองข้าง");
        expect(th).not.toContain("ตาข้างละ");
      }
    }
    expect(input).toStrictEqual(before);
  }
  expect([r5, r6]).toStrictEqual(original);
}

it("shows the translated drop range in each eye in both preview lengths", () => {
  const r5: EzDosage[] = [
    {
      id: "release-clinic-row",
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      method: { text: "Instill" },
      site: {
        text: "both eyes",
        coding: [{ system: "http://snomed.info/sct", code: "40638003", display: "Both eyes" }]
      },
      doseAndRate: [
        {
          doseRange: {
            low: {
              value: 1,
              unit: "drop",
              _unit: {
                id: "selected-clinic-unit",
                extension: [
                  {
                    url: "http://hl7.org/fhir/StructureDefinition/translation",
                    extension: [
                      { url: "lang", valueCode: "en" },
                      { url: "content", valueString: "ophthalmic drops" }
                    ]
                  }
                ]
              }
            },
            high: {
              value: 2,
              unit: "drop",
              _unit: {
                id: "selected-clinic-unit",
                extension: [
                  {
                    url: "http://hl7.org/fhir/StructureDefinition/translation",
                    extension: [
                      { url: "lang", valueCode: "en" },
                      { url: "content", valueString: "ophthalmic drops" }
                    ]
                  }
                ]
              }
            }
          }
        }
      ],
      modifierExtension: [
        {
          url: "urn:ezmedicationinput:StructureDefinition:medication-dose-allocation",
          valueCode: "per-target"
        }
      ]
    }
  ];
  const r6: FhirR6DosageInstruction = {
    step: [
      {
        component: [
          {
            id: "release-clinic-row",
            timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
            method: { text: "Instill" },
            site: {
              concept: {
                text: "both eyes",
                coding: [{ system: "http://snomed.info/sct", code: "40638003", display: "Both eyes" }]
              }
            },
            doseAndRate: [
              {
                doseRange: {
                  low: {
                    value: 1,
                    unit: "drop",
                    _unit: {
                      id: "selected-clinic-unit",
                      extension: [
                        {
                          url: "http://hl7.org/fhir/StructureDefinition/translation",
                          extension: [
                            { url: "lang", valueCode: "en" },
                            { url: "content", valueString: "ophthalmic drops" }
                          ]
                        }
                      ]
                    }
                  },
                  high: {
                    value: 2,
                    unit: "drop",
                    _unit: {
                      id: "selected-clinic-unit",
                      extension: [
                        {
                          url: "http://hl7.org/fhir/StructureDefinition/translation",
                          extension: [
                            { url: "lang", valueCode: "en" },
                            { url: "content", valueString: "ophthalmic drops" }
                          ]
                        }
                      ]
                    }
                  }
                }
              }
            ],
            modifierExtension: [
              {
                url: "urn:ezmedicationinput:StructureDefinition:medication-dose-allocation",
                valueCode: "per-target"
              }
            ]
          }
        ]
      }
    ]
  };
  checkDrops(r5, r6, true, true);
});

it("keeps a translated total range across both eyes in both preview lengths", () => {
  const r5: EzDosage[] = [
    {
      id: "release-clinic-row",
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      method: { text: "Instill" },
      site: {
        text: "both eyes",
        coding: [{ system: "http://snomed.info/sct", code: "40638003", display: "Both eyes" }]
      },
      doseAndRate: [
        {
          doseRange: {
            low: {
              value: 1,
              unit: "drop",
              _unit: {
                id: "selected-clinic-unit",
                extension: [
                  {
                    url: "http://hl7.org/fhir/StructureDefinition/translation",
                    extension: [
                      { url: "lang", valueCode: "en" },
                      { url: "content", valueString: "ophthalmic drops" }
                    ]
                  }
                ]
              }
            },
            high: {
              value: 2,
              unit: "drop",
              _unit: {
                id: "selected-clinic-unit",
                extension: [
                  {
                    url: "http://hl7.org/fhir/StructureDefinition/translation",
                    extension: [
                      { url: "lang", valueCode: "en" },
                      { url: "content", valueString: "ophthalmic drops" }
                    ]
                  }
                ]
              }
            }
          }
        }
      ],
      modifierExtension: [
        {
          url: "urn:ezmedicationinput:StructureDefinition:medication-dose-allocation",
          valueCode: "total"
        }
      ]
    }
  ];
  const r6: FhirR6DosageInstruction = {
    step: [
      {
        component: [
          {
            id: "release-clinic-row",
            timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
            method: { text: "Instill" },
            site: {
              concept: {
                text: "both eyes",
                coding: [{ system: "http://snomed.info/sct", code: "40638003", display: "Both eyes" }]
              }
            },
            doseAndRate: [
              {
                doseRange: {
                  low: {
                    value: 1,
                    unit: "drop",
                    _unit: {
                      id: "selected-clinic-unit",
                      extension: [
                        {
                          url: "http://hl7.org/fhir/StructureDefinition/translation",
                          extension: [
                            { url: "lang", valueCode: "en" },
                            { url: "content", valueString: "ophthalmic drops" }
                          ]
                        }
                      ]
                    }
                  },
                  high: {
                    value: 2,
                    unit: "drop",
                    _unit: {
                      id: "selected-clinic-unit",
                      extension: [
                        {
                          url: "http://hl7.org/fhir/StructureDefinition/translation",
                          extension: [
                            { url: "lang", valueCode: "en" },
                            { url: "content", valueString: "ophthalmic drops" }
                          ]
                        }
                      ]
                    }
                  }
                }
              }
            ],
            modifierExtension: [
              {
                url: "urn:ezmedicationinput:StructureDefinition:medication-dose-allocation",
                valueCode: "total"
              }
            ]
          }
        ]
      }
    ]
  };
  checkDrops(r5, r6, false, true);
});

it("shows the stock drop range in each eye in both preview lengths", () => {
  const r5: EzDosage[] = [
    {
      id: "release-clinic-row",
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      method: { text: "Instill" },
      site: {
        text: "both eyes",
        coding: [{ system: "http://snomed.info/sct", code: "40638003", display: "Both eyes" }]
      },
      doseAndRate: [{ doseRange: { low: { value: 1, unit: "drop" }, high: { value: 2, unit: "drop" } } }],
      modifierExtension: [
        {
          url: "urn:ezmedicationinput:StructureDefinition:medication-dose-allocation",
          valueCode: "per-target"
        }
      ]
    }
  ];
  const r6: FhirR6DosageInstruction = {
    step: [
      {
        component: [
          {
            id: "release-clinic-row",
            timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
            method: { text: "Instill" },
            site: {
              concept: {
                text: "both eyes",
                coding: [{ system: "http://snomed.info/sct", code: "40638003", display: "Both eyes" }]
              }
            },
            doseAndRate: [{ doseRange: { low: { value: 1, unit: "drop" }, high: { value: 2, unit: "drop" } } }],
            modifierExtension: [
              {
                url: "urn:ezmedicationinput:StructureDefinition:medication-dose-allocation",
                valueCode: "per-target"
              }
            ]
          }
        ]
      }
    ]
  };
  checkDrops(r5, r6, true, false);
});

function checkSite(row: EzDosage) {
  const before = structuredClone(row);
  const native = importCanonicalCourse(row);
  const projection = projectCanonicalCourse(native);
  for (const input of [native, wire(row), wire(projection.fhirNext)]) {
    const saved = structuredClone(input);
    const { stages } = importCanonicalCourse(input);
    expect(stages).toHaveLength(1);
    const members = stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].siteReference).toStrictEqual(before.siteReference);
    expect(members[0].siteReference?.reference).toBe("BodyStructure/selected-target");
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
    for (const style of ["short", "long"] as const)
      expect(formatSig(input, style, { locale: "th", realizationMode: "normalized" }))
        .toContain("บริเวณผิวหนังที่เลือก");
    expect(input).toStrictEqual(saved);
  }
  expect(row).toStrictEqual(before);
}

it("keeps the translated site reference and clinic annotation through R6", () => {
  checkSite({
    method: { text: "Apply" },
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } },
    doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
    siteReference: {
      reference: "BodyStructure/selected-target",
      _display: {
        extension: [
          {
            url: "http://hl7.org/fhir/StructureDefinition/translation",
            extension: [{ url: "lang", valueCode: "th" }, { url: "content", valueString: "บริเวณผิวหนังที่เลือก" }]
          }
        ]
      },
      extension: [{ url: "urn:clinic:full627159-note", valueString: "retain the authored annotation" }]
    }
  });
});

it("keeps the scalar site reference and clinic annotation through R6", () => {
  checkSite({
    method: { text: "Apply" },
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } },
    doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
    siteReference: {
      reference: "BodyStructure/selected-target",
      display: "บริเวณผิวหนังที่เลือก",
      extension: [{ url: "urn:clinic:full627159-note", valueString: "retain the authored annotation" }]
    }
  });
});

function checkWindow(source: string, reverse: boolean, weeks: boolean, lead: boolean) {
  const parsed = parseSig(source), saved = structuredClone(parsed);
  const inputs = [
    wire(parsed.meta.canonical.course!),
    wire(toFhirR5Dosages(parsed.fhir, parsed.course)),
    wire(parsed.fhirNext)
  ];
  for (const input of inputs) {
    const before = structuredClone(input);
    const { stages } = importCanonicalCourse(input);
    expect(stages).toHaveLength(1);
    const members = stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].schedule).toBeUndefined();
    const actions = members[0].syntax!.instructionGraph!.actions;
    expect(actions).toHaveLength(1);
    expect(actions[0].predicate.lemma).toBe("reinsert");
    const args = actions[0].args;
    expect(args.find(arg => arg.role === AdviceArgumentRole.Object)?.text).toBe("the ring");
    const times = args.filter(arg => arg.role === AdviceArgumentRole.Time);
    expect(times.map(arg => [arg.relation, arg.normalized])).toEqual(reverse
      ? [["before", "08:00:00"], ["after", "06:00:00"]]
      : [["after", "06:00:00"], ["before", "08:00:00"]]);
    expect(times[0].quantity).toEqual(lead ? { value: 2, unit: "h" } : undefined);
    expect(times[1].quantity).toBeUndefined();
    const durations = args.filter(arg => arg.role === AdviceArgumentRole.Duration);
    expect(durations.map(arg => arg.quantity)).toEqual(weeks ? [{ value: 3, unit: "wk" }] : []);
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(en.match(/after 06:00/g)).toHaveLength(1);
    expect(en.match(/before 08:00/g)).toHaveLength(1);
    if (weeks) {
      expect(en).toMatch(/reinsert the ring for 3 weeks/i);
      expect(en.match(/\b3 weeks\b/gi)).toHaveLength(1);
    } else expect(en).not.toMatch(/\bweeks?\b/i);
    expect(input).toStrictEqual(before);
  }
  expect(parsed).toStrictEqual(saved);
}

it("keeps the two clock limits on reinsert without adding a course", () => {
  checkWindow("Reinsert the ring after 6 am and before 8 am", false, false, false);
});

it("keeps the reversed reinsert clock limits free of a course", () => {
  checkWindow("Reinsert the ring before 8 am and after 6 am", true, false, false);
});

it("renders three weeks on reinsert alongside both clock limits", () => {
  checkWindow("Reinsert the ring after 6 am and before 8 am for 3 weeks", false, true, false);
});

it("keeps a two-hour offset separate from any reinsert course", () => {
  checkWindow("Reinsert the ring 2 hours after 6 am and before 8 am", false, false, true);
});
