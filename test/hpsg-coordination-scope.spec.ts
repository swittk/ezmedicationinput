import { observeSelectedRegimen } from "./helpers/selected-regimen";
import { selectedUtteranceSourceMembers } from "../src/hpsg/utterance-model";
import type { NextDueDoseConfig } from "../src/types";
import { parseAdditionalInstructions } from "../src/advice";
import { medicationConditionLexicalFeatures } from "../src/medication-condition";
import { siteLexicalRule } from "../src/hpsg/rules/site-rules";
import { AdviceArgumentRole, AdviceForce, AdviceModality, AdvicePolarity, AdviceRelation, AdviceFrame, EventTiming, FhirDayOfWeek, FhirPeriodUnit, RouteCode } from "../src/types";
import { describe, expect, it } from 'vitest';
import {
  calculateTotalUnits, evaluateMedicationCondition, getDosageCondition, getDosageExcludedDates, getDosageExcludedWeekdays,
  formatSig, importCanonicalCourse, projectCanonicalCourse, lintSig, nextDueDoses, toDosageDetails, toFhirR5Dosages, getMedicationInstructionAction, parseSig as parsePublicSig,
  getAdviceLocaleAdapter, registerAdviceLocaleAdapter, registerMedicationLocaleDetector
} from '../src/index';
import { canonicalToFhir } from '../src/fhir';
import { parseInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { courseToR5 } from '../src/adapters/canonical-course';
import { shiftCanonicalSigClauses } from '../src/ir';
import { ParserState } from '../src/parser-state';
import { calendarExclusionLexicalRule, matchCalendarExclusion } from '../src/hpsg/rules/condition-rules';
import { compactMaximumPeriodAt, maximumDosePeriodAt, type HpsgClauseContext } from '../src/hpsg/rule-context';
import {
  parseClauseSign,
  parseClauseState, tokenize
} from '../src/parser';
import { createBoundaryPlan, takeBoundaryParsedState } from '../src/regimen/planner';
import { unifySynsem } from "../src/hpsg/unification";
import { HPSG_TYPE_SYSTEM, validateFeatureStructure } from "../src/hpsg/type-system";
import type { BoundaryPlan, HpsgClinicalAdjunctFeature, HpsgInstructionFeature } from '../src/hpsg/signature';
import { parseMedicationGuard, parseMedicationGuards } from '../src/hpsg/constructions';
import { parseSig, parseSigAsync } from './helpers/r5-parser';
import { getMedicationLexerLocalePack, registerMedicationLexerLocalePack } from "../src/lexer/locale";

const source = 'instill 1 drop in left eye and 2 drops in right eye twice daily';


function expectBid(items: ReturnType<typeof parseSig>['items']): void {
  expect(items).toHaveLength(2);
  expect(items.map(item => item.fhir.site?.text)).toEqual(['left eye', 'right eye']);
  expect(items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1, 2]);
  for (const item of items) {
    expect(item.fhir.timing?.repeat).toMatchObject({
      frequency: 2,
      period: 1,
      periodUnit: 'd'
    });
  }
}

describe('HPSG coordination cadence scope', () => {
  it("rebases a method's independent source evidence along with the clause evidence", () => {
    const state = parseClauseState("Take 1 tablet BID");
    const method = state.primaryClause.method;
    expect(method?.text).toBeTruthy();
    method!.evidence = [{
      rule: "hpsg.lex.method", spans: [{ start: 0, end: 4, text: "Take" }]
    }];
    shiftCanonicalSigClauses([state.primaryClause], 31, new WeakSet<object>());
    expect(method!.evidence?.[0].spans[0]).toMatchObject({
      start: 31, end: 35, text: "Take"
    });
  });

  it("inherits coordinated sites without fabricating source spans in a later dosing segment", async () => {
    const source = "Apply 1 g to scalp and forehead BID, then 2 g BID";
    const groupText = "scalp and forehead";
    const donorStart = source.indexOf(groupText);
    for (const parsed of [parseSig(source), await parseSigAsync(source)]) {
      expect(parsed.items).toHaveLength(4);
      expect(parsed.items.map(item => item.fhir.site?.text))
        .toEqual(["scalp", "forehead", "scalp", "forehead"]);
      expect(parsed.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value))
        .toEqual([1, 1, 2, 2]);
      const donor = parsed.items[0].meta.canonical.clauses[0].administrationTargetGroup!;
      const carried = parsed.items[2].meta.canonical.clauses[0].administrationTargetGroup!;
      expect(donor.range).toEqual({ start: donorStart, end: donorStart + groupText.length });
      expect(donor.targets.map(target => source.slice(target.range!.start, target.range!.end)))
        .toEqual(["scalp", "forehead"]);
      expect(carried.sourceText).toBe(groupText);
      // The Site remains grounded in the authored group. The recipient
      // supplies its own Amount and cadence and has no new Site tokens.
      expect(carried.range).toEqual(donor.range);
      expect(carried.targets.map(target => target.range)).toEqual(donor.targets.map(target => target.range));
      expect(carried.targets.map(target => target.coding?.code)).toEqual(["41695006", "52795006"]);
      for (const [index, target] of carried.targets.entries()) {
        const recipient = parsed.items[index + 2].meta.canonical.clauses[0];
        expect(recipient.span).toEqual({ start: source.indexOf("2 g BID"), end: source.length });
        expect(source.slice(recipient.span!.start, recipient.span!.end)).toBe(recipient.rawText);
        expect(carried.range!.end).toBeLessThanOrEqual(recipient.span!.start);
        expect(source.slice(target.range!.start, target.range!.end)).toBe(["scalp", "forehead"][index]);
        expect(recipient.site?.range).toEqual(target.range);
        expect(recipient.site?.coding?.code).toBe(target.coding!.code);
      }
      expect(carried.targets.every(target => target.evidence === undefined)).toBe(true);
      expect(carried.targets.map(target => target.coding?.code))
        .toEqual(donor.targets.map(target => target.coding?.code));
      expect(carried).not.toBe(donor);
      expect(carried.targets[0]).not.toBe(donor.targets[0]);
      expect(parsed.items[2].meta.canonical.clauses[0].rawText).toBe("2 g BID");
    }
  });

  it('builds typed administration-target atoms before canonical and FHIR projection', () => {
    const input = 'apply to scalp and forehead bid';
    const sign = parseClauseSign(input);
    expect(sign?.synsem.valence.site?.coordination).toMatchObject({
      coordination: 'conjunction',
      sourceText: 'scalp and forehead',
      range: { start: input.indexOf('scalp'), end: input.indexOf('forehead') + 8 },
      targets: [
        { text: 'scalp', coding: { code: '41695006' } },
        { text: 'forehead', coding: { code: '52795006' } }
      ]
    });

    const state = parseClauseState(input);
    expect(state.primaryClause.administrationTargetGroup).toMatchObject({
      coordination: 'conjunction',
      sourceText: 'scalp and forehead'
    });
    expect(state.primaryClause.leftovers).toEqual([]);

    const parsed = parseSig(input);
    expect(parsed.items.map(item => item.fhir.site?.text)).toEqual(['scalp', 'forehead']);
    expect(parsed.items.every(item =>
      item.meta.canonical.clauses[0].rawText === input &&
      item.meta.canonical.clauses[0].administrationTargetGroup?.targets.length === 2
    )).toBe(true);
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(lintSig(input).issues).toEqual([]);
  });

  it('owns repeated Thai bilateral target lists before timing-anchor coordination', async () => {
    const input =
      'หยอดตาขวาและตาซ้าย ครั้งละ 1 หยด เวลา 08:00 และ ' +
      'หยอดตาขวาและตาซ้าย ครั้งละ 1 หยด เวลา 20:00';
    const { sign } = observeSelectedRegimen(input, { locale: 'th' });
    const members = selectedUtteranceSourceMembers(sign)!;
    expect(members).toHaveLength(2);
    const siteText = 'ตาขวาและตาซ้าย';
    expect(members.map(member => member.synsem.valence.site?.coordination?.range)).toEqual(
      [input.indexOf(siteText), input.lastIndexOf(siteText)]
        .map(start => ({ start, end: start + siteText.length }))
    );
    expect(members.map(member => member.synsem.valence.site?.coordination))
      .toEqual([
        expect.objectContaining({ coordination: 'conjunction', sourceText: 'ตาขวาและตาซ้าย' }),
        expect.objectContaining({ coordination: 'conjunction', sourceText: 'ตาขวาและตาซ้าย' })
      ]);
    const utterance = sign.synsem.cont.utterance!;
    expect([...utterance.links, ...utterance.members.flatMap(member => member.daughterLinks ?? [])]
      .map(link => link.kind)).toEqual(['coordination']);

    const check = (result: ReturnType<typeof parseSig>) => {
      // A wire row may retain one authored clock or group both clocks. The
      // two native source members above, and each eye's dose at each clock,
      // are the clinical contract; row consolidation is not.
      for (const item of result.items)
        expect(item.fhir.timing?.repeat?.timeOfDay?.length ?? 0).toBeGreaterThan(0);
      const administrations = result.items.flatMap(item =>
        (item.fhir.timing?.repeat?.timeOfDay ?? []).map(clock => ({
          site: item.fhir.site?.text,
          dose: item.fhir.doseAndRate?.[0]?.doseQuantity?.value,
          unit: item.fhir.doseAndRate?.[0]?.doseQuantity?.unit,
          clock
        }))).sort((a, b) => String(a.site).localeCompare(String(b.site)) ||
          a.clock.localeCompare(b.clock));
      expect(administrations).toEqual([
        { site: 'left eye', dose: 1, unit: 'drop', clock: '08:00:00' },
        { site: 'left eye', dose: 1, unit: 'drop', clock: '20:00:00' },
        { site: 'right eye', dose: 1, unit: 'drop', clock: '08:00:00' },
        { site: 'right eye', dose: 1, unit: 'drop', clock: '20:00:00' }
      ]);
      expect(result.meta.leftoverText).toBeUndefined();
    };
    check(parseSig(input, { locale: 'th' }));
    check(await parseSigAsync(input, { locale: 'th' }));
    expect(lintSig(input, { locale: 'th' }).issues).toEqual([]);
  });

  it.each([
    {
      left: 'moob',
      right: 'goob',
      leftText: 'Moob',
      rightText: 'Goob',
      leftCode: 'MOOB',
      rightCode: 'GOOB'
    },
    {
      left: 'upper moob',
      right: 'lower goob',
      leftText: 'Upper Moob',
      rightText: 'Lower Goob',
      leftCode: 'UPPER-MOOB',
      rightCode: 'LOWER-GOOB'
    }
  ])('owns repeated custom SITE-NP coordination at both clocks: $left and $right', async ({
    left, right, leftText, rightText, leftCode, rightCode
  }) => {
    const input =
      `apply to ${left} and ${right} 1 g at 08:00 and ` +
      `apply to ${left} and ${right} 1 g at 20:00`;
    const options = {
      siteCodeMap: {
        [left]: {
          text: leftText,
          coding: {
            system: 'http://example.org/custom-sites',
            code: leftCode,
            display: leftText
          }
        },
        [right]: {
          text: rightText,
          coding: {
            system: 'http://example.org/custom-sites',
            code: rightCode,
            display: rightText
          }
        }
      }
    };
    const groupText = `${left} and ${right}`;
    const firstStart = input.indexOf(groupText);
    const secondStart = input.lastIndexOf(groupText);
    const expectedRanges = [firstStart, secondStart].map(start => ({
      start,
      end: start + groupText.length
    }));

    for (const clock of ['08:00', '20:00']) {
      const clause = `apply to ${groupText} 1 g at ${clock}`;
      const sign = parseClauseSign(clause, options);
      expect(sign?.synsem.valence.site?.coordination).toMatchObject({
        coordination: 'conjunction',
        sourceText: groupText,
        range: {
          start: clause.indexOf(groupText),
          end: clause.indexOf(groupText) + groupText.length
        },
        targets: [
          { coding: { code: leftCode } },
          { coding: { code: rightCode } }
        ]
      });
    }

    const { sign } = observeSelectedRegimen(input, options);
    const members = selectedUtteranceSourceMembers(sign)!;
    expect(members.map(member => member.synsem.valence.site?.coordination?.range))
      .toEqual(expectedRanges);
    expect(members.map(member => input.slice(member.sourceRange.start, member.sourceRange.end))).toEqual([
      `apply to ${groupText} 1 g at 08:00`,
      `apply to ${groupText} 1 g at 20:00`
    ]);
    const utterance = sign.synsem.cont.utterance!;
    expect([...utterance.links, ...utterance.members.flatMap(member => member.daughterLinks ?? [])])
      .toContainEqual(expect.objectContaining({ kind: 'coordination' }));
    for (const member of members) {
      expect(member.synsem.valence.site?.coordination).toMatchObject({
        coordination: 'conjunction',
        sourceText: groupText,
        targets: [{ coding: { code: leftCode } }, { coding: { code: rightCode } }]
      });
    }

    const sync = parseSig(input, options);
    const asyncParsed = await parseSigAsync(input, options);
    const linted = lintSig(input, options);
    for (const items of [
      sync.items,
      asyncParsed.items,
      linted.items.map(entry => entry.result)
    ]) {
      // Rows may retain separate authored occurrences or group their clocks.
      // Require exactly the four site/dose/time tuples and each occurrence's
      // selected source and SITE constituent, rather than a row layout.
      for (const item of items) {
        const clocks = item.fhir.timing?.repeat?.timeOfDay ?? [];
        expect(clocks.length).toBeGreaterThan(0);
        const sourceClocks: string[] = [];
        for (const clause of item.meta.canonical.clauses) {
          const ownerIndex = members.findIndex(member =>
            member.sourceRange.start === clause.span?.start &&
            member.sourceRange.end === clause.span?.end);
          expect(ownerIndex).toBeGreaterThanOrEqual(0);
          const owner = members[ownerIndex];
          const sourceText = input.slice(owner.sourceRange.start, owner.sourceRange.end);
          expect(clause.rawText).toBe(sourceText);
          expect(clause.raw).toEqual({ ...owner.sourceRange, text: sourceText });
          expect(clause.administrationTargetGroup).toMatchObject({
            coordination: 'conjunction',
            sourceText: groupText,
            range: expectedRanges[ownerIndex],
            targets: [
              { text: leftText, coding: options.siteCodeMap[left].coding },
              { text: rightText, coding: options.siteCodeMap[right].coding }
            ]
          });
          expect(clause.schedule.timeOfDay).toEqual(owner.synsem.head.schedule.timeOfDay);
          sourceClocks.push(...(clause.schedule.timeOfDay ?? []));
        }
        expect([...clocks].sort()).toEqual(sourceClocks.sort());
      }
      const administrations = items.flatMap(item =>
        (item.fhir.timing?.repeat?.timeOfDay ?? []).map(clock => ({
          site: item.fhir.site?.coding?.[0]?.code,
          system: item.fhir.site?.coding?.[0]?.system,
          text: item.fhir.site?.text,
          display: item.fhir.site?.coding?.[0]?.display,
          dose: item.fhir.doseAndRate?.[0]?.doseQuantity?.value,
          unit: item.fhir.doseAndRate?.[0]?.doseQuantity?.unit,
          clock
        }))).sort((a, b) => String(a.site).localeCompare(String(b.site)) ||
          a.clock.localeCompare(b.clock));
      const expected = [
        { code: leftCode, text: leftText },
        { code: rightCode, text: rightText }
      ].flatMap(site => ['08:00:00', '20:00:00'].map(clock => ({
        site: site.code,
        system: 'http://example.org/custom-sites',
        text: site.text,
        display: site.text,
        dose: 1,
        unit: 'g',
        clock
      }))).sort((a, b) => a.site.localeCompare(b.site) || a.clock.localeCompare(b.clock));
      expect(administrations).toEqual(expected);
    }
    expect(sync.meta.leftoverText).toBeUndefined();
    expect(asyncParsed.meta.leftoverText).toBeUndefined();
    expect(linted.issues).toEqual([]);
  });

  it.each([
    'take 1 tab PO BID and drink water',
    'take 1 tab PO BID, drink water'
  ])('does not activate site coordination analysis for a non-site seam: %s', input => {
    for (const options of [undefined, {
      siteCodeMap: {
        'upper moob': { text: 'Upper Moob' }
      }
    }]) {
      const boundary = createBoundaryPlan(input, options);
      expect(boundary.claims.filter(claim => claim.kind === 'target-list')).toEqual([]);
      expect(boundary.metrics.siteCoordinationProbes).toBe(0);
    }
  });

  it('does not swallow a second explicit eye dose into a site-only conjunction', () => {
    const text = 'instill 1 drop OD and 2 drops OS BID';
    const boundary = createBoundaryPlan(text);
    expect(boundary.claims.filter(claim => claim.kind === 'target-list')).toHaveLength(0);
    const parsed = parseSig(text);
    expect(parsed.items.map(item => item.fhir.site?.text))
      .toEqual(['right eye', 'left eye']);
    expect(parsed.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value))
      .toEqual([1, 2]);
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.frequency))
      .toEqual([2, 2]);
  });

  it('keeps disjunctive sites typed without inventing simultaneous administrations', () => {
    const input = 'apply to scalp or forehead bid';
    const sign = parseClauseSign(input);
    expect(sign?.synsem.valence.site?.coordination?.coordination).toBe('disjunction');
    expect(sign?.synsem.valence.site?.coordination?.targets.map(target => target.text))
      .toEqual(['scalp', 'forehead']);

    const parsed = parseSig(input);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0].fhir.site?.text).toBe('scalp or forehead');
    expect(parsed.items[0].meta.canonical.clauses[0].administrationTargetGroup)
      .toMatchObject({ coordination: 'disjunction', sourceText: 'scalp or forehead' });
  });

  it('resolves OD plus OS as targets while retaining OU as one bilateral atom', () => {
    const coordinated = parseSig('instill 1 drop OD and OS QID');
    expect(coordinated.items.map(item => item.fhir.site?.text))
      .toEqual(['right eye', 'left eye']);
    expect(coordinated.items.map(item => item.meta.canonical.clauses[0].dose))
      .toEqual([{ value: 1, unit: 'drop' }, { value: 1, unit: 'drop' }]);
    expect(coordinated.items.map(item => item.meta.canonical.clauses[0].site?.text))
      .toEqual(['right eye', 'left eye']);
    expect(coordinated.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity))
      .toMatchObject([{ value: 1, unit: 'drop' }, { value: 1, unit: 'drop' }]);
    expect(coordinated.items.map(item => item.fhir.timing?.repeat?.frequency))
      .toEqual([4, 4]);
    expect(coordinated.meta.leftoverText).toBeUndefined();

    const source = 'instill 1 drop OU QID';
    const bilateralSign = parseClauseSign(source);
    expect(bilateralSign?.synsem.valence.site?.coordination).toBeUndefined();
    expect(bilateralSign?.synsem.valence.site).toMatchObject({
      administrationTargetCount: 2,
      coding: { code: '40638003' }
    });
    const bilateral = parsePublicSig(source);
    const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
    const r6 = clone(bilateral.fhirNext);
    const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
      limit: 4, frequencyDefaults: { byCode: { QID: ["08:00", "12:00", "16:00", "20:00"] } } };
    for (const input of [clone(bilateral.meta.canonical.course!), clone(bilateral.fhir), r6, clone(toFhirR5Dosages(r6))]) {
      const course = importCanonicalCourse(input);
      const medicine = course.stages.flatMap(stage => stage.administrations).find(member => member.amounts?.length);
      expect(medicine?.target?.coding).toContainEqual(expect.objectContaining({ code: "40638003" }));
      expect(medicine?.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
      expect(medicine?.schedule?.recurrence).toMatchObject({ frequency: 4, period: 1, periodUnit: "d" });
      expect(bilateral.meta.leftoverText).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("in each eye");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ตาข้างละ");
      expect(nextDueDoses(input, query)).toEqual(["08", "12", "16", "20"].map(hour => `2027-01-04T${hour}:00:00+00:00`));
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 16, unit: "drop" });
    }
  });

  it('coordinates Thai site atoms and shares the adjacent cadence', () => {
    const input = 'หยอด 1 หยด ตาขวา และ ตาซ้าย วันละ 4 ครั้ง';
    const sign = parseClauseSign(input, { locale: 'th' });
    expect(sign?.synsem.valence.site?.coordination).toMatchObject({
      coordination: 'conjunction',
      sourceText: 'ตาขวา และ ตาซ้าย'
    });
    const parsed = parseSig(input, { locale: 'th' });
    expect(parsed.items.map(item => item.fhir.site?.text)).toEqual(['right eye', 'left eye']);
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.frequency)).toEqual([4, 4]);
    expect(parsed.meta.leftoverText).toBeUndefined();
  });

  it('keeps target and clock coordination as separate typed constructions', () => {
    const input = 'apply to scalp and forehead at 08:00 and 20:00';
    const parsed = parseSig(input);
    expect(parsed.items.map(item => item.fhir.site?.text)).toEqual(['scalp', 'forehead']);
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.timeOfDay))
      .toEqual([['08:00:00', '20:00:00'], ['08:00:00', '20:00:00']]);
    expect(parsed.meta.leftoverText).toBeUndefined();
  });

  it('retains named bilateral anatomy as one pre-coordinated target', () => {
    const parsed = parseSig('apply 1 g to left and right eyebrows bid');
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0].fhir.site?.text).toBe('both eyebrows');
    expect(parsed.meta.normalized.site?.administrationTargetCount).toBe(2);
    expect(parsed.items[0].meta.canonical.clauses[0].administrationTargetGroup)
      .toBeUndefined();
  });

  it('licenses only a complete, headed-left/head-elliptic-right dose coordination', () => {
    const sign = parseClauseSign(source);
    const members = selectedUtteranceSourceMembers(sign);
    expect(sign?.synsem.cont.utterance?.pending).toBeUndefined();
    expect(members).toHaveLength(2);
    expect(members!.map(member => member.synsem.head.dose?.value)).toEqual([1, 2]);
    expect(members!.map(member => member.synsem.valence.site?.text)).toEqual(['left eye', 'right eye']);
    expect(members!.map(member => member.synsem.head.method?.text)).toEqual(['Instill', 'Instill']);
    expect(members!.map(member => member.synsem.head.schedule?.frequency)).toEqual([2, 2]);
    const link = sign?.synsem.cont.utterance?.links[0];
    expect(link?.kind).toBe('coordination');
    expect(source.slice(link!.sourceRange.start, link!.sourceRange.end)).toBe('and');

    const sequence = parseClauseSign(source.replace(' and ', ' then '));
    expect(sequence?.synsem.cont.utterance?.links[0].kind).toBe('sequence');
    expect(selectedUtteranceSourceMembers(sequence)?.map(member => member.synsem.head.dose?.value)).toEqual([1, 2]);
    const headedInput = source.replace('and 2 drops', 'and instill 2 drops');
    const headed = parseClauseSign(headedInput);
    expect(selectedUtteranceSourceMembers(headed)?.map(member => member.synsem.head.method?.sourceRange?.start))
      .toEqual([0, headedInput.indexOf('instill', 1)]);
    const separatelyTimed = parseClauseSign('instill 1 drop in left eye once daily and 2 drops in right eye twice daily');
    expect(selectedUtteranceSourceMembers(separatelyTimed)?.map(member => member.synsem.head.schedule?.frequency))
      .toEqual([1, 2]);
  });

  it('classifies disjunction as an alternative dosage construction', () => {
    const input = source.replace(' and ', ' or ');
    const sign = parseClauseSign(input);
    const members = selectedUtteranceSourceMembers(sign);
    expect(members).toHaveLength(2);
    expect(members!.map(member => member.synsem.head.dose?.value)).toEqual([1, 2]);
    expect(members!.map(member => member.synsem.valence.site?.text)).toEqual(['left eye', 'right eye']);
    const link = sign?.synsem.cont.utterance?.links[0];
    expect(link?.kind).toBe('alternative');
    expect(input.slice(link!.sourceRange.start, link!.sourceRange.end)).toBe('or');
    expect(members![0].choice?.groupId).toBeDefined();
    expect(members![0].choice?.groupId).toBe(members![1].choice?.groupId);
    expect(members![0].choice?.branchId).not.toBe(members![1].choice?.branchId);
  });

  it("keeps the administration head on the left when the right daughter supplies a shared course", () => {
    const input = 'instill 1 drop in left eye at 08:00 and 2 drops in right eye at 20:00 for 7 days';
    const sign = parseClauseSign(input);
    const members = selectedUtteranceSourceMembers(sign);
    expect(members).toHaveLength(2);
    expect(members!.map(member => member.synsem.head.method?.text)).toEqual(['Instill', 'Instill']);
    expect(members!.map(member => member.synsem.head.dose?.value)).toEqual([1, 2]);
    expect(members!.map(member => member.synsem.head.schedule?.duration)).toEqual([7, 7]);
    expect(members!.map(member => member.synsem.head.schedule?.timeOfDay))
      .toEqual([['08:00:00'], ['20:00:00']]);

    const event = parseClauseSign('inject 5 units before breakfast and after dinner for 7 days');
    const events = selectedUtteranceSourceMembers(event);
    // One measured administration selects two distinct temporal arguments.
    // Check the head and the scope of both anchors on that same sign.
    expect(events).toBeUndefined();
    expect(event?.synsem.head).toMatchObject({
      method: { text: 'Inject' }, dose: { value: 5, unit: 'U' },
      schedule: { duration: 7, durationUnit: 'd', when: ['ACM', 'PCV'] }
    });
    expect(event?.synsem.valence.temporal?.eventAnchors).toMatchObject([
      { event: 'ACM', relation: 'before', nominalEvent: 'CM',
        sourceRange: { start: 15, end: 31 }, administration: { head: { start: 0, end: 59 } } },
      { event: 'PCV', relation: 'after', nominalEvent: 'CV',
        sourceRange: { start: 36, end: 48 }, administration: { head: { start: 0, end: 59 } } }
    ]);
    expect(event?.synsem.valence.temporal?.durations).toMatchObject([
      { kind: 'duration', relation: 'for', sourceRange: { start: 49, end: 59 } }
    ]);
  });

  it('licenses shared course scope only from a terminal typed course daughter', () => {
    const shared = parseClauseSign('instill 1 drop in left eye at 08:00 and 2 drops in right eye at 20:00 for 7 days');
    expect(selectedUtteranceSourceMembers(shared)?.map(member => member.synsem.head.schedule?.duration))
      .toEqual([7, 7]);
    const local = parseClauseSign('instill 1 drop in left eye at 08:00 for 3 days and 2 drops in right eye at 20:00 for 7 days');
    expect(selectedUtteranceSourceMembers(local)?.map(member => member.synsem.head.schedule?.duration))
      .toEqual([3, 7]);
    const independent = parseClauseSign('instill 1 drop in left eye at 08:00; instill 2 drops in right eye at 20:00 for 7 days');
    expect(independent?.synsem.cont.utterance?.links[0].kind).toBe('independent');
    expect(selectedUtteranceSourceMembers(independent)?.map(member => member.synsem.head.schedule?.duration))
      .toEqual([undefined, 7]);
  });

  it('selects the typed adjunct daughter as the coordination head', () => {
    const input = 'Twice daily, instill 1 drop in left eye and 2 drops in right eye';
    const sign = parseClauseSign(input);
    const members = selectedUtteranceSourceMembers(sign);
    expect(members).toHaveLength(2);
    expect(members!.map(member => member.synsem.head.dose?.value)).toEqual([1, 2]);
    expect(members!.map(member => member.synsem.valence.site?.text)).toEqual(['left eye', 'right eye']);
    expect(members!.map(member => member.synsem.head.schedule?.frequency)).toEqual([2, 2]);
    expect(sign?.synsem.cont.utterance?.links[0].kind).toBe('coordination');
    expect(sign?.synsem.cont.utterance?.adjuncts).toContainEqual(expect.objectContaining({
      from: 0, to: 1, synsem: expect.objectContaining({ head: expect.objectContaining({
        schedule: expect.objectContaining({ frequency: 2 })
      }) })
    }));
  });

  it.each([
    ['instill 1 drop in left eye or 2 drops in right eye twice daily', [2, 2], [undefined, undefined]],
    ['instill 1 drop in left eye once daily or 2 drops in right eye twice daily', [1, 2], [undefined, undefined]],
    ['instill 1 drop in left eye at 08:00 or 2 drops in right eye at 20:00', [undefined, undefined], [['08:00:00'], ['20:00:00']]],
    ['หยอดตาซ้าย 1 หยด วันละครั้ง หรือ ตาขวา 2 หยด วันละ 2 ครั้ง', [1, 2], [undefined, undefined]],
    ['หยอดตาซ้าย 1 หยด เวลา 08:00 หรือ ตาขวา 2 หยด เวลา 20:00', [undefined, undefined], [['08:00:00'], ['20:00:00']]]
  ] as const)('keeps both editable disjunctive dosage suggestions: %s', async (
    input, expectedFrequencies, expectedTimes
  ) => {
    const { plan } = observeSelectedRegimen(input);
    expect(plan.relations).toContainEqual(expect.objectContaining({
      kind: 'alternative',
      connectorKind: 'disjunction',
      rule: 'hpsg.phrase.utterance'
    }));
    const sync = parseSig(input);
    const asyncParsed = await parseSigAsync(input);
    const linted = lintSig(input);
    for (const items of [
      sync.items,
      asyncParsed.items,
      linted.items.map(entry => entry.result)
    ]) {
      expect(items).toHaveLength(2);
      expect(items.map(item => item.fhir.site?.text)).toEqual(['left eye', 'right eye']);
      expect(items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value))
        .toEqual([1, 2]);
      expect(items.map(item => item.meta.canonical.clauses[0].schedule?.frequency))
        .toEqual(expectedFrequencies);
      expect(items.map(item => item.fhir.timing?.repeat?.frequency))
        .toEqual(expectedFrequencies);
      expect(items.map(item => item.fhir.timing?.repeat?.timeOfDay))
        .toEqual(expectedTimes);
      expect(items.every(item => item.warnings.length === 0)).toBe(true);
    }
    expect(linted.issues).toEqual([]);
  });

  it.each([
    ['instill 1 drop in left eye and 2 drops in right eye twice daily only if BP > 160',
      [2, 2], 'condition', 'gt', 160],
    ['instill 1 drop in left eye once daily and 2 drops in right eye twice daily unless BP < 100',
      [1, 2], 'condition', 'lt', 100],
    ['instill 1 drop in left eye and 2 drops in right eye twice daily except Sunday',
      [2, 2], 'exclusion', undefined, undefined],
    ['instill 1 drop in left eye and 2 drops in right eye and 1 drop in both eyes twice daily only if BP > 160',
      [2, 2, 2], 'condition', 'gt', 160],
    ['instill 1 drop in left eye and 2 drops in right eye and 1 drop in both eyes twice daily except Sunday',
      [2, 2, 2], 'exclusion', undefined, undefined]
  ] as const)('keeps locally parsed cadence and an editable trailing guard/exclusion: %s', async (
    input, expectedFrequencies, guardKind, operation, value
  ) => {
    const sync = parseSig(input);
    const asyncParsed = await parseSigAsync(input);
    const linted = lintSig(input);
    const expectedItems = input.includes('and 1 drop in both eyes') ? 3 : 2;
    for (const result of [sync, asyncParsed]) {
      expect(result.items).toHaveLength(expectedItems);
      expect(result.items.map(item => item.fhir.site?.text)).toEqual(
        expectedItems === 3
          ? ['left eye', 'right eye', 'both eyes']
          : ['left eye', 'right eye']
      );
      expect(result.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value))
        .toEqual(expectedItems === 3 ? [1, 2, 1] : [1, 2]);
      expect(result.items.map(item => item.fhir.timing?.repeat?.frequency))
        .toEqual(expectedFrequencies);
      if (guardKind === 'condition') {
        const guardedItems = input.includes('unless')
          ? [result.items.at(-1)!]
          : result.items;
        for (const item of guardedItems) {
          const condition = getDosageCondition(item.fhir);
          if (input.includes('unless')) {
            expect(condition).toMatchObject({
              kind: 'not',
              condition: { kind: 'measurement', name: 'bp', operation, value }
            });
          } else {
            expect(condition).toMatchObject({
              kind: 'measurement', name: 'bp', operation, value
            });
          }
          expect(item.fhir.asNeeded).toBeUndefined();
          expect(item.fhir.text).toMatch(/(?:only if|unless) BP/u);
        }
        if (input.includes('unless')) {
          expect(getDosageCondition(result.items[0].fhir)).toBeUndefined();
        }
      } else {
        for (const item of result.items) {
          expect(getDosageExcludedWeekdays(item.fhir)).toEqual(['sun']);
          expect(item.fhir.timing?.repeat?.dayOfWeek)
            .toEqual(['mon', 'tue', 'wed', 'thu', 'fri', 'sat']);
        }
      }
      expect(result.items.every(item => item.warnings.length === 0)).toBe(true);
    }
    expect(linted.issues).toEqual([]);
  });

  it.each([
    ["Take 1 tablet if SBP > 160", "738990001"],
    ["Swallow 1 tablet if SBP > 160", "738995006"],
    ["Chew 1 tablet if SBP > 160", "738992009"],
    ["If SBP > 160, swallow 1 tablet", "738995006"],
    ["If SBP > 160, chew 1 tablet", "738992009"],
    ["If SBP > 160 swallow 1 tablet", "738995006"],
    ["If SBP > 160 chew 1 tablet", "738992009"],
    ["If SBP > 160, swallow 1 tablet then call clinic", "738995006"],
    ["กลืน 1 เม็ด ถ้า SBP > 160", "738995006"],
    ["เคี้ยว 1 เม็ด ถ้า SBP > 160", "738992009"],
    ["ถ้า SBP > 160, กลืน 1 เม็ด", "738995006"],
    ["ถ้า SBP > 160, เคี้ยว 1 เม็ด", "738992009"],
    ["ถ้า SBP > 160 ให้กลืน 1 เม็ด", "738995006"],
    ["ถ้า SBP > 160 ให้เคี้ยว 1 เม็ด", "738992009"]
  ] as const)("keeps an admitted guard on its registered administration: %s", (input, methodCode) => {
    const condition = { kind: "measurement", name: "sbp", operation: "gt", value: 160 };
    expect(parseMedicationGuard(input)?.condition).toMatchObject(condition);
    const sign = parseClauseSign(input);
    expect(sign?.synsem.head.dose).toMatchObject({ value: 1, unit: "tab" });
    expect(sign?.synsem.cont.clinicalAdjunct?.condition).toMatchObject(condition);
    const parsed = parsePublicSig(input);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].dose).toEqual({ value: 1, unit: "tab" });
    expect(parsed.meta.canonical.clauses[0].clinicalAdjuncts?.condition).toMatchObject(condition);
    expect(parsed.meta.canonical.clauses[0].method?.coding).toMatchObject({
      system: "http://snomed.info/sct", code: methodCode
    });
    expect(parsed.fhir).toHaveLength(1);
    const converted = toFhirR5Dosages(parsed.fhirNext);
    expect(converted).toHaveLength(1);
    for (const row of [parsed.fhir[0], converted[0]]) {
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(getDosageCondition(row)).toMatchObject(condition);
      expect(row.method?.coding).toContainEqual(expect.objectContaining({
        system: "http://snomed.info/sct", code: methodCode
      }));
      expect(row.asNeeded).not.toBe(true);
    }
    expect(parsed.fhirNext.step[0].component[0].condition?.[0]).toMatchObject({
      operation: "gt", valueQuantity: { value: 160 }
    });
    expect(parsed.fhirNext.step[0].component[0].method?.coding).toContainEqual(expect.objectContaining({
      system: "http://snomed.info/sct", code: methodCode
    }));
    expect(parsed.input).toBe(input);
    expect(parsed.fhirNext.renderedInstruction).toBe(input);
  });

  it.each(["swallow", "chew"])("keeps a fronted guard and no-dose alternative with %s", method => {
    const input = `Only if SBP > 160, ${method} 1 tab BID, otherwise hold then call clinic`;
    const parsed = parsePublicSig(input);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].clinicalAdjuncts?.condition).toMatchObject({
      kind: "measurement", name: "sbp", operation: "gt", value: 160
    });
    for (const row of [parsed.fhir[0], ...toFhirR5Dosages(parsed.fhirNext)]) {
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(getDosageCondition(row)).toMatchObject({ kind: "measurement", name: "sbp", value: 160 });
      expect(row.asNeeded).not.toBe(true);
    }
    for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const normalized = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
      expect(normalized).toContain("Otherwise, hold, then call clinic.");
      expect(normalized.match(/call clinic/giu)).toHaveLength(1);
      const graph = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations)[0].syntax?.instructionGraph;
      const hold = graph?.actions.findIndex(action => action.predicate.lemma === "hold");
      const call = graph?.actions.findIndex(action => action.predicate.lemma === "call");
      expect(graph?.relations).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: "unless", text: "otherwise", toActionIndex: hold,
          condition: expect.objectContaining({ measurement: expect.objectContaining({ name: "sbp", operation: "gt", value: 160 }) }) }),
        expect.objectContaining({ kind: "unless", text: "otherwise", toActionIndex: call }),
        expect.objectContaining({ kind: "then", fromActionIndex: hold, toActionIndex: call, text: "then" })
      ]));
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(input);
  });

  it.each([
    "If SBP > 160 chew 1 tablet daily for 2 days",
    "If SBP > 160, chew 1 tablet daily for 2 days",
    "If SBP > 160 swallow 1 tablet daily for 2 days",
    "If SBP > 160, swallow 1 tablet daily for 2 days",
    "If SBP > 160 take 1 tablet daily for 2 days",
    "If SBP > 160, take 1 tablet daily for 2 days",
    "ถ้า SBP > 160 ให้เคี้ยว 1 เม็ด ทุกวัน เป็นเวลา 2 วัน",
    "ถ้า SBP > 160, ให้เคี้ยว 1 เม็ด ทุกวัน เป็นเวลา 2 วัน",
    "ถ้า SBP > 160 ให้กลืน 1 เม็ด ทุกวัน เป็นเวลา 2 วัน",
    "ถ้า SBP > 160, ให้กลืน 1 เม็ด ทุกวัน เป็นเวลา 2 วัน",
    "ถ้า SBP > 160 ให้รับประทาน 1 เม็ด ทุกวัน เป็นเวลา 2 วัน",
    "ถ้า SBP > 160, ให้รับประทาน 1 เม็ด ทุกวัน เป็นเวลา 2 วัน"
  ])("executes a fronted threshold only when its evaluator permits it: %s", input => {
    const condition = { kind: "measurement", name: "sbp", operation: "gt", value: 160 };
    expect(parseMedicationGuard(input)?.condition).toMatchObject(condition);
    const parsed = parsePublicSig(input);
    const options = { from: "2026-11-02T00:00:00+07:00", orderedAt: "2026-11-02T00:00:00+07:00",
      timeZone: "Asia/Bangkok", limit: 3 };
    expect(parsed.fhirNext.renderedInstruction).toBe(input);
    for (const dosage of [parsed.meta.canonical.course!, parsed.fhirNext, parsed.fhir, toDosageDetails(parsed.fhir)]) {
      let rejectingCalls = 0, acceptingCalls = 0;
      expect(nextDueDoses(dosage, { ...options, evaluateCondition: predicate => {
        expect(predicate).toMatchObject(condition);
        rejectingCalls++;
        return false;
      } })).toEqual([]);
      expect(rejectingCalls).toBeGreaterThan(0);
      expect(nextDueDoses(dosage, { ...options, evaluateCondition: predicate => {
        expect(predicate).toMatchObject(condition);
        acceptingCalls++;
        return true;
      } })).toEqual(["2026-11-02T09:00:00+07:00", "2026-11-03T09:00:00+07:00"]);
      expect(acceptingCalls).toBeGreaterThan(0);
    }
  });

  it.each([
    ["able to swallow", ","], ["able to swallow", ""],
    ["you can swallow", ","], ["you can swallow", ""],
    ["you can swallow 1 tablet", ","],
    ["you can drink water", ","], ["you can drink water", ":"]
  ])("keeps the complete antecedent %s with separator %s", (antecedent, separator) => {
    const input = `Only if ${antecedent}${separator} take 1 tablet daily`;
    const condition = { kind: "state", name: antecedent, expected: true };
    expect(parseMedicationGuard(input)?.condition).toMatchObject(condition);
    const parsed = parsePublicSig(input);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].clinicalAdjuncts?.condition).toMatchObject(condition);
    expect(parsed.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(getDosageCondition(parsed.fhir[0])).toMatchObject(condition);
    for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].predicate).toMatchObject(condition);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(input);
  });

  it.each([
    ["Only if you can drink water, take 1 tablet daily for 2 days", []],
    ["Only if you can drink water: take 1 tablet daily for 2 days; call the clinic", ["call"]],
    ["Take 1 tablet daily for 2 days only if you can drink water", []],
    ["Take 1 tablet daily for 2 days only if you can drink water; call the clinic", ["call"]],
    ["Only if you can drink water, take 1 tablet daily for 2 days; drink 100 mL water", ["drink"]]
  ] as const)("keeps an antecedent activity inside its clinical condition: %s", (source, outsideActions) => {
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    const clause = parsed.meta.canonical.clauses[0];
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect((clause.instructionGraph?.actions ?? []).map(action => action.predicate.lemma)).toEqual(outsideActions);
    expect(clause.clinicalAdjuncts?.condition).toMatchObject({
      kind: "state", name: "you can drink water", expected: true
    });
    const scopes = parseClauseSign(source)?.synsem.valence.instructionConditionAntecedents;
    expect(scopes).toHaveLength(1);
    const scope = scopes![0];
    expect(source.slice(scope.sourceStart, scope.sourceEnd).trim()).toMatch(/^Only if you can drink water[,:]?$|^only if you can drink water$/);
    expect(source.slice(scope.targetStart, scope.targetEnd).toLowerCase()).toContain("take 1 tablet");
    expect(scope.frames).toHaveLength(1);
    expect(scope.frames[0].predicate.lemma).toBe("take");
    for (const view of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const member = importCanonicalCourse(view).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.predicate).toMatchObject({ kind: "state", name: "you can drink water", expected: true });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).not.toMatch(/^Drink water|then drink water/i);
      expect(th).not.toContain("จากนั้นดื่มน้ำ");
      expect(en).toContain("only if you can drink water");
      expect(th).toContain("you can drink water");
      if (outsideActions[0] === "call") expect(en).toContain("Call the clinic.");
      if (outsideActions[0] === "drink") expect(en).toMatch(/Drink 100 m[Ll] water\./);
      const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 3 };
      expect(nextDueDoses(view, { ...query, evaluateCondition: () => true })).toEqual([
        "2026-12-01T09:00:00+00:00", "2026-12-02T09:00:00+00:00"
      ]);
      let rejected = 0;
      expect(nextDueDoses(view, { ...query, evaluateCondition: () => { rejected++; return false; } })).toEqual([]);
      expect(rejected).toBeGreaterThan(0);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each([
    ["If dizzy, do not chew 1 tablet", "Swallow 1 tablet daily", "dizzy"],
    ["ถ้าเวียนศีรษะ ห้ามเคี้ยว 1 เม็ด", "กลืน 1 เม็ด ทุกวัน", "เวียนศีรษะ"]
  ])("keeps quantified negative advice separate from positive PRN: %s", (advice, standing, symptom) => {
    const adviceOnly = parsePublicSig(advice);
    expect(adviceOnly.meta.canonical.clauses).toHaveLength(1);
    expect(adviceOnly.fhir).toHaveLength(1);
    expect(adviceOnly.meta.canonical.clauses.every(clause => !clause.dose && !clause.prn?.enabled)).toBe(true);
    expect(adviceOnly.fhir.every(row => !row.doseAndRate && !row.asNeeded)).toBe(true);
    for (const view of [adviceOnly.meta.canonical.course!, JSON.parse(JSON.stringify(adviceOnly.fhir)),
      JSON.parse(JSON.stringify(adviceOnly.fhirNext))]) {
      const members = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toBeUndefined();
      expect(members[0].asNeeded).not.toBe(true);
      const graph = members[0].syntax?.instructionGraph;
      expect(graph?.actions).toHaveLength(1);
      expect(graph!.actions[0]).toMatchObject({ predicate: { lemma: "chew" }, polarity: "negate" });
      expect(graph!.actions[0].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Amount, quantity: expect.objectContaining({ value: 1, unit: "tab" })
      }));
      expect(graph!.relations).toContainEqual(expect.objectContaining({
        kind: "if", toActionIndex: 0, text: expect.stringContaining(symptom)
      }));
    }
    expect(adviceOnly.input).toBe(advice);
    expect(adviceOnly.fhirNext.renderedInstruction).toBe(advice);
    const input = `${standing}; ${advice}`, parsed = parsePublicSig(input);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    for (const row of [parsed.fhir[0], ...toFhirR5Dosages(parsed.fhirNext)]) {
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(row.asNeeded).not.toBe(true);
      expect(getDosageCondition(row)).toBeUndefined();
    }
    const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
    const actionIndex = graph.actions.findIndex(action => action.predicate.lemma === "chew");
    expect(actionIndex).toBeGreaterThanOrEqual(0);
    expect(graph.actions[actionIndex]).toMatchObject({ polarity: "negate" });
    expect(graph.relations).toContainEqual(expect.objectContaining({
      kind: "if", toActionIndex: actionIndex, text: expect.stringContaining(symptom)
    }));
    for (const dosage of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      let evaluations = 0;
      expect(calculateTotalUnits({ dosage, from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
        timeZone: "UTC", durationValue: 2, durationUnit: "d", evaluateCondition: () => {
          evaluations++; return false;
        } })).toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(evaluations).toBe(0);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(input);
  });

  it.each([
    "the extra dose", "the additional dose", "1 extra tablet",
    "an extra 1 tablet", "an additional 1 tablet", "an extra half tablet"
  ])("keeps a supplemental prohibition independent from the standing dose: %s", target => {
    const input = `Swallow 1 tablet daily for 7 days; If dizzy, do not chew ${target}.`;
    const parsed = parsePublicSig(input);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
    const actionIndex = graph.actions.findIndex(action => action.predicate.lemma === "chew");
    expect(actionIndex).toBeGreaterThanOrEqual(0);
    expect(graph.actions[actionIndex]).toMatchObject({ polarity: "negate",
      args: expect.arrayContaining([expect.objectContaining({ text: target })]) });
    expect(graph.relations).toContainEqual(expect.objectContaining({
      kind: "if", toActionIndex: actionIndex, text: "If dizzy,"
    }));
    for (const dosage of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext])
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain(`If dizzy, do not chew ${target}.`);
    expect(parsed.meta.canonical.clauses[0].clinicalAdjuncts?.condition).toBeUndefined();
    for (const row of [parsed.fhir[0], ...toFhirR5Dosages(parsed.fhirNext)]) {
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(getDosageCondition(row)).toBeUndefined();
      expect(row.asNeeded).not.toBe(true);
    }
    let evaluatorCalls = 0;
    expect(nextDueDoses(parsed.fhirNext, {
      from: "2026-11-02T00:00:00+07:00", orderedAt: "2026-11-02T00:00:00+07:00",
      timeZone: "Asia/Bangkok", limit: 8,
      evaluateCondition: () => { evaluatorCalls++; return false; }
    })).toHaveLength(7);
    expect(evaluatorCalls).toBe(0);
    expect(parsed.fhirNext.renderedInstruction).toBe(input);
  });

  it.each([
    "If dizzy, chew 1 tablet", "If dizzy, do chew 1 tablet",
    "ถ้าเวียนศีรษะ ให้เคี้ยว 1 เม็ด", "ถ้าเวียนศีรษะ, ให้เคี้ยว 1 เม็ด",
    "ถ้าเวียนศีรษะ ให้กลืน 1 เม็ด", "ถ้าเวียนศีรษะ, ให้กลืน 1 เม็ด",
    "ถ้าเวียนศีรษะ ให้รับประทาน 1 เม็ด"
  ])(
    "retains an ordinary symptom PRN on a positive quantified administration: %s", input => {
      const parsed = parsePublicSig(input), clause = parsed.meta.canonical.clauses[0];
      expect(clause.dose).toEqual({ value: 1, unit: "tab" });
      expect(clause.prn?.enabled).toBe(true);
      expect(clause.clinicalAdjuncts?.condition).toBeUndefined();
      expect(parsed.fhirNext.renderedInstruction).toBe(input);
    }
  );

  it.each(["", " at 08:00", " at 8 AM"])(
    "keeps a procedure's condition separate from medication PRN: %s", clock => {
      for (const standing of ["", "Take 1 tablet daily; "]) {
        const input = `${standing}Mix with water${clock} if instructed`;
        const parsed = parsePublicSig(input), clause = parsed.meta.canonical.clauses[0];
        expect(parsed.meta.canonical.clauses).toHaveLength(1);
        expect(clause.prn?.enabled).not.toBe(true);
        expect(clause.clinicalAdjuncts?.condition).toBeUndefined();
        expect(clause.schedule?.timeOfDay).toBeUndefined();
        const graph = clause.instructionGraph!;
        expect(graph.sourceText).toBe(input);
        expect(graph.relations).toContainEqual(expect.objectContaining({
          kind: "if", toActionIndex: 0, text: "if instructed"
        }));
        for (const row of [parsed.fhir[0], ...toFhirR5Dosages(parsed.fhirNext)]) {
          expect(row.asNeeded).not.toBe(true);
          expect(getDosageCondition(row)).toBeUndefined();
          expect(row.timing?.repeat?.timeOfDay).toBeUndefined();
          if (standing) {
            expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
            expect(row.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
          } else {
            expect(row.doseAndRate).toBeUndefined();
          }
        }
        expect(parsed.fhirNext.renderedInstruction).toBe(input);
      }
    }
  );

  it("types shared guards and exclusions before projecting FHIR", () => {
    for (const [input, kind] of [
      ["instill 1 drop in left eye and 2 drops in right eye twice daily only if BP > 160", "condition"],
      ["instill 1 drop in left eye and 2 drops in right eye twice daily except Sunday", "weekday"],
      ["instill 1 drop in left eye and 2 drops in right eye twice daily except 2026-11-01", "date"]
    ] as const) {
      const parsed = parseSig(input);
      expect(parsed.items).toHaveLength(2);
      const [left, right] = parsed.items;
      const leftClause = left.meta.canonical.clauses[0];
      const rightClause = right.meta.canonical.clauses[0];
      const inherited = leftClause.clinicalAdjuncts;
      const local = rightClause.clinicalAdjuncts;
      expect(inherited?.localRanges).toBeUndefined();
      expect(local?.localRanges?.length).toBeGreaterThan(0);
      expect(inherited?.evidence?.some(e =>
        e.rule.startsWith("hpsg.cx.coordination."))).toBe(true);
      if (kind === "condition") {
        expect(inherited?.condition).toEqual(local?.condition);
        expect(getDosageCondition(left.fhir)).toEqual(inherited?.condition);
        expect(getDosageCondition(right.fhir)).toEqual(local?.condition);
      } else if (kind === "weekday") {
        expect(inherited?.excludedWeekdays).toEqual(["sun"]);
        expect(getDosageExcludedWeekdays(left.fhir)).toEqual(
          inherited?.excludedWeekdays
        );
        expect(leftClause.schedule?.dayOfWeek).toEqual(
          rightClause.schedule?.dayOfWeek
        );
      } else {
        expect(inherited?.excludedDates).toEqual(["2026-11-01"]);
        expect(getDosageExcludedDates(left.fhir)).toEqual(
          inherited?.excludedDates
        );
      }
    }
  });

  it("shares a trailing explicit-date exclusion across coordinated doses", async () => {
    const input =
      "instill 1 drop in left eye and 2 drops in right eye twice daily except 2026-11-01";
    const sync = parseSig(input);
    const asyncParsed = await parseSigAsync(input);
    for (const result of [sync, asyncParsed]) {
      expect(result.items.map(item => item.fhir.site?.text))
        .toEqual(["left eye", "right eye"]);
      expect(result.items.map(item => item.fhir.timing?.repeat?.frequency))
        .toEqual([2, 2]);
      for (const item of result.items) {
        expect(getDosageExcludedDates(item.fhir)).toEqual(["2026-11-01"]);
        expect(item.fhir.timing?.event).toBeUndefined();
        expect(item.fhir.text).toContain("except 2026-11-01");
      }
      expect(result.items.every(item => item.warnings.length === 0)).toBe(true);
    }
    expect(lintSig(input).issues).toEqual([]);
  });

  it.each([
    ['exact', '30 minutes before breakfast', 'offset', 30, 2],
    ['minimum', 'at least 30 minutes before breakfast', 'offsetMin', 30, 2],
    ['maximum', 'at most 30 minutes before breakfast', 'offsetMax', 30, 2],
    ['exact three-way', '30 minutes before breakfast', 'offset', 30, 3],
    ['minimum three-way', 'at least 30 minutes before breakfast', 'offsetMin', 30, 3],
    ['maximum three-way', 'at most 30 minutes before breakfast', 'offsetMax', 30, 3]
  ] as const)('keeps the event anchor and %s offset atomic', (
    _label, phrase, field, value, daughterCount
  ) => {
    const daughters = daughterCount === 2
      ? 'instill 1 drop in left eye and 2 drops in right eye'
      : 'instill 1 drop in left eye and 2 drops in right eye and 1 drop in both eyes';
    const parsed = parseSig(`${daughters} ${phrase}`);
    expect(parsed.items).toHaveLength(daughterCount);
    for (const item of parsed.items) {
      const schedule = item.meta.canonical.clauses[0].schedule!;
      expect(schedule.when).toEqual(['ACM']);
      expect(schedule[field]).toBe(value);
      if (field === 'offset') {
        expect(item.fhir.timing?.repeat?.offset).toBe(value);
      } else {
        expect(item.fhir.timing?.repeat?.extension).toContainEqual(
          expect.objectContaining({
            url: expect.stringContaining(field === 'offsetMin' ? 'offset-min' : 'offset-max'),
            valueInteger: value
          })
        );
      }
      expect(item.longText.toLowerCase()).toContain(phrase);
    }
    if (field === 'offset') {
      for (const item of parsed.items) {
        expect(nextDueDoses(item.fhir, {
          from: '2026-10-22T00:00:00+07:00',
          orderedAt: '2026-10-22T00:00:00+07:00',
          timeZone: 'Asia/Bangkok',
          eventClock: { CM: '08:00' },
          limit: 1
        })).toEqual(['2026-10-22T07:30:00+07:00']);
      }
    }
  });

  it.each([
    'instill 1 drop in left eye and 2 drops in right eye every 5 minutes up to 3 doses',
    'instill 1 drop in left eye and 2 drops in right eye and 1 drop in both eyes every 5 minutes up to 3 doses'
  ])('keeps recurrence and its total cap atomic: %s', input => {
    const parsed = parseSig(input);
    const expected = [
      { site: 'left eye', dose: 1, unit: 'drop' },
      { site: 'right eye', dose: 2, unit: 'drop' },
      ...(input.includes('both eyes') ? [{ site: 'both eyes', dose: 1, unit: 'drop' }] : [])
    ];
    expect(parsed.items.map(item => ({
      site: item.fhir.site?.text,
      dose: item.fhir.doseAndRate?.[0].doseQuantity?.value,
      unit: item.fhir.doseAndRate?.[0].doseQuantity?.unit
    }))).toEqual(expected);
    for (const item of parsed.items) {
      expect(item.meta.canonical.clauses[0].schedule?.count).toBeUndefined();
      expect(item.meta.canonical.clauses[0].schedule).toMatchObject({ countMax: 3, period: 5, periodUnit: 'min'
      });
      expect(item.fhir.timing?.repeat?.count).toBeUndefined();
      expect(item.fhir.timing?.repeat?._count).toEqual({ extension: [{
        url: 'http://hl7.org/fhir/StructureDefinition/data-absent-reason', valueCode: 'unknown'
      }] });
      expect(item.fhir.timing?.repeat).toMatchObject({ countMax: 3, period: 5, periodUnit: 'min'
      });
      expect(item.longText).toContain('for up to 3 doses');
      expect(nextDueDoses(item.fhir, {
        from: '2026-10-22T00:00:00Z',
        orderedAt: '2026-10-22T00:00:00Z',
        timeZone: 'UTC', limit: 8, priorCount: 0
      })).toHaveLength(3);
    }
  });

  it.each([
    'instill 1 drop in left eye and 2 drops in right eye every 4 hours max 3 doses daily',
    'instill 1 drop in left eye and 2 drops in right eye and 1 drop in both eyes every 4 hours max 3 doses daily'
  ])('keeps recurrence and its per-period cap atomic: %s', input => {
    const parsed = parseSig(input);
    for (const item of parsed.items) {
      expect(item.meta.canonical.clauses[0].schedule).toMatchObject({
        period: 4,
        periodUnit: 'h',
        occurrenceCap: { max: 3, period: 1, periodUnit: 'd' }
      });
      expect(item.fhir.timing?.repeat?.extension).toContainEqual(
        expect.objectContaining({ url: expect.stringContaining('timing-occurrence-cap') })
      );
      expect(item.longText).toContain('maximum 3 doses per day');
      expect(nextDueDoses(item.fhir, {
        from: '2026-10-22T00:00:00Z',
        orderedAt: '2026-10-22T00:00:00Z',
        timeZone: 'UTC', limit: 4
      })).toEqual([
        '2026-10-22T00:00:00+00:00',
        '2026-10-22T04:00:00+00:00',
        '2026-10-22T08:00:00+00:00',
        '2026-10-23T00:00:00+00:00'
      ]);
    }
  });

  it('scopes a sole trailing cadence before FHIR lowering with source and construction evidence', () => {
    const parsed = parseSig(source);
    expectBid(parsed.items);

    const firstClause = parsed.items[0].meta.canonical.clauses[0];
    expect(firstClause.schedule).toMatchObject({ frequency: 2, period: 1, periodUnit: 'd' });
    const construction = firstClause.evidence.find(item =>
      item.rule === 'hpsg.cx.coordination.trailing-shared-cadence'
    );
    expect(construction?.spans).toEqual([expect.objectContaining({ text: 'and' })]);
    expect(firstClause.evidence.some(item =>
      item.rule.startsWith('hpsg.lex.schedule.') &&
      item.spans.some(span => span.text.toLowerCase().includes('twice daily'))
    )).toBe(true);
  });

  it.each([
    ['duration', 'instill 1 drop in left eye for 3 days', 'boundsDuration', 3],
    ['calendar start', 'instill 1 drop in left eye starting 2026-11-01', 'boundsPeriod', '2026-11-01'],
    ['total count', 'instill 1 drop in left eye at most three times', 'count', 3]
  ])('retains left %s when a licensed coordination inherits the right cadence', (
    _kind, leftText, boundedField, expected
  ) => {
    const rightText = '2 drops in right eye twice daily';
    const source = leftText + ' and ' + rightText;
    const { states, sign } = observeSelectedRegimen(source, { datePolicy: { referenceDate: '2026-10-22' } });
    expect(states).toHaveLength(2);
    const [left, right] = states;
    const scoped = left.primaryClause.schedule!;
    expect(scoped).toMatchObject({ timingCode: 'BID', frequency: 2, period: 1, periodUnit: 'd' });
    expect(right.primaryClause.schedule).toMatchObject({ frequency: 2, periodUnit: 'd' });
    expect(right.primaryClause.method?.text).toBe('Instill');
    expect(sign.synsem.cont.utterance?.links[0].kind).toBe('coordination');
    const localSpans = scoped.evidence?.flatMap(item => item.spans)
      .filter(span => span.start >= 0 && span.end <= leftText.length) ?? [];
    expect(localSpans.length).toBeGreaterThan(0);
    for (const span of localSpans) expect(source.slice(span.start, span.end)).toBe(span.text);

    const fhir = canonicalToFhir(left.primaryClause);
    expect(fhir.timing?.repeat?.frequency).toBe(2);
    if (boundedField === 'boundsDuration') {
      expect(fhir.timing?.repeat?.boundsDuration?.value).toBe(expected);
      expect(calculateTotalUnits({
        dosage: fhir,
        from: '2026-10-22T08:00:00+07:00',
        orderedAt: '2026-10-22T08:00:00+07:00',
        timeZone: 'Asia/Bangkok',
        durationValue: 14,
        durationUnit: 'd'
      }).totalUnits).toBe(6);
    } else if (boundedField === 'boundsPeriod') {
      expect(fhir.timing?.repeat?.boundsPeriod?.start).toBe(expected);
      expect(nextDueDoses(fhir, {
        from: '2026-10-22T08:00:00+07:00',
        orderedAt: '2026-10-22T08:00:00+07:00',
        timeZone: 'Asia/Bangkok', limit: 4
      }).every(instant => instant >= '2026-11-01')).toBe(true);
    } else {
      expect(fhir.timing?.repeat?.count).toBeUndefined();
      expect(fhir.timing?.repeat?._count).toEqual({ extension: [{
        url: 'http://hl7.org/fhir/StructureDefinition/data-absent-reason', valueCode: 'unknown'
      }] });
      expect(fhir.timing?.repeat?.countMax).toBe(expected);
    }
  });

  it('distributes a final cadence right-to-left across an omitted-head coordination chain', () => {
    const parsed = parseSig(
      'apply 1 g to left arm and 2 g to right arm and 3 g to left leg twice daily'
    );
    expect(parsed.items).toHaveLength(3);
    expect(parsed.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1, 2, 3]);
    expect(parsed.items.map(item => item.fhir.site?.text)).toEqual(['left arm', 'right arm', 'left leg']);
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.frequency)).toEqual([2, 2, 2]);
    expect(parsed.items.slice(0, 2).every(item =>
      item.meta.canonical.clauses[0].evidence.some(evidence =>
        evidence.rule === 'hpsg.cx.coordination.trailing-shared-cadence'
      )
    )).toBe(true);
  });

  it('keeps independently recognized alternative cadences in editable suggestions', () => {
    const input = 'instill 1 drop in left eye once daily or 2 drops in right eye twice daily';
    const parsed = parseSig(input);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(item => item.meta.canonical.clauses[0].schedule?.frequency))
      .toEqual([1, 2]);
    expect(parsed.items.map(item => item.fhir.site?.text)).toEqual(['left eye', 'right eye']);
    expect(parsed.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value))
      .toEqual([1, 2]);
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.frequency)).toEqual([1, 2]);
    expect(parsed.items.map(item => item.longText)).toEqual([
      'Instill 1 drop once daily in the left eye.',
      'Instill 2 drops twice daily in the right eye.'
    ]);
    expect(parsed.items.every(item => item.warnings.length === 0)).toBe(true);
  });

  it('scopes trailing course bounds over the coordination phrase while retaining local bounds', () => {
    const duration = parseSig(
      'instill 1 drop in left eye and 2 drops in right eye and 1 drop in both eyes twice daily for 3 days'
    );
    expect(duration.items).toHaveLength(3);
    for (const item of duration.items) {
      expect(item.meta.canonical.clauses[0].schedule).toMatchObject({
        frequency: 2, duration: 3, durationUnit: 'd'
      });
      expect(item.fhir.timing?.repeat?.boundsDuration?.value).toBe(3);
      expect(item.longText).toContain('for 3 days');
    }

    const end = parseSig(
      'instill 1 drop in left eye and 2 drops in right eye twice daily until 2026-10-24'
    );
    expect(end.items.map(item => item.meta.canonical.clauses[0].schedule?.boundsEnd))
      .toEqual(['2026-10-24', '2026-10-24']);
    expect(end.items.map(item => item.fhir.timing?.repeat?.boundsPeriod?.end))
      .toEqual(['2026-10-24', '2026-10-24']);

    const local = parseSig(
      'instill 1 drop in left eye for 5 days and 2 drops in right eye twice daily for 3 days'
    );
    expect(local.items[0].meta.canonical.clauses[0].schedule).toMatchObject({
      frequency: 2, duration: 5, durationUnit: 'd'
    });
    expect(local.items[1].meta.canonical.clauses[0].schedule).toMatchObject({
      frequency: 2, duration: 3, durationUnit: 'd'
    });
  });

  it.each([
    ['instill 1 drop in left eye and 2 drops in right eye twice daily as needed for eye irritation', 'eye irritation'],
    ['หยอดตาซ้าย 1 หยด และ ตาขวา 2 หยด วันละ 2 ครั้ง เมื่อมีอาการระคายเคือง', 'มีอาการระคายเคือง']
  ])('scopes a trailing exact PRN adjunct without recoding it: %s', (input, reason) => {
    const parsed = parseSig(input);
    expect(parsed.items).toHaveLength(2);
    for (const item of parsed.items) {
      expect(item.meta.canonical.clauses[0].prn).toMatchObject({
        enabled: true,
        reason: { text: reason }
      });
      expect(item.fhir.asNeeded).toBe(true);
      expect(item.fhir.asNeededFor?.[0]?.text).toBe(reason);
    }
    expect(parsed.items[0].meta.canonical.clauses[0].prn?.reason?.coding?.code)
      .toBe(parsed.items[1].meta.canonical.clauses[0].prn?.reason?.coding?.code);
  });

  it('scopes licensed leading schedule and PRN adjuncts left-to-right', () => {
    const cadence = parseSig(
      'twice daily instill 1 drop in left eye and 2 drops in right eye and 1 drop in both eyes'
    );
    expect(cadence.items.map(item => item.fhir.timing?.repeat?.frequency)).toEqual([2, 2, 2]);
    for (const item of cadence.items) {
      const schedule = item.meta.canonical.clauses[0].schedule;
      expect(schedule).toMatchObject({ frequency: 2, period: 1, periodUnit: 'd' });
      expect(schedule?.evidence?.flatMap(evidence => evidence.spans))
        .toContainEqual({ start: 0, end: 11, text: 'twice daily' });
    }

    const duration = parseSig(
      'for 3 days instill 1 drop in left eye and 2 drops in right eye'
    );
    expect(duration.items.map(item => item.fhir.timing?.repeat?.boundsDuration?.value))
      .toEqual([3, 3]);

    const prn = parseSig(
      'as needed for eye irritation instill 1 drop in left eye and 2 drops in right eye'
    );
    expect(prn.items.map(item => item.fhir.asNeeded)).toEqual([true, true]);
    expect(prn.items.map(item => item.fhir.asNeededFor?.[0]?.text))
      .toEqual(['eye irritation', 'eye irritation']);
  });

  it('uses the public planner path when a local left bound inherits right cadence', () => {
    const duration = parseSig(
      'instill 1 drop in left eye for 3 days and 2 drops in right eye twice daily'
    );
    expect(duration.items[0].meta.canonical.clauses[0].schedule).toMatchObject({
      duration: 3, durationUnit: 'd', frequency: 2, period: 1, periodUnit: 'd'
    });
    expect(duration.items[0].fhir.timing?.repeat).toMatchObject({
      frequency: 2,
      boundsDuration: { value: 3, code: 'd' }
    });
    expect(duration.items[1].meta.canonical.clauses[0].schedule?.duration).toBeUndefined();

    const start = parseSig(
      'instill 1 drop in left eye starting 2026-11-01 and 2 drops in right eye twice daily',
      { datePolicy: { referenceDate: '2026-10-22' } }
    );
    expect(start.items[0].meta.canonical.clauses[0].schedule).toMatchObject({
      boundsStart: '2026-11-01', frequency: 2, period: 1, periodUnit: 'd'
    });
    expect(start.items[0].fhir.timing?.repeat?.boundsPeriod?.start).toBe('2026-11-01');

  });

  it('keeps sync, async, and lint lowering in parity from the scoped canonical schedule', async () => {
    const [sync, asyncResult] = await Promise.all([
      Promise.resolve(parseSig(source)),
      parseSigAsync(source)
    ]);
    const linted = lintSig(source);

    expectBid(sync.items);
    expectBid(asyncResult.items);
    expectBid(linted.items.map(item => item.result));
    expect(asyncResult.items.map(item => item.fhir.timing)).toEqual(
      sync.items.map(item => item.fhir.timing)
    );
    expect(linted.items.map(item => item.result.fhir.timing)).toEqual(
      sync.items.map(item => item.fhir.timing)
    );
  });

  it('retains resolved custom site coding across carried clauses in sync, async, and lint', async () => {
    const input = 'apply 1 g at 09:00 to moob and 2 g at 20:00';
    const options = {
      siteCodeMap: {
        moob: {
          text: 'Moob (custom)',
          coding: {
            system: 'http://example.org/custom-sites',
            code: 'MOOB',
            display: 'Moob surface'
          }
        }
      }
    };
    const sync = parseSig(input, options);
    const asyncParsed = await parseSigAsync(input, options);
    const linted = lintSig(input, options);
    for (const results of [
      sync.items.map(item => item.fhir),
      asyncParsed.items.map(item => item.fhir),
      linted.items.map(item => item.result.fhir)
    ]) {
      expect(results).toHaveLength(2);
      expect(results.map(dosage => dosage.site?.text))
        .toEqual(['Moob (custom)', 'Moob (custom)']);
      expect(results.map(dosage => dosage.site?.coding?.[0]?.code))
        .toEqual(['MOOB', 'MOOB']);
    }
  });

  it('supports Thai coordination without using connector text as the semantic decision', () => {
    const parsed = parseSig('หยอดตาซ้าย 1 หยด และ ตาขวา 2 หยด วันละ 2 ครั้ง', { locale: 'th' });
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1, 2]);
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.frequency)).toEqual([2, 2]);
    const publicResult = parsePublicSig('หยอดตาซ้าย 1 หยด และ ตาขวา 2 หยด วันละ 2 ครั้ง', { locale: 'th' });
    for (const input of [publicResult.meta.canonical.course!,
      JSON.parse(JSON.stringify(publicResult.fhir)), JSON.parse(JSON.stringify(publicResult.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.target?.coding?.[0]?.code)).toEqual(['1290031003', '1290032005']);
      expect(members.map(member => member.amounts[0].quantity)).toMatchObject([
        { value: 1, unit: 'drop' }, { value: 2, unit: 'drop' }
      ]);
    }
  });

  it.each([
    {
      input: 'หยอดตาขวา 1 หยดวันละ 4 ครั้ง 7 วัน ตาซ้าย 1 หยดวันละ 2 ครั้ง',
      kind: 'coordination', phases: [0, 0],
      segments: [
        'หยอดตาขวา 1 หยดวันละ 4 ครั้ง 7 วัน',
        'ตาซ้าย 1 หยดวันละ 2 ครั้ง'
      ]
    },
    {
      input: 'OD 1 drop QID x7d OS 1 drop BID',
      kind: 'coordination', phases: [0, 0],
      segments: ['OD 1 drop QID x7d', 'OS 1 drop BID']
    },
    {
      input: 'OD one drop QID x7d OS one drop BID',
      kind: 'coordination', phases: [0, 0],
      segments: ['OD one drop QID x7d', 'OS one drop BID']
    },
    {
      input: 'หยอดตาขวา 1 หยดวันละ 4 ครั้ง 7 วัน. ตาซ้าย 1 หยดวันละ 2 ครั้ง',
      kind: 'independent', phases: [0, 1],
      segments: [
        'หยอดตาขวา 1 หยดวันละ 4 ครั้ง 7 วัน',
        'ตาซ้าย 1 หยดวันละ 2 ครั้ง'
      ]
    }
  ])('licenses an independent boundary between complete dosage heads: $input', ({ input, segments, kind, phases }) => {
    const { plan, sign, graph, clauses } = observeSelectedRegimen(input);
    expect(plan.segments.map(segment => segment.text)).toEqual(segments);
    expect(plan.segments.map(segment => input.slice(segment.start, segment.end))).toEqual(segments);
    const utterance = sign!.synsem.cont.utterance!;
    expect(utterance.members).toHaveLength(2);
    expect(utterance.members.map(member => member.phase)).toEqual(phases);
    expect(graph.sequences).toEqual([]);
    expect(utterance.members.map(member => member.synsem.valence.site?.coding?.code))
      .toEqual(['1290032005', '1290031003']);
    expect(utterance.members.map(member => member.synsem.head.dose))
      .toMatchObject([{ value: 1, unit: 'drop' }, { value: 1, unit: 'drop' }]);
    expect(utterance.members.map(member => member.synsem.head.schedule))
      .toMatchObject([
        { frequency: 4, period: 1, periodUnit: 'd', duration: 7, durationUnit: 'd' },
        { frequency: 2, period: 1, periodUnit: 'd' }
      ]);
    expect(utterance.members.map(member => member.synsem.head.schedule?.duration))
      .toEqual([7, undefined]);
    expect(utterance.members.map(member => member.synsem.head.schedule?.count))
      .toEqual([undefined, undefined]);
    expect(clauses.map(clause => clause.site?.coding?.code)).toEqual(['1290032005', '1290031003']);
    expect(clauses.map(clause => clause.dose))
      .toEqual([{ value: 1, unit: 'drop' }, { value: 1, unit: 'drop' }]);
    expect(clauses.map(clause => clause.schedule?.frequency)).toEqual([4, 2]);
    expect(clauses.map(clause => clause.schedule?.duration)).toEqual([7, undefined]);

    // Unmarked complete target/cadence daughters are concurrent coordination.
    // A period retains its independent boundary without inventing a sequence.
    const first = plan.segments[0], second = plan.segments[1];
    expect(input.slice(first.end, second.start)).toBe(kind === 'coordination' ? ' ' : '. ');
    const range = { start: first.end, end: kind === 'coordination' ? second.start : first.end + 1 };
    expect(plan.relations).toEqual([
      expect.objectContaining({
        from: 0, to: 1, kind, range,
        rule: 'hpsg.phrase.utterance'
      })
    ]);
    expect(utterance.links).toEqual([
      expect.objectContaining({ from: 0, to: 1, kind, sourceRange: range })
    ]);
    if (kind === 'coordination') {
      expect(utterance.links[0].implicit).toBe(true);
      expect(utterance.links[0].phaseBoundary).toBeUndefined();
    } else expect(utterance.links[0].phaseBoundary).toBe(true);
  });

  it('does not treat a coordinated SITE-NP followed by one dose as two dosage heads', () => {
    const input = 'OD and OS 1 drop BID';
    const sign = parseClauseSign(input);
    expect(sign).toBeDefined();
    expect(input.slice(sign!.tokens[0].sourceStart, sign!.tokens[sign!.tokens.length - 1].sourceEnd)).toBe(input);
    expect(selectedUtteranceSourceMembers(sign)?.length ?? 1).toBe(1);
    expect(sign?.synsem.cont.utterance?.links ?? []).toEqual([]);
    expect(sign?.synsem.valence.site?.coordination?.coordination).toBe('conjunction');
    expect(sign?.synsem.valence.site?.coordination?.targets).toHaveLength(2);
  });

  it('receives a compact sentence period without splitting the decimal dose', () => {
    const input = 'OD 0.5 drop BID.OS 1 drop QID';
    const { plan } = observeSelectedRegimen(input);
    expect(plan.segments.map(segment => segment.text)).toEqual([
      'OD 0.5 drop BID',
      'OS 1 drop QID'
    ]);
    expect(plan.relations).toEqual([
      expect.objectContaining({ kind: 'independent', rule: 'hpsg.phrase.utterance' })
    ]);
  });

  it.each([
    ['sequence', 'instill 1 drop in left eye then 2 drops in right eye twice daily'],
    ['independent punctuation', 'instill 1 drop in left eye; instill 2 drops in right eye twice daily'],
    ['independently headed and-clause', 'instill 1 drop in left eye and instill 2 drops in right eye twice daily'],
    ['partial right parse', 'instill 1 drop in left eye and 2 drops in right eye twice daily frobnicate']
  ])('does not extend cadence over %s', (label, input) => {
    const parsed = parseSig(input);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[0].fhir.timing).toBeUndefined();
    expect(parsed.items[1].fhir.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: 'd' });
    expect(parsed.items[0].meta.canonical.clauses[0].evidence.some(item =>
      item.rule === 'hpsg.cx.coordination.trailing-shared-cadence'
    )).toBe(false);
    if (label === 'partial right parse') {
      expect(parsed.items[1].meta.canonical.clauses[0].instructionGraph?.opaqueSpans)
        .toContainEqual(expect.objectContaining({ text: 'frobnicate' }));
    }
  });

  it('shares cadence and duration with an implicit typed eye-dose administration', () => {
    const input = '1 drop in left eye and 2 drops in right eye twice daily x7d';
    const parsed = parseSig(input);
    expectBid(parsed.items);
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.boundsDuration?.value))
      .toEqual([7, 7]);
    expect(parsed.items.map(item => item.meta.canonical.clauses[0].schedule?.duration))
      .toEqual([7, 7]);
    expect(parsed.meta.leftoverText).toBeUndefined();
  });

  it.each([
    '1 drop OD BID and 2 drops OS QID, continue for 14 days',
    'Instill 1 drop right eye BID and 2 drops left eye QID; continue for14days',
    '1 drop OD BID and 2 drops OS QID for14days'
  ])('scopes the typed terminal course over both coordinated eye doses: %s', input => {
    const parsed = parseSig(input);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(item => item.fhir.site?.text))
      .toEqual(['right eye', 'left eye']);
    expect(parsed.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value))
      .toEqual([1, 2]);
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.frequency))
      .toEqual([2, 4]);
    expect(parsed.items.map(item => item.meta.canonical.clauses[0].schedule?.duration))
      .toEqual([14, 14]);
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.boundsDuration))
      .toEqual([
        expect.objectContaining({ value: 14, code: 'd' }),
        expect.objectContaining({ value: 14, code: 'd' })
      ]);

    const strictR5 = toFhirR5Dosages(parsed.fhirNext);
    expect(strictR5.map(item => item.timing?.repeat?.boundsDuration))
      .toEqual([
        expect.objectContaining({ value: 14, code: 'd' }),
        expect.objectContaining({ value: 14, code: 'd' })
      ]);
    const restoredR6 = toDosageDetails(strictR5);
    expect(restoredR6.step).toHaveLength(1);
    expect(restoredR6.step[0].component).toHaveLength(2);
    expect(restoredR6.step[0].end?.offsetDuration)
      .toMatchObject({ value: 14, code: 'd' });
    expect(parsed.input).toBe(input);
  });

  it('consumes typed continue-treatment duration valence without depending on its surface verb', () => {
    const input = '1 drop OD BID and 2 drops OS QID, persist for 14 days';
    const parsed = parseSig(input, {
      instructionActionMap: {
        persist: {
          code: 'continue-treatment',
          semanticClass: 'course',
          display: 'Continue treatment',
          procedural: true,
          argumentParser: 'duration',
          realizer: 'duration'
        }
      }
    });
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.boundsDuration?.value))
      .toEqual([14, 14]);
    expect(parsed.items.map(item => item.meta.canonical.clauses[0].schedule?.duration))
      .toEqual([14, 14]);
    expect(parsed.items[1].meta.canonical.clauses[0].instructionGraph?.actions[0])
      .toMatchObject({
        predicate: { lemma: 'continue-treatment', semanticClass: 'course' },
        args: [{ role: 'duration', quantity: { value: 14, unit: 'd' } }]
      });
    expect(parsed.items[0].meta.canonical.clauses[0].evidence.some(item =>
      item.rule === 'hpsg.cx.coordination.trailing-shared-course-duration'
    )).toBe(true);
  });

  it('keeps explicit eye-specific courses local instead of spreading the terminal course', () => {
    const parsed = parseSig(
      '1 drop OD BID for 7 days and 2 drops OS QID for 14 days'
    );
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(item => item.fhir.site?.text))
      .toEqual(['right eye', 'left eye']);
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.boundsDuration?.value))
      .toEqual([7, 14]);
    expect(parsed.fhirNext.step[0].end).toBeUndefined();
  });

  it.each([
    '1 drop OD BID; 2 drops OS QID for 14 days',
    '1 drop OD BID; 2 drops OS QID, continue for 14 days'
  ])('keeps a terminal eye course on its semicolon-independent regimen: %s', input => {
    const parsed = parseSig(input);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(item => item.fhir.site?.text))
      .toEqual(['right eye', 'left eye']);
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.boundsDuration?.value))
      .toEqual([undefined, 14]);
    expect(parsed.fhirNext.step[0].end).toBeUndefined();
    expect(parsed.items[0].meta.canonical.clauses[0].evidence.some(item =>
      item.rule.includes('shared-course-duration')
    )).toBe(false);
  });

  it.each([
    {
      input: 'Take 1 tab qAM and 2 tabs qPM for 7 days',
      headText: 'Take', connectorText: 'and', courseText: 'for 7 days',
      doses: [1, 2],
      whens: ['MORN', 'EVE'],
      duration: 7,
      unit: 'd'
    },
    {
      input: 'Take 0.5 tablet each morning and 1.5 tablets each evening for 14 days',
      headText: 'Take', connectorText: 'and', courseText: 'for 14 days',
      doses: [0.5, 1.5],
      whens: ['MORN', 'EVE'],
      duration: 14,
      unit: 'd'
    },
    {
      input: 'รับประทาน ครึ่งเม็ดเช้า และ 1 เม็ดเย็น 2 สัปดาห์',
      headText: 'รับประทาน', connectorText: 'และ', courseText: '2 สัปดาห์',
      doses: [0.5, 1],
      whens: ['MORN', 'EVE'],
      duration: 2,
      unit: 'wk'
    }
  ])('scopes one terminal course over distinct coordinated daily doses: $input', ({
    input, doses, whens, duration, unit, headText, connectorText, courseText
  }) => {
    const { parsed, sign } = observeSelectedRegimen(input);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value))
      .toEqual(doses);
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.when?.[0]))
      .toEqual(whens);
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.boundsDuration))
      .toEqual([
        expect.objectContaining({ value: duration, code: unit }),
        expect.objectContaining({ value: duration, code: unit })
      ]);
    expect(parsed.items.map(item => item.meta.canonical.clauses[0].schedule?.duration))
      .toEqual([duration, duration]);
    const utterance = sign.synsem.cont.utterance!;
    expect(utterance.pending).toBeUndefined();
    expect(utterance.members).toHaveLength(2);
    expect(utterance.members.map(member => member.phase)).toEqual([0, 0]);
    const connectorRange = {
      start: input.indexOf(connectorText),
      end: input.indexOf(connectorText) + connectorText.length
    };
    expect(utterance.links).toEqual([
      expect.objectContaining({ kind: 'coordination', from: 0, to: 1, sourceRange: connectorRange })
    ]);
    const [left, right] = utterance.members.map(member => member.synsem);
    expect(left.head.method?.sourceRange).toEqual({ start: 0, end: headText.length });
    expect(right.head.method?.sourceRange).toEqual(left.head.method!.sourceRange);
    expect([left.head.dose?.value, right.head.dose?.value]).toEqual(doses);
    expect([left.head.schedule?.when?.[0], right.head.schedule?.when?.[0]]).toEqual(whens);
    const courseRange = { start: input.lastIndexOf(courseText), end: input.length };
    expect(right.valence.temporal?.durations).toContainEqual(
      expect.objectContaining({ kind: 'duration', sourceRange: courseRange })
    );
    for (const member of [left, right]) {
      expect(member.head.schedule).toMatchObject({ duration, durationUnit: unit });
      expect(member.head.schedule?.sourceRanges).toContainEqual(courseRange);
    }
    expect(parsed.items[0].meta.canonical.clauses[0].evidence.flatMap(item => item.spans))
      .toContainEqual(expect.objectContaining({ ...courseRange, text: courseText }));
    expect(parsed.fhirNext.step).toHaveLength(1);
    expect(parsed.fhirNext.step[0].component).toHaveLength(2);
    expect(parsed.fhirNext.step[0].end?.offsetDuration).toMatchObject({
      value: duration,
      code: unit
    });
    expect(parsed.input).toBe(input);
  });

  it('keeps explicitly distinct coordinated course durations local to each slot', () => {
    const parsed = parseSig(
      'Take 1 tab qAM for 3 days and 2 tabs qPM for 7 days'
    );
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.boundsDuration?.value))
      .toEqual([3, 7]);
    expect(parsed.items.map(item => item.meta.canonical.clauses[0].schedule?.duration))
      .toEqual([3, 7]);
    expect(parsed.items[0].meta.canonical.clauses[0].evidence.some(item =>
      item.rule.includes('shared-course-duration')
    )).toBe(false);
  });

  it('does not spread a terminal duration across an independent regimen boundary', () => {
    const parsed = parseSig('Take 1 tab qAM; Take 2 tabs qPM for 7 days');
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.boundsDuration?.value))
      .toEqual([undefined, 7]);
    expect(parsed.items[0].meta.canonical.clauses[0].evidence.some(item =>
      item.rule.includes('shared-course-duration')
    )).toBe(false);
  });

  it('preserves an explicit left cadence instead of overriding it', () => {
    const parsed = parseSig(
      'instill 1 drop in left eye once daily and 2 drops in right eye twice daily'
    );
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.frequency)).toEqual([1, 2]);
  });

  it('keeps the supported local cadence when an additional cadence is unresolved', () => {
    const parsed = parseSig(
      'instill 1 drop in left eye and 2 drops in right eye twice daily q8h'
    );
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(item => item.fhir.site?.text)).toEqual(['left eye', 'right eye']);
    expect(parsed.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value))
      .toEqual([1, 2]);
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.frequency))
      .toEqual([undefined, 2]);
    expect(parsed.items[1].meta.leftoverText).toContain('q8h');
    expect(parsed.items[0].meta.canonical.clauses[0].evidence.some(item =>
      item.rule === 'hpsg.cx.coordination.trailing-shared-cadence'
    )).toBe(false);
  });
});

describe("Thai QOD cadence and excluded-day lexical separation", () => {
  it("matches each genuine exclusion relative to its own HPSG source lead", () => {
    const input = "Take 1 tablet daily except Sunday; Take 1 tablet BID except Wednesday";
    const first = input.indexOf("except");
    const second = input.lastIndexOf("except");
    expect(matchCalendarExclusion(input, undefined, undefined, undefined, first))
      .toMatchObject({ start: first, excluded: ["sun"] });
    expect(matchCalendarExclusion(input, undefined, undefined, undefined, second))
      .toMatchObject({ start: second, excluded: ["wed"] });
  });

  it.each([
    ["Take 1 tablet except Sunday BID", ["sun"], "BID", "except Sunday"],
    ["Take 1 tablet except public holidays twice daily", undefined, "BID", "except public holidays"]
  ] as const)("preserves a following timing phrase separately from the exclusion: %s", (
    input, excluded, timing, source
  ) => {
    const parsed = parseSig(input);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.schedule).toMatchObject({ timingCode: timing, frequency: 2, period: 1, periodUnit: "d" });
    if (excluded) expect(getDosageExcludedWeekdays(parsed.fhir)).toEqual([...excluded]);
    else expect(clause.clinicalAdjuncts?.evidence?.some(entry =>
      entry.rule === "hpsg.lex.clinical.calendar-exclusion.unresolved"
    )).toBe(true);
    const ranges = clause.clinicalAdjuncts?.localRanges ?? [];
    expect(ranges.map(range => input.slice(range.start, range.end))).toContain(source);
    expect(parsed.meta.canonical.clauses[0]?.dose).toMatchObject({ value: 1, unit: "tab" });
  });

  it("retains an exact date exclusion with a standalone M/W/F weekday cadence", () => {
    const input = "Take 1 tablet M/W/F except 2026-11-04";
    const parsed = parseSig(input);
    expect(parsed.items).toHaveLength(1);
    const dosage = parsed.fhir;
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 1, unit: "tab" });
    expect(parsed.meta.canonical.clauses[0].schedule?.dayOfWeek).toEqual(["mon", "wed", "fri"]);
    expect(getDosageExcludedDates(dosage)).toEqual(["2026-11-04"]);
    expect(getDosageExcludedDates(toFhirR5Dosages(parsed.fhirNext)[0]))
      .toEqual(["2026-11-04"]);
    const opts = {
      from: "2026-11-01T00:00:00+07:00",
      orderedAt: "2026-11-01T00:00:00+07:00",
      timeZone: "Asia/Bangkok", limit: 5
    };
    const due = nextDueDoses(dosage, opts);
    expect(due.map(time => time.slice(0, 10))).toEqual([
      "2026-11-02", "2026-11-06", "2026-11-09", "2026-11-11", "2026-11-13"
    ]);
    expect(parsed.fhirNext.renderedInstruction).toBe(input);
  });

  it("does not consume an after-exclusion BID cadence as unresolved holiday text", () => {
    const input = "Take 1 tablet except holidays BID";
    const parsed = parseSig(input);
    const schedule = parsed.meta.canonical.clauses[0].schedule;
    expect(schedule).toMatchObject({ timingCode: "BID", frequency: 2, period: 1, periodUnit: "d" });
    const unresolved = parsed.meta.canonical.clauses[0].clinicalAdjuncts;
    expect(unresolved?.evidence?.some(entry =>
      entry.rule === "hpsg.lex.clinical.calendar-exclusion.unresolved"
    )).toBe(true);
    expect(unresolved?.localRanges).toContainEqual({
      start: input.indexOf("except"), end: input.indexOf("BID") - 1
    });
    expect(parsed.meta.leftoverText).toContain("holidays");
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(parsed.fhir.timing?.repeat?.frequency).toBe(2);
  });

  it("does not offer an unresolved calendar exclusion for bare วันเว้นวัน", () => {
    const source = "รับประทาน 1 เม็ด วันเว้นวัน";
    const tokens = tokenize(source);
    const qodIndex = tokens.findIndex(token =>
      token.original.includes("วันเว้นวัน"));
    expect(qodIndex).toBeGreaterThanOrEqual(0);
    const context: HpsgClauseContext = {
      state: new ParserState(source, tokens), tokens, limit: tokens.length,
      dateSpans: [], clinicalCache: {}, deps: {} as HpsgClauseContext["deps"]
    };
    expect(calendarExclusionLexicalRule().match(context, qodIndex)).toEqual([]);
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses[0].schedule).toMatchObject({
      period: 2, periodUnit: "d", timingCode: "QOD"
    });
    expect(parsed.meta.canonical.clauses[0].clinicalAdjuncts).toBeUndefined();
  });

  it.each([
    ["รับประทาน 1 เม็ด วันเว้นวัน ยกเว้นวันหยุด", ["sat", "sun"], false],
    ["รับประทาน 1 เม็ด วันเว้นวัน ยกเว้นวันปิดคลินิก", undefined, true],
    ["รับประทาน 1 เม็ด วันเว้นวัน ยกเว้นวันอาทิตย์", ["sun"], false],
    ["Take 1 tablet every other day except Sundays", ["sun"], false]
  ] as const)("preserves QOD while independently recognizing a real exclusion: %s", (
    source, excluded, unresolved
  ) => {
    const parsed = parseSig(source);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.dose).toMatchObject({ value: 1, unit: "tab" });
    expect(clause.schedule).toMatchObject({ period: 2, periodUnit: "d" });
    expect(parsed.fhir.timing?.repeat).toMatchObject({ period: 2, periodUnit: "d" });
    expect(toFhirR5Dosages(parsed.fhirNext)[0].timing?.repeat)
      .toMatchObject({ period: 2, periodUnit: "d" });
    if (excluded) {
      expect(getDosageExcludedWeekdays(parsed.fhir)).toEqual([...excluded]);
      expect(clause.clinicalAdjuncts?.excludedWeekdays).toEqual([...excluded]);
    }
    if (unresolved) {
      expect(clause.clinicalAdjuncts?.evidence?.some(evidence =>
        evidence.rule === "hpsg.lex.clinical.calendar-exclusion.unresolved"
      )).toBe(true);
      expect(clause.clinicalAdjuncts?.localRanges).toContainEqual(
        expect.objectContaining({ start: source.indexOf("ยกเว้น") })
      );
    }
    expect(parsed.fhir.text).toContain(source.slice(-10).trim());
  });

  it("keeps the QOD origin when registered weekend exclusions remove occurrences", () => {
    const source = "รับประทาน 1 เม็ด วันเว้นวัน ยกเว้นวันหยุด";
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    const query = { orderedAt: "2027-01-04T09:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC" };
    const expected = ["04", "06", "08", "12", "14"].map(day => `2027-01-${day}T09:00:00+00:00`);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence).toMatchObject({ period: 2, periodUnit: "d" });
      expect(nextDueDoses(input, { ...query, limit: 5 })).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 14, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 5, unit: "tab", quantityKind: "scheduled" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


describe("round65 selected procedural comma ownership", () => {
  it("keeps a built-in procedural predecessor despite a custom code collision", () => {
    const source = "Rinse the skin, apply 1 g to the rash";
    const options = { instructionActionMap: { flush: { code: "rinse", procedural: false, display: "Flush" } } };
    for (const supplied of [undefined, options])
      expect(createBoundaryPlan(source, supplied).segments).toEqual([{ text: source, start: 0, end: source.length }]);
  });
  it("keeps an internal wait-argument comma despite a custom code collision", () => {
    const source = "Take 1 tablet on empty stomach with water; wait 30 minutes before food, drink, or other meds";
    const options = { instructionActionMap: { delay: { code: "wait", procedural: false, display: "Delay" } } };
    for (const supplied of [undefined, options]) {
      const plan = createBoundaryPlan(source, supplied);
      expect(plan.segments).toEqual([{ text: source, start: 0, end: source.length }]);
      const parsed = parseSig(source, supplied);
      expect(parsed.meta.leftoverText).toBeUndefined();
      const { clauses } = parsed.meta.canonical;
      expect(clauses.filter(clause => clause.dose).map(clause => clause.dose))
        .toEqual([{ value: 1, unit: "tab" }]);
      const constraints = clauses.find(clause => clause.dose)?.additionalInstructions?.map(item => item.text);
      expect(constraints).toEqual(["Take on an empty stomach", "Take with water"]);
      const actions = clauses.flatMap(clause => clause.instructionGraph?.actions ?? []);
      expect(actions.some(action => action.predicate.lemma === "drink")).toBe(false);
      const wait = actions.find(action => action.predicate.lemma === "wait");
      expect(wait?.args).toContainEqual(expect.objectContaining({ role: "duration", quantity: { value: 30, unit: "min" } }));
      expect(wait?.args).toContainEqual(expect.objectContaining({ text: "food, drink, or other meds" }));
      expect(parsed.longText).toMatch(/wait 30 minutes before food, drink or other medicines/iu);
    }
  });
});


describe("round68 selected withholding and successor route ownership", () => {
  it("does not inherit an injection method onto an oral successor when its predecessor omitted the route", () => {
    const parsed = parsePublicSig("Inject 5 mg daily for 2 days, then 10 mg PO from day 3");
    expect(parsed.meta.canonical.clauses).toHaveLength(2);
    expect(parsed.meta.canonical.clauses[0].method?.text).toBe("Inject");
    expect(parsed.meta.canonical.clauses[0].route).toBeUndefined();
    const successor = parsed.meta.canonical.clauses[1];
    expect(successor.dose).toEqual({ value: 10, unit: "mg" });
    expect(successor.route?.code).toBe("26643006");
    expect(successor.method).toBeUndefined();
    for (const rows of [parsed.fhir, toFhirR5Dosages(parsed.fhirNext)]) {
      expect(rows[1].route?.coding?.[0].code).toBe("26643006");
      expect(rows[1].method).toBeUndefined();
    }
  });

  it.each([false, true])("retains the selected Hold pause despite a distinct configured code collision (%s)", configured => {
    const options = configured ? { instructionActionMap: { "custom-mix": {
      ...getMedicationInstructionAction("mix")!, code: "hold", display: "Custom mix", aliases: []
    } } } : undefined;
    const parsed = parsePublicSig("Take 1 tablet daily for 3 days, then hold for 2 days, then resume 1 tablet daily", options);
    expect(parsed.meta.canonical.clauses[1].schedule?.treatmentStartOffsetDays).toBe(5);
    const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 5 };
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))])
      expect(nextDueDoses(input, query)).toEqual([
        "2026-12-01T09:00:00+00:00", "2026-12-02T09:00:00+00:00", "2026-12-03T09:00:00+00:00",
        "2026-12-06T09:00:00+00:00", "2026-12-07T09:00:00+00:00"
      ]);
  });

  it.each(["PO", "IV", ""])("inherits an injection method only with a compatible successor route: %s", route => {
    const parsed = parsePublicSig("Inject 5 mg IV daily for 2 days, then 10 mg " + route + " from day 3");
    expect(parsed.meta.canonical.clauses).toHaveLength(2);
    const successor = parsed.meta.canonical.clauses[1];
    expect(successor.dose).toEqual({ value: 10, unit: "mg" });
    expect(successor.route?.code).toBe(route === "PO" ? "26643006" : "47625008");
    expect(successor.schedule).toMatchObject({ treatmentStartOffsetDays: 2, frequency: 1, period: 1, periodUnit: "d" });
    if (route === "PO") expect(successor.method).toBeUndefined();
    else expect(successor.method?.text).toBe("Inject");
    for (const rows of [parsed.fhir, toFhirR5Dosages(parsed.fhirNext)]) {
      expect(rows[1].route?.coding?.[0].code).toBe(route === "PO" ? "26643006" : "47625008");
      if (route === "PO") expect(rows[1].method).toBeUndefined();
      else expect(rows[1].method?.coding?.[0].code).toBe("740685003");
    }
  });
});


describe("round69 prepared dose phase ownership", () => {
  it.each([
    ["Dissolve 1 tablet in 30 mL water, then drink daily", [1]],
    ["Dissolve 1 tablet in 30 mL water, then drink daily for 3 days, then take 2 tablets daily", [1, 2]]
  ] as const)("preserves an ordinary workflow or separately dosed administration: %s", (source, doses) => {
    const parsed = parsePublicSig(source, { context: { dosageForm: "effervescent tablet" } });
    expect(parsed.meta.canonical.clauses.map(clause => clause.dose?.value)).toEqual(doses);
    expect(parsed.meta.canonical.clauses.every(clause => clause.schedule?.frequency === 1)).toBe(true);
    expect(parsed.meta.canonical.clauses[0].instructionGraph?.actions.filter(action => action.predicate.lemma === "dissolve"))
      .toHaveLength(1);
  });

  it.each([
    "Dissolve 1 tablet in 30 mL water, then drink daily for 3 days, then dissolve 2 tablets in 60 mL water, then drink daily",
    "Dissolve 1 tablet in 30 mL water, then drink daily for 3 days; then dissolve 2 tablets in 60 mL water, then drink daily",
    "ละลาย1เม็ดในน้ำ30มล. แล้วดื่มวันละครั้งนาน3วัน จากนั้นละลาย2เม็ดในน้ำ60มล. แล้วดื่มวันละครั้ง"
  ])("keeps each prepared dose with its following administration: %s", source => {
    const parsed = parsePublicSig(source, { context: { dosageForm: "effervescent tablet" } });
    const clauses = parsed.meta.canonical.clauses;
    expect(clauses).toHaveLength(2);
    expect(clauses.map(clause => clause.dose)).toEqual([{ value: 1, unit: "tab" }, { value: 2, unit: "tab" }]);
    expect(clauses.map(clause => clause.method?.text)).toEqual(["Drink", "Drink"]);
    expect(clauses.map(clause => clause.schedule?.duration)).toEqual([3, undefined]);
    for (let index = 0; index < clauses.length; index++) {
      const clause = clauses[index];
      expect(clause.schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      const graph = clause.instructionGraph!, owner = graph.primaryOwnership!.dose!;
      expect(graph.actions[owner.actionIndex].args[owner.argumentIndex].quantity)
        .toEqual({ value: index + 1, unit: "tab" });
      expect(graph.actions[owner.actionIndex].args.find(arg => arg.role === "substance")?.quantity)
        .toEqual({ value: index === 0 ? 30 : 60, unit: "mL" });
    }
    expect(parsed.meta.canonical.course?.instruction).toBe(source);
    const original = JSON.stringify([parsed.fhir, parsed.fhirNext]);
    const rows: typeof parsed.fhir = JSON.parse(JSON.stringify(parsed.fhir));
    const r6: typeof parsed.fhirNext = JSON.parse(JSON.stringify(parsed.fhirNext));
    expect(rows).toHaveLength(2);
    expect(r6.step).toHaveLength(2);
    for (let index = 0; index < 2; index++) {
      rows[index].doseAndRate![0].doseQuantity!.value = index + 3;
      r6.step![index].component[0].doseAndRate![0].doseQuantity!.value = index + 3;
    }
    for (const input of [rows, r6]) {
      const before = JSON.stringify(input);
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.match(locale === "en" ? /3 tablets/gu : /3 เม็ด/gu)).toHaveLength(1);
        expect(text.match(locale === "en" ? /4 tablets/gu : /4 เม็ด/gu)).toHaveLength(1);
        expect(text).not.toMatch(locale === "en" ? /[12] tablets?/u : /[12] เม็ด/u);
        expect(text.match(locale === "en" ? /30 mL/gu : /30 มิลลิลิตร/gu)).toHaveLength(1);
        expect(text.match(locale === "en" ? /60 mL/gu : /60 มิลลิลิตร/gu)).toHaveLength(1);
        const firstPreparation = text.search(locale === "en"
          ? /dissolve 3 tablets in 30 mL water/iu : /ละลาย\s*3 เม็ดในน้ำ 30 มิลลิลิตร/u);
        const secondPreparation = text.search(locale === "en"
          ? /dissolve 4 tablets in 60 mL water/iu : /ละลาย\s*4 เม็ดในน้ำ 60 มิลลิลิตร/u);
        expect(firstPreparation, text).toBeGreaterThanOrEqual(0);
        expect(secondPreparation).toBeGreaterThan(firstPreparation);
        expect(text.match(locale === "en" ? /drink/giu : /ดื่ม/gu)).toHaveLength(2);
        expect(text.match(locale === "en" ? /once daily/gu : /วันละครั้ง/gu)).toHaveLength(2);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify([parsed.fhir, parsed.fhirNext])).toBe(original);
  });
});


describe("round70 fronted treatment-day onset", () => {
  it.each([",", ""])("keeps day 11 on its successor across an optional comma (%s)", comma => {
    const source = "Take 1 tablet daily at 08:00 for 7 days, then from day 11" + comma + " take 2 tablets";
    const parsed = parsePublicSig(source), clauses = parsed.meta.canonical.clauses;
    expect(clauses).toHaveLength(2);
    expect(clauses.map(clause => clause.dose)).toEqual([{ value: 1, unit: "tab" }, { value: 2, unit: "tab" }]);
    expect(clauses[0].schedule).toMatchObject({ duration: 7, durationUnit: "d", frequency: 1,
      period: 1, periodUnit: "d", timeOfDay: ["08:00:00"] });
    expect(clauses[0].schedule?.treatmentStartOffsetDays).toBeUndefined();
    expect(clauses[1].schedule).toMatchObject({ treatmentStartOffsetDays: 10, phaseStartReference: "treatment-day-start",
      frequency: 1, period: 1, periodUnit: "d", timeOfDay: ["08:00:00"] });
    expect(clauses[1].schedule?.duration).toBeUndefined();
    const query = { orderedAt: "2026-12-01T08:00:00Z", from: "2026-12-01T08:00:00Z", timeZone: "UTC", limit: 9 };
    const due = ["2026-12-01T08:00:00+00:00", "2026-12-02T08:00:00+00:00", "2026-12-03T08:00:00+00:00",
      "2026-12-04T08:00:00+00:00", "2026-12-05T08:00:00+00:00", "2026-12-06T08:00:00+00:00",
      "2026-12-07T08:00:00+00:00", "2026-12-11T08:00:00+00:00", "2026-12-12T08:00:00+00:00"];
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) expect(nextDueDoses(input, query)).toEqual(due);
  });
});


describe("round71 prepared successor without an authored cadence", () => {
  it.each([
    "Dissolve 1 tablet in 30 mL water, then drink daily for 3 days, then dissolve 2 tablets in 60 mL water, then drink",
    "ละลาย1เม็ดในน้ำ30มล. แล้วดื่มวันละครั้งนาน3วัน จากนั้นละลาย2เม็ดในน้ำ60มล. แล้วดื่ม"
  ])("keeps both prepared dose owners without inventing successor timing: %s", source => {
    const parsed = parsePublicSig(source, { context: { dosageForm: "effervescent tablet" } });
    const clauses = parsed.meta.canonical.clauses;
    expect(clauses).toHaveLength(2);
    expect(clauses.map(clause => clause.dose)).toEqual([{ value: 1, unit: "tab" }, { value: 2, unit: "tab" }]);
    expect(clauses.map(clause => clause.method?.text)).toEqual(["Drink", "Drink"]);
    expect(clauses[0].schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", duration: 3, durationUnit: "d" });
    expect(clauses[1].schedule).toBeUndefined();
    expect(parsed.meta.canonical.course?.instruction).toBe(source);
    const rows: typeof parsed.fhir = JSON.parse(JSON.stringify(parsed.fhir));
    const r6: typeof parsed.fhirNext = JSON.parse(JSON.stringify(parsed.fhirNext));
    expect(rows).toHaveLength(2);
    expect(r6.step).toHaveLength(2);
    expect(rows.map(row => row.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1, 2]);
    expect(r6.step!.map(step => step.component[0].doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1, 2]);
    expect(rows[1].timing?.repeat).toBeUndefined();
    expect(r6.step![1].component[0].timing?.repeat).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, rows, r6]) {
      const before = JSON.stringify(input);
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.match(locale === "en" ? /\b1 tablet\b/gu : /(?:^|[^0-9.,+-])1 เม็ด/gu)).toHaveLength(1);
        expect(text.match(locale === "en" ? /\b2 tablets\b/gu : /(?:^|[^0-9.,+-])2 เม็ด/gu)).toHaveLength(1);
        expect(text.match(locale === "en" ? /\b30 mL\b/gu : /(?:^|[^0-9.,+-])30 มิลลิลิตร/gu)).toHaveLength(1);
        expect(text.match(locale === "en" ? /\b60 mL\b/gu : /(?:^|[^0-9.,+-])60 มิลลิลิตร/gu)).toHaveLength(1);
        expect(text).toMatch(locale === "en"
          ? /dissolve 1 tablet in 30 mL water/iu : /ละลาย\s*1 เม็ดในน้ำ 30 มิลลิลิตร/u);
        expect(text).toMatch(locale === "en"
          ? /dissolve 2 tablets in 60 mL water/iu : /ละลาย\s*2 เม็ดในน้ำ 60 มิลลิลิตร/u);
        expect(text.match(locale === "en" ? /drink/giu : /ดื่ม/gu)).toHaveLength(2);
        const cadence = locale === "en" ? "once daily" : "วันละครั้ง";
        const firstDose = text.indexOf(locale === "en" ? "1 tablet" : "1 เม็ด");
        const secondDose = text.indexOf(locale === "en" ? "2 tablets" : "2 เม็ด");
        expect(text.slice(firstDose, secondDose)).toContain(cadence);
        expect(text.slice(secondDose)).not.toContain(cadence);
        expect(text.split(cadence)).toHaveLength(2);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("matches the ordinary untimed successor and preserves a single preparation workflow", () => {
    const plain = parsePublicSig("Take 1 tablet daily for 3 days, then take 2 tablets");
    expect(plain.meta.canonical.clauses.map(clause => clause.dose?.value)).toEqual([1, 2]);
    expect(plain.meta.canonical.clauses[1].schedule).toBeUndefined();
    const single = parsePublicSig("Dissolve 1 tablet in 30 mL water, then drink", {
      context: { dosageForm: "effervescent tablet" }
    });
    expect(single.meta.canonical.clauses).toHaveLength(1);
    expect(single.meta.canonical.clauses[0].dose).toEqual({ value: 1, unit: "tab" });
    expect(single.meta.canonical.clauses[0].method?.text).toBe("Drink");
    expect(single.meta.canonical.clauses[0].schedule).toBeUndefined();
  });
});


describe("round74 selected administration scope", () => {
  it("keeps bedtime when an unrelated safety surface matches the selected head code", () => {
    const options = { instructionActionMap: {
      swallow: { ...getMedicationInstructionAction("swallow")!, code: "clinic-ingest" },
      "clinic-ingest": { code: "clinic-defer", display: "Defer", semanticClass: "procedure",
        procedural: true, safetyScopeTarget: true }
    } };
    const source = "Swallow 1 tablet whole before bedtime", parsed = parsePublicSig(source, options);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.dose).toEqual({ value: 1, unit: "tab" });
    expect(clause.method?.text).toBe("Swallow");
    expect(clause.schedule?.when).toEqual(["HS"]);
    for (const input of [parsed.fhir, parsed.fhirNext, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)))]) {
      const en = formatSig(input, "long", { ...options, locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { ...options, locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/Swallow 1 tablet whole before sleep/u);
      expect(th).toContain("ก่อนนอน");
      expect(th).toContain("ทั้งเม็ด");
    }
  });
});


describe("round76 shared recurrence antecedents", () => {
  it.each([false, true])("copies a timing-reference cadence only when every predecessor agrees (same=%s)", same => {
    const source = "Take 1 tablet daily and 2 tablets " + (same ? "daily" : "every other day") +
      " for 7 days, then 3 tablets at the same time";
    const parsed = parsePublicSig(source);
    const successor = parsed.meta.canonical.clauses[2];
    expect(successor.dose).toMatchObject({ value: 3, unit: "tab" });
    expect(successor.schedule?.timingReference).toBe("previous");
    expect(successor.schedule?.frequency).toBe(same ? 1 : undefined);
    expect(successor.schedule?.period).toBe(same ? 1 : undefined);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-08T00:00:00Z", timeZone: "UTC", limit: 2 };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext)), JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)))]) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      const current = course.stages[course.stages.length - 1].administrations[0];
      expect(current.amounts[0].quantity).toMatchObject({ value: 3, unit: "tab" });
      expect(current.schedule?.recurrence?.frequency).toBe(same ? 1 : undefined);
      expect(current.schedule?.recurrence?.period).toBe(same ? 1 : undefined);
      expect(nextDueDoses(input, query)).toEqual(same
        ? ["2026-12-08T09:00:00+00:00", "2026-12-09T09:00:00+00:00"] : []);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("round76 timing-reference clock compatibility", () => {
  it.each([
    { frequency: 3, words: "three times daily", afterwards: "", clocks: ["08:00", "20:00"] },
    { frequency: 3, words: "three times daily", afterwards: " afterwards", clocks: ["08:00", "20:00"] },
    { frequency: 2, words: "twice daily", afterwards: " afterwards", clocks: ["07:30", "21:30"] },
  ])("keeps current cadence authoritative before inheriting clock anchors ($frequency/$afterwards)", ({ frequency, words, afterwards, clocks }) => {
    const source = "Take 1 tablet at " + clocks.join(" and ") + " for 3 days, then 2 tablets " + words + " at the same times" + afterwards;
    const parsed = parsePublicSig(source);
    const schedule = parsed.meta.canonical.clauses[1].schedule!;
    expect(schedule.frequency).toBe(frequency);
    expect(schedule.timeOfDay).toEqual(frequency === 2 ? clocks.map(clock => clock + ":00") : undefined);
    expect(schedule.timingReference).toBe(frequency === 2 ? undefined : "previous");
    if (afterwards) expect(schedule.evidence?.some(item => item.rule === "hpsg.lex.schedule.trailing-phase-relation" &&
      item.scheduleFields === undefined)).toBe(true);
    const config: NextDueDoseConfig = { frequencyDefaults: {
      byCode: { BID: ["09:00", "17:00"], TID: ["07:00", "13:00", "19:00"] },
    } };
    const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-04T00:00:00Z", timeZone: "UTC", limit: frequency, config };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext)), JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)))]) {
      const before = JSON.stringify(input);
      expect(importCanonicalCourse(input).stages[1].administrations[0].schedule?.recurrence?.clocks)
        .toEqual(frequency === 2 ? clocks.map(clock => clock + ":00") : undefined);
      expect(nextDueDoses(input, query)).toEqual((frequency === 2 ? clocks : ["07:00", "13:00", "19:00"])
        .map(clock => "2026-12-04T" + clock + ":00+00:00"));
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }).totalUnits).toBe(frequency * 2);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("negative meal accompaniment ownership", () => {
  it.each([
    ["Swallow 1 tablet without food", "Swallow 1 tablet without food."],
    ["Swallow 1 tablet with water without food", "Swallow 1 tablet with water without food."]
  ])("keeps the negative meal instruction in %s", (source, expected) => {
    const parsed = parsePublicSig(source);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.dose).toEqual({ value: 1, unit: "tab" });
    expect(clause.raw?.text).toBe(source);
    expect(clause.schedule?.when).toBeUndefined();
    for (const rows of [parsed.fhir, toFhirR5Dosages(parsed.fhirNext)]) {
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].timing?.repeat?.when).toBeUndefined();
    }
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(expected);
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(thai.match(/โดยไม่มี\s*อาหาร/gu)).toHaveLength(1);
      expect(thai).not.toMatch(/Without food|\bfood\b/u);
      expect(thai).not.toContain("พร้อมอาหาร");
      if (source.includes("with water")) expect(thai).toContain("น้ำ");
    }
  });

  it("retains positive meal timing and independent empty-stomach and fasting advice", () => {
    const meal = parsePublicSig("Swallow 1 tablet with food");
    expect(meal.fhir[0].timing?.repeat?.when).toEqual(["C"]);
    expect(formatSig(meal.fhirNext, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Swallow 1 tablet with meals.");
    const empty = parsePublicSig("Take 1 tablet on an empty stomach with water");
    expect(empty.fhir[0].timing?.repeat?.when).toBeUndefined();
    expect(formatSig(empty.fhirNext, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Take 1 tablet orally. On an empty stomach. Take with water.");
    const fasting = parsePublicSig("Take 1 tablet daily while fasting");
    expect(fasting.fhir[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    for (const input of [fasting.meta.canonical.course!, JSON.parse(JSON.stringify(fasting.fhir)),
      JSON.parse(JSON.stringify(fasting.fhirNext))]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.syntax?.instructionGraph?.opaqueSpans?.map(span => span.text)).toEqual(["while fasting"]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Take 1 tablet orally once daily. While fasting.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })
        .match(/while fasting/giu)).toHaveLength(1);
    }
    const awake = parsePublicSig("Take 1 tablet daily while awake");
    expect(awake.meta.canonical.clauses[0].schedule?.eventWindow).toMatchObject({ start: "WAKE", end: "HS" });
    const prn = parsePublicSig("Take 1 tablet daily while fasting PRN for pain");
    expect(prn.meta.canonical.clauses[0].prn?.reason?.text).toBe("pain");
    expect(prn.meta.canonical.clauses[0].instructionGraph?.opaqueSpans?.map(span => span.text)).toEqual(["while fasting"]);
  });

  it.each(["ขณะอดอาหาร", "ขณะที่อดอาหาร"])("keeps the whole Thai fasting qualifier %s outside meal timing", phrase => {
    const source = "ให้รับประทานครั้งละ 1 เม็ด วันละครั้ง " + phrase;
    const parsed = parsePublicSig(source, { locale: "th" });
    expect(parsed.meta.canonical.clauses[0].dose).toEqual({ value: 1, unit: "tab" });
    expect(parsed.fhir[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(parsed.fhir[0].timing?.repeat?.when).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.syntax?.instructionGraph?.opaqueSpans?.map(span => span.text)).toEqual([phrase]);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("รับประทานครั้งละ 1 เม็ด วันละครั้ง. " + phrase + ".");
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).not.toContain("with meals");
    }
    const withMeals = parsePublicSig("รับประทาน 1 เม็ด วันละครั้ง พร้อมอาหาร", { locale: "th" });
    expect(withMeals.fhir[0].timing?.repeat?.when).toEqual(["C"]);
  });
});


describe("prefix guard constituent ownership", () => {
  it.each([
    ["Only if dizzy take 1 tablet, with food", { kind: "state", name: "dizzy", expected: true }],
    ["Only if dizzy, take 1 tablet with food", { kind: "state", name: "dizzy", expected: true }],
    ["If glucose > 180 and dizzy take 1 tablet, with food", { kind: "all", conditions: [
      { kind: "measurement", name: "glucose", operation: "gt", value: 180 },
      { kind: "state", name: "dizzy", expected: true }] }],
    ["If glucose > 180 and dizzy, take 1 tablet with food", { kind: "all", conditions: [
      { kind: "measurement", name: "glucose", operation: "gt", value: 180 },
      { kind: "state", name: "dizzy", expected: true }] }],
    ["เฉพาะเมื่อเวียนศีรษะ ให้รับประทาน 1 เม็ด, พร้อมอาหาร", { kind: "state", name: "เวียนศีรษะ", expected: true }],
    ["เฉพาะเมื่อเวียนศีรษะ, ให้รับประทาน 1 เม็ด พร้อมอาหาร", { kind: "state", name: "เวียนศีรษะ", expected: true }]
  ])("keeps the administration out of the admitted predicate: %s", (input, condition) => {
    const source = input as string, parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    expect(parseMedicationGuard(source)?.condition).toMatchObject(condition);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].dose).toEqual({ value: 1, unit: "tab" });
    for (const course of [parsed.meta.canonical.course!, importCanonicalCourse(parsed.fhir),
        importCanonicalCourse(parsed.fhirNext)]) {
      expect(course.stages[0].administrations).toHaveLength(1);
      expect(course.stages[0].administrations[0].predicate).toMatchObject(condition);
      expect(course.stages[0].administrations[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(course.stages[0].administrations[0].asNeeded).not.toBe(true);
    }
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each([
    ["Take 1 tablet daily; If dizzy, hold the dose", 1, "tab"],
    ["Take 1 tablet daily; If dizzy, do not take 1 tablet", 1, "tab"],
    ["Apply 1 patch daily; If dizzy, do not apply 1 patch", 1, "patch"],
    ["Instill 1 drop daily; If dizzy, do not instill 1 drop", 1, "drop"]
  ] as const)("keeps a true administration prohibition executable: %s", (source, value, unit) => {
    const parsed = parsePublicSig(source);
    for (const course of [parsed.meta.canonical.course!, importCanonicalCourse(parsed.fhir),
        importCanonicalCourse(parsed.fhirNext)]) {
      const administrations = course.stages.flatMap(stage => stage.administrations);
      expect(administrations).toHaveLength(1);
      const administration = administrations[0];
      const predicate = { kind: "not", condition: { kind: "state", name: "dizzy", expected: true } };
      expect(administration.amounts?.[0].quantity).toMatchObject({ value, unit });
      expect(administration.predicate).toMatchObject(predicate);
      const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z",
        timeZone: "UTC", limit: 1 };
      let rejected = 0;
      // The patient is dizzy on the first day only. An unguarded duplicate
      // would incorrectly preserve that day's fixed 09:00 administration.
      expect(nextDueDoses(course, { ...query, evaluateCondition: (condition, at) => {
        expect(condition).toMatchObject(predicate);
        if (at.startsWith("2026-12-01")) { rejected++; return false; }
        return true;
      } })).toEqual(["2026-12-02T09:00:00+00:00"]);
      expect(rejected).toBeGreaterThan(0);
      expect(nextDueDoses(course, { ...query, evaluateCondition: () => true }))
        .toEqual(["2026-12-01T09:00:00+00:00"]);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });
});


describe("site and clock complement ownership", () => {
  it("preserves an exact configured article-bearing site span and full source", () => {
    const source = "Wash the face at 08:00";
    const parsed = parsePublicSig(source, { siteCodeMap: {
      "the face": { text: "selected facial surface", coding: { system: "urn:clinic:anatomy", code: "selected-face" } }
    } });
    const saved = JSON.stringify(parsed), clause = parsed.meta.canonical.clauses[0];
    expect(clause.site).toMatchObject({ text: "selected facial surface",
      coding: { system: "urn:clinic:anatomy", code: "selected-face" }, range: { start: 5, end: 13 } });
    expect(source.slice(clause.site!.range!.start, clause.site!.range!.end)).toBe("the face");
    expect(clause.schedule?.timeOfDay).toEqual(["08:00:00"]);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const administration = importCanonicalCourse(input).stages[0].administrations[0];
      expect(administration.target).toMatchObject({ text: "selected facial surface",
        coding: [{ system: "urn:clinic:anatomy", code: "selected-face" }] });
    }
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });


  it.each([
    ["Wash on the face at 08:00", "face", 12, 16, "89545001", "08:00:00"],
    ["Wash on the face at 8.30", "face", 12, 16, "89545001", "08:30:00"],
    ["Wash on the face at 8 AM", "face", 12, 16, "89545001", "08:00:00"],
    ["Wash the face at 08:00", "face", 9, 13, "89545001", "08:00:00"],
    ["Wash at 08:00 on the face", "face", 21, 25, "89545001", "08:00:00"],
    ["Apply 1 mL to the face at 08:00", "face", 18, 22, "89545001", "08:00:00"],
    ["Wash into the vagina at 08:00", "vagina", 14, 20, "76784001", "08:00:00"],
    ["ล้างบนใบหน้า เวลา 08:00", "face", 6, 12, "89545001", "08:00:00"]
  ] as const)("keeps the clock lead outside the coded Site in %s", (source, text, start, end, code, clock) => {
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.site).toMatchObject({ text, range: { start, end },
      coding: { system: "http://snomed.info/sct", code } });
    expect(source.slice(start, end)).toBe(source.startsWith("ล้าง") ? "ใบหน้า" : text);
    expect(clause.schedule?.timeOfDay).toEqual([clock]);
    expect(clause.schedule?.frequency).toBeUndefined();
    if (source.startsWith("Apply")) expect(clause.dose).toEqual({ value: 1, unit: "mL" });
    if (text === "vagina") expect(clause.route?.code).toBe("16857009");
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const administration = course.stages[0].administrations[0];
      expect(administration.target).toMatchObject({ text,
        coding: [expect.objectContaining({ system: "http://snomed.info/sct", code })] });
      expect(administration.schedule?.recurrence?.clocks).toEqual([clock]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).not.toMatch(/\bat at\b/u);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(clause.raw?.text).toBe(source);
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it("retains the anatomical relation before an independent clock", () => {
    const source = "Wash around the eye at 08:00", parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses[0].site).toMatchObject({ text: "around eye",
      range: { start: 5, end: 19 }, spatialRelation: { relationText: "around", targetText: "eye",
        targetCoding: { system: "http://snomed.info/sct", code: "81745001" } } });
    expect(parsed.meta.canonical.clauses[0].schedule?.timeOfDay).toEqual(["08:00:00"]);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it("preserves an event complement and the independently negated inward action", () => {
    const event = parsePublicSig("Wash on the face before breakfast");
    expect(event.meta.canonical.clauses[0].site).toMatchObject({ text: "face",
      range: { start: 12, end: 16 }, coding: { code: "89545001" } });
    expect(event.meta.canonical.clauses[0].schedule?.when).toEqual(["ACM"]);
    const source = "Do not wash into vagina", negative = parsePublicSig(source);
    expect(negative.meta.canonical.clauses[0].instructionGraph?.actions[0]).toMatchObject({
      polarity: "negate", relation: "into", args: [expect.objectContaining({ role: "site", normalized: "vagina" })]
    });
    expect(negative.meta.canonical.clauses[0].schedule).toBeUndefined();
    expect(negative.fhirNext.renderedInstruction).toBe(source);
  });
});


describe("condition and successor timing ownership", () => {
  it.each(["take 1", "take 1 daily"])("retains a fronted measurement guard for the context-owned dose: %s", consequent => {
    const source = "If systolic BP is above 140 " + consequent;
    const parsed = parsePublicSig(source, { context: { dosageForm: "tablet" } });
    const saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 140 });
      expect(members[0].predicate).toMatchObject({ text: "systolic BP is above 140" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("keeps a quantified activity inside the antecedent of a context-owned dose", () => {
    const source = "Only if you can take 1 tablet, take 1";
    const parsed = parsePublicSig(source, { context: { dosageForm: "tablet" } });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].predicate).toMatchObject({ kind: "state", name: "you can take 1 tablet", text: "you can take 1 tablet" });
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it.each([undefined, { dosageForm: "tablet" }])("keeps an unquantified conditional prohibition as advice (%j)", context => {
    const source = "If dizzy, do not drive", parsed = parsePublicSig(source, { context });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.every(member => !member.amounts?.length && !member.predicate)).toBe(true);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/(?:if dizzy,\s+do not drive|do not drive if dizzy)/iu);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it.each([false, true])("keeps the history count on its own conjunct beside an independent maximum (%s)", capped => {
    const history = "you have vomited no more than twice";
    const source = "Take 1 tablet only if your temperature is above 38 C and " + history +
      (capped ? ", maximum 2 doses per day" : "");
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].predicate).toMatchObject({ kind: "all", conditions: [
        { kind: "measurement", name: "your temperature", operation: "gt", value: 38, unit: "C" },
        { kind: "state", name: history, expected: true, text: history }
      ] });
      expect(members[0].schedule?.recurrence?.countMax).toBeUndefined();
      expect(members[0].schedule?.recurrence?.courseLength).toBeUndefined();
      expect(members[0].schedule?.recurrence?.occurrenceCap).toEqual(capped ? { max: 2, period: 1, periodUnit: "d" } : undefined);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(history);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    { partial: "If systolic BP is below 90,", predicate: {
      kind: "measurement", name: "sbp", operation: "lt", value: 90 } },
    { partial: "Only if SBP > 160 and heart rate < 90,", predicate: { kind: "all", conditions: [
      { kind: "measurement", name: "sbp", operation: "gt", value: 160 },
      { kind: "measurement", name: "heart rate", operation: "lt", value: 90 }
    ] } }
  ])("keeps an open guard useful before its consequent: $partial", ({ partial, predicate }) => {
    expect(parseMedicationGuard(partial)?.condition).toMatchObject(predicate);
    const incomplete = parsePublicSig(partial);
    expect(incomplete.fhirNext.renderedInstruction).toBe(partial);
    expect(incomplete.meta.canonical.clauses.every(clause => !clause.dose)).toBe(true);
    const source = partial + " take 1 tablet", complete = parsePublicSig(source);
    for (const input of [complete.meta.canonical.course!, complete.fhir, complete.fhirNext]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].predicate).toMatchObject(predicate);
    }
    expect(complete.fhirNext.renderedInstruction).toBe(source);
  });

  it.each([
    "you have taken at most 2 doses in the past 24 hours",
    "you have vomited no more than twice in 24 hours",
    "you have taken no more than 2 doses in 24 hours",
    "you have taken no more than 2 tablets in 24 hours",
    "you have taken no more than 2 tablets within 24 hours"
  ])("retains a complete medication-history predicate without inventing treatment bounds: %s", condition => {
    const source = "Take 1 tablet only if " + condition;
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.predicate).toMatchObject({ kind: "state", name: condition, text: condition });
      expect(member.schedule?.recurrence?.countMax).toBeUndefined();
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(member.schedule?.recurrence?.occurrenceCap).toBeUndefined();
      expect(member.limits).toBeUndefined();
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each([false, true])("keeps medication history separate from an independent treatment maximum (%s)", capped => {
    const condition = "you have taken no more than 2 tablets within 24 hours";
    const source = "Take 1 tablet every 6 hours only if " + condition +
      (capped ? ", maximum 2 tablets per day." : ".");
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    const expected = { kind: "state", name: condition, text: condition };
    const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 4 };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.predicate).toMatchObject(expected);
      expect(member.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
      expect(member.schedule?.recurrence?.occurrenceCap).toBeUndefined();
      expect(member.schedule?.recurrence?.countMax).toBeUndefined();
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      if (capped) {
        expect(member.limits).toHaveLength(1);
        expect(member.limits?.[0]).toMatchObject({ scope: "period", amount: { value: 2, unit: "tab" },
          period: { value: 1, unit: "d" } });
      } else expect(member.limits).toBeUndefined();
      expect(nextDueDoses(input, { ...query, evaluateCondition: condition => {
        expect(condition).toMatchObject(expected); return true;
      } })).toEqual(capped ? [
        "2026-12-01T00:00:00+00:00", "2026-12-01T06:00:00+00:00",
        "2026-12-02T00:00:00+00:00", "2026-12-02T06:00:00+00:00"
      ] : ["2026-12-01T00:00:00+00:00", "2026-12-01T06:00:00+00:00",
        "2026-12-01T12:00:00+00:00", "2026-12-01T18:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d",
        evaluateCondition: () => true }).totalUnits).toBe(capped ? 2 : 4);
      let calls = 0;
      const reject = (condition: unknown) => { expect(condition).toMatchObject(expected); calls++; return false; };
      expect(nextDueDoses(input, { ...query, evaluateCondition: reject })).toEqual([]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d",
        evaluateCondition: reject }).totalUnits).toBe(0);
      expect(calls).toBeGreaterThan(0);
      for (const locale of ["en", "th"] as const) {
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain(condition);
      }
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each([
    { suffix: "call the clinic if you have vomited no more than once in 24 hours.",
      condition: "if you have vomited no more than once in 24 hours", th: "ถ้าyou have vomited no more than once in 24 hours", kind: "if" },
    { suffix: "when you have vomited no more than once in 24 hours, call the clinic.",
      condition: "when you have vomited no more than once in 24 hours", th: "เมื่อyou have vomited no more than once in 24 hours", kind: "when" },
    { suffix: "call the clinic if you have taken no more than 1 tablet in 24 hours.",
      condition: "if you have taken no more than 1 tablet in 24 hours", th: "ถ้าyou have taken no more than 1 tablet in 24 hours", kind: "if" }
  ])("keeps counseling history out of the medication ceiling: $suffix", ({ suffix, condition, th, kind }) => {
    const source = "When SBP > 160, take 1 tablet every 6 hours for 2 days, maximum 2 tablets/day; " + suffix;
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    const predicate = { kind: "measurement", name: "sbp", operation: "gt", value: 160 };
    const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["call"]);
    expect(graph.relations).toContainEqual(expect.objectContaining({ kind, toActionIndex: 0,
      text: expect.stringContaining(condition) }));
    const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 6 };
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0], recurrence = member.schedule?.recurrence;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.predicate).toMatchObject(predicate);
      expect(recurrence).toMatchObject({ period: 6, periodUnit: "h", courseLength: { value: 2 } });
      expect(recurrence?.courseLength?.code ?? recurrence?.courseLength?.unit).toBe("d");
      expect(recurrence?.occurrenceCap).toBeUndefined();
      expect(recurrence?.countMax).toBeUndefined();
      expect(member.asNeeded).not.toBe(true);
      expect(member.limits).toHaveLength(1);
      expect(member.limits?.[0]).toMatchObject({ scope: "period", amount: { value: 2, unit: "tab" },
        period: { value: 1, unit: "d" } });
      expect(nextDueDoses(input, { ...query, evaluateCondition: () => true })).toEqual([
        "2026-12-01T00:00:00+00:00", "2026-12-01T06:00:00+00:00",
        "2026-12-02T00:00:00+00:00", "2026-12-02T06:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d",
        evaluateCondition: () => true }).totalUnits).toBe(4);
      let rejectedCalls = 0;
      const reject = (condition: unknown) => {
        expect(condition).toMatchObject(predicate); rejectedCalls++; return false;
      };
      expect(nextDueDoses(input, { ...query, evaluateCondition: reject })).toEqual([]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d",
        evaluateCondition: reject }).totalUnits).toBe(0);
      expect(rejectedCalls).toBeGreaterThan(0);
      for (const locale of ["en", "th"] as const) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(preview).toContain("SBP > 160");
        expect(preview.toLowerCase()).toContain(locale === "th" ? th : condition);
        expect(preview).toContain(locale === "en" ? "maximum: 2 tablets per 1 day" : "สูงสุด 2 เม็ดต่อ 1 วัน");
      }
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("retains a separated occurrence cap beside the complete predicate", () => {
    const source = "Take 1 tablet only if you have taken at most 2 doses, maximum 4 doses per day";
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].predicate).toMatchObject({ kind: "state", name: "you have taken at most 2 doses" });
      expect(members[0].schedule?.recurrence).toMatchObject({ occurrenceCap: { max: 4, period: 1, periodUnit: "d" } });
      expect(members[0].schedule?.recurrence?.countMax).toBeUndefined();
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it.each(["take 1 tablet and call the clinic.", "take 1 tablet daily for 2 days and call the clinic."])(
    "keeps the prefix blood-pressure guard on the dose before counseling: %s", directive => {
    const source = "If systolic BP is above 140, " + directive, parsed = parsePublicSig(source);
    const predicate = { kind: "measurement", name: "sbp", operation: "gt", value: 140 };
    const before = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(input), members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].predicate).toMatchObject(predicate);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase())
        .toContain("call the clinic");
      if (directive.includes("daily")) {
        const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 3 };
        let calls = 0;
        expect(nextDueDoses(input, { ...query, evaluateCondition: condition => {
          expect(condition).toMatchObject(predicate); calls++; return false;
        } })).toEqual([]);
        expect(calls).toBeGreaterThan(0);
        expect(nextDueDoses(input, { ...query, evaluateCondition: () => true })).toEqual([
          "2026-12-01T09:00:00+00:00", "2026-12-02T09:00:00+00:00"
        ]);
      }
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("keeps independent conditional counseling beside a prefix medication guard", () => {
    const source = "If systolic BP is above 140, take 1 tablet at 08:00 daily for 2 days; call the clinic if dizzy.";
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    const predicate = { kind: "measurement", name: "sbp", operation: "gt", value: 140 };
    const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["call"]);
    expect(graph.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0, text: "if dizzy" }));
    const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 3 };
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].predicate).toMatchObject(predicate);
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", clocks: ["08:00:00"] });
      expect(nextDueDoses(input, { ...query, evaluateCondition: condition => {
        expect(condition).toMatchObject(predicate);
        return false;
      } })).toEqual([]);
      expect(nextDueDoses(input, { ...query, evaluateCondition: () => true })).toEqual([
        "2026-12-01T08:00:00+00:00", "2026-12-02T08:00:00+00:00"
      ]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("only if SBP > 140. Call the clinic if dizzy.");
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each([
    ["if it is a dialysis day, hold the morning dose", false, "if"],
    ["hold the morning dose if it is a dialysis day", false, "if"],
    ["if it is a dialysis day, hold the morning dose; call the clinic", true, "if"],
    ["when it is a dialysis day, hold the morning dose; call the clinic", true, "when"]
  ] as const)("keeps predicate activities inside the withholding antecedent: %s", (advice, independentCall, relation) => {
    const source = `Take 1 tablet at 08:00 daily for 2 days; ${advice}.`;
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    const predicate = { kind: "not", condition: { kind: "text", text: "it is a dialysis day" } };
    const clause = parsed.meta.canonical.clauses[0], graph = clause.instructionGraph!;
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual(independentCall ? ["hold", "call"] : ["hold"]);
    expect(graph.relations).toContainEqual(expect.objectContaining({
      kind: relation, toActionIndex: 0, text: expect.stringContaining(`${relation} it is a dialysis day`)
    }));
    expect(clause.clinicalAdjuncts?.calendarDayCondition).toEqual(predicate);
    expect(clause.prn?.enabled).not.toBe(true);
    expect(graph.sourceText).toBe(source);
    const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 3 };
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].predicate).toEqual(predicate);
      expect(members[0].calendarPredicate).toEqual(predicate);
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", clocks: ["08:00:00"] });
      expect(nextDueDoses(input, { ...query, evaluateCondition: (condition, at) => {
        expect(condition).toEqual(predicate);
        return !at.startsWith("2026-12-01");
      } })).toEqual(["2026-12-02T08:00:00+00:00"]);
      expect(nextDueDoses(input, { ...query, evaluateCondition: () => true })).toEqual([
        "2026-12-01T08:00:00+00:00", "2026-12-02T08:00:00+00:00"
      ]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .not.toContain("dialysis day; then");
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each(["When", "If"])("keeps a registered conditional day predicate on the positive dose: %s", marker => {
    const source = `${marker} it is a dialysis day, take 1 tablet at 08:00 daily for 2 days; call the clinic.`;
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    const predicate = { kind: "text", text: "it is a dialysis day" };
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.instructionGraph?.actions.map(action => action.predicate.lemma)).toEqual(["call"]);
    expect(clause.clinicalAdjuncts?.condition).toEqual(predicate);
    expect(clause.clinicalAdjuncts?.calendarDayCondition).toEqual(predicate);
    expect(clause.prn?.enabled).not.toBe(true);
    const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 3 };
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].predicate).toEqual(predicate);
      expect(members[0].calendarPredicate).toEqual(predicate);
      expect(members[0].schedule?.recurrence).toMatchObject({
        frequency: 1, period: 1, periodUnit: "d", clocks: ["08:00:00"],
        courseLength: input === parsed.meta.canonical.course
          ? { value: 2, unit: "d" }
          : { value: 2, unit: "days", system: "http://unitsofmeasure.org", code: "d" }
      });
      expect(nextDueDoses(input, { ...query, evaluateCondition: () => true })).toEqual([
        "2026-12-01T08:00:00+00:00", "2026-12-02T08:00:00+00:00"
      ]);
      let rejected = 0;
      expect(nextDueDoses(input, { ...query, evaluateCondition: condition => {
        expect(condition).toEqual(predicate); rejected += 1; return false;
      } })).toEqual([]);
      expect(rejected).toBeGreaterThan(0);
      expect(nextDueDoses(input, { ...query, evaluateCondition: (_condition, at) =>
        at.startsWith("2026-12-02") })).toEqual(["2026-12-02T08:00:00+00:00"]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Take 1 tablet orally once daily at 8:00 am for 2 days only if it is a dialysis day. Call the clinic.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("รับประทานครั้งละ 1 เม็ด วันละครั้ง เวลา 08:00 เป็นเวลา 2 วัน เฉพาะเมื่อ it is a dialysis day. โทรติดต่อคลินิก.");
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each([
    ["When", "prefix"], ["If", "prefix"], ["When", "postfix"], ["If", "postfix"]
  ] as const)("keeps a selected quantitative guard without an antecedent activity: %s %s", (marker, position) => {
    const source = position === "prefix"
      ? `${marker} SBP > 160, take 1 tablet at 08:00 daily for 2 days.`
      : `Take 1 tablet at 08:00 daily for 2 days ${marker.toLowerCase()} SBP > 160.`;
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    const predicate = { kind: "measurement", name: "sbp", operation: "gt", value: 160 };
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.instructionGraph?.actions ?? []).toEqual([]);
    expect(clause.instructionScopes).toBeUndefined();
    expect(clause.clinicalAdjuncts?.condition).toMatchObject(predicate);
    expect(clause.prn?.enabled).not.toBe(true);
    const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 3 };
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].predicate).toMatchObject(predicate);
      expect(members[0].calendarPredicate).toBeUndefined();
      expect(members[0].schedule?.recurrence).toMatchObject({
        frequency: 1, period: 1, periodUnit: "d", clocks: ["08:00:00"],
        courseLength: input === parsed.meta.canonical.course
          ? { value: 2, unit: "d" }
          : { value: 2, unit: "days", system: "http://unitsofmeasure.org", code: "d" }
      });
      expect(nextDueDoses(input, { ...query, evaluateCondition: () => true })).toEqual([
        "2026-12-01T08:00:00+00:00", "2026-12-02T08:00:00+00:00"
      ]);
      let rejected = 0;
      expect(nextDueDoses(input, { ...query, evaluateCondition: condition => {
        expect(condition).toMatchObject(predicate); rejected += 1; return false;
      } })).toEqual([]);
      expect(rejected).toBeGreaterThan(0);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Take 1 tablet orally once daily at 8:00 am for 2 days only if SBP > 160.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("รับประทานครั้งละ 1 เม็ด วันละครั้ง เวลา 08:00 เป็นเวลา 2 วัน เฉพาะเมื่อ SBP > 160.");
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("keeps a quantitative WHEN guard independent of matching later IF counseling", () => {
    const source = "When SBP > 160, take 1 tablet at 08:00 daily for 2 days; call the clinic if SBP > 160.";
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    const predicate = { kind: "measurement", name: "sbp", operation: "gt", value: 160 };
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.clinicalAdjuncts?.condition).toMatchObject(predicate);
    expect(clause.clinicalAdjuncts?.localRanges).toEqual([{ start: 0, end: source.indexOf(",") }]);
    expect(clause.prn?.enabled).not.toBe(true);
    expect(clause.instructionGraph?.actions.map(action => action.predicate.lemma)).toEqual(["call"]);
    expect(clause.instructionGraph?.relations).toContainEqual(expect.objectContaining({
      kind: "if", toActionIndex: 0, text: "if SBP > 160"
    }));
    const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 3 };
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].predicate).toMatchObject(predicate);
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", clocks: ["08:00:00"] });
      expect(nextDueDoses(input, { ...query, evaluateCondition: () => true })).toEqual([
        "2026-12-01T08:00:00+00:00", "2026-12-02T08:00:00+00:00"
      ]);
      let rejected = 0;
      expect(nextDueDoses(input, { ...query, evaluateCondition: condition => {
        expect(condition).toMatchObject(predicate); rejected += 1; return false;
      } })).toEqual([]);
      expect(rejected).toBeGreaterThan(0);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Take 1 tablet orally once daily at 8:00 am for 2 days only if SBP > 160. Call the clinic if SBP > 160.");
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("separates fallback condition words in Thai while preserving independent counseling and its medication guard", () => {
    const source = "Call the clinic if SBP > 160; when SBP > 160, take 1 tablet every 6 hours for 2 days, no more than 2 doses/day.";
    const parsed = parsePublicSig(source), before = structuredClone(parsed);
    const expected = [
      "2026-12-01T18:00:00+00:00", "2026-12-02T00:00:00+00:00", "2026-12-02T06:00:00+00:00",
      "2026-12-03T00:00:00+00:00", "2026-12-03T06:00:00+00:00"
    ];
    const query = { from: "2026-12-01T18:00:00Z", orderedAt: "2026-12-01T18:00:00Z", timeZone: "UTC", limit: 8 };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = structuredClone(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 160 });
      expect(member.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h",
        courseLength: { value: 2 }, occurrenceCap: { max: 2, period: 1, periodUnit: "d" } });
      expect(member.asNeeded).not.toBe(true);
      expect(member.limits).toBeUndefined();
      const graph = member.syntax?.instructionGraph;
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["call"]);
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0, text: "if SBP > 160" }));
      expect(nextDueDoses(input, { ...query, evaluateCondition: () => true })).toEqual(expected);
      expect(nextDueDoses(input, { ...query, evaluateCondition: () => false })).toEqual([]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d",
        evaluateCondition: () => true }).totalUnits).toBe(5);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d",
        evaluateCondition: () => false }).totalUnits).toBe(0);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("โทรติดต่อคลินิกถ้าSBP > 160. รับประทานครั้งละ 1 เม็ด ทุก 6 ชั่วโมง เป็นเวลา 2 วัน ไม่เกิน 2 ครั้งต่อวัน เฉพาะเมื่อ SBP > 160.");
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Call the clinic if SBP > 160. Take 1 tablet orally every 6 hours for 2 days maximum 2 doses per day only if SBP > 160.");
      expect(input).toEqual(saved);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(parsed).toEqual(before);
  });

  it.each([
    ["Call the clinic if dizzy.", "โทรติดต่อคลินิกถ้าเวียนศีรษะ."],
    ["Call the clinic if อาการ persists.", "โทรติดต่อคลินิก if อาการ persists."]
  ])("preserves the realized condition boundary beside opaque fallback words: %s", (source, expected) => {
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = structuredClone(input);
      const course = importCanonicalCourse(input);
      expect(course.stages.flatMap(stage => stage.administrations).every(member => member.predicate === undefined)).toBe(true);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(expected);
      expect(input).toEqual(saved);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it("keeps Hold unless ability as a positive permission beside independent counseling", () => {
    const source = "Take 1 tablet at 08:00 daily for 2 days; hold the morning dose unless you are able to swallow; call the clinic.";
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    const predicate = { kind: "state", name: "you are able to swallow", expected: true, text: "you are able to swallow" };
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].instructionGraph?.actions.map(action => action.predicate.lemma))
      .toEqual(["hold", "call"]);
    const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 3 };
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].predicate).toEqual(predicate);
      expect(members[0].calendarPredicate).toBeUndefined();
      const unless = members[0].syntax?.instructionGraph?.relations?.find(relation => relation.kind === AdviceRelation.Unless);
      expect(unless).toMatchObject({
        toActionIndex: 0, targetBindingComplete: true,
        condition: { role: AdviceArgumentRole.Condition, text: predicate.text,
          span: { start: source.indexOf(predicate.text), end: source.indexOf(predicate.text) + predicate.text.length } }
      });
      expect(unless?.condition).not.toHaveProperty("operator");
      expect(members[0].schedule?.recurrence).toMatchObject({
        frequency: 1, period: 1, periodUnit: "d", clocks: ["08:00:00"],
        courseLength: input === parsed.meta.canonical.course
          ? { value: 2, unit: "d" }
          : { value: 2, unit: "days", system: "http://unitsofmeasure.org", code: "d" }
      });
      expect(nextDueDoses(input, { ...query, evaluateCondition: () => true })).toEqual([
        "2026-12-01T08:00:00+00:00", "2026-12-02T08:00:00+00:00"
      ]);
      let rejected = 0;
      expect(nextDueDoses(input, { ...query, evaluateCondition: condition => {
        expect(condition).toEqual(predicate); rejected += 1; return false;
      } })).toEqual([]);
      expect(rejected).toBeGreaterThan(0);
      const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(preview).toContain("only if you are able to swallow. Call the clinic.");
      expect(preview.split("you are able to swallow")).toHaveLength(2);
      expect(preview).not.toContain("Hold the morning dose");
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("keeps an authored six-hour successor independent of a preceding daily clock", () => {
    const source = "Take 1 tablet daily at 08:00 for 7 days, then take 2 tablets every 6 hours";
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    const query = { from: "2026-12-08T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 4 };
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      expect(course.stages[0].administrations[0].schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
      const successor = course.stages[1].administrations[0];
      expect(successor.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(successor.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
      expect(successor.schedule?.recurrence?.clocks).toBeUndefined();
      expect(nextDueDoses(input, query)).toEqual(["2026-12-08T00:00:00+00:00", "2026-12-08T06:00:00+00:00",
        "2026-12-08T12:00:00+00:00", "2026-12-08T18:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, from: query.orderedAt, durationValue: 8, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 15, unit: "tab" });
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each([["daily", "08:00:00"], ["every 6 hours at 10:00", "10:00:00"]] as const)(
    "preserves compatible inheritance and the successor's own clock: %s", (cadence, clock) => {
    const source = "Take 1 tablet daily at 08:00 for 7 days, then take 2 tablets " + cadence;
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      expect(importCanonicalCourse(input).stages[1].administrations[0].schedule?.recurrence?.clocks).toEqual([clock]);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it("retains the next-morning onset of one before-breakfast administration", () => {
    const source = "Take 1 tablet once before breakfast the next morning", parsed = parsePublicSig(source);
    const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z",
      timeZone: "UTC", limit: 3, eventClock: { ACM: "07:30", MORN: "11:00" } };
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(course.stages[0].start).toMatchObject({ anchor: "treatment-day-start", displacement: { value: 1 } });
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence?.count).toBe(1);
      expect(member.schedule?.recurrence?.anchors).toContain("ACM");
      expect(member.phaseEnd).toBeUndefined();
      expect(nextDueDoses(input, query)).toEqual(["2026-12-02T07:30:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 1, unit: "tab" });
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it("keeps an explicit next-morning course end unresolved without inventing an onset", () => {
    const source = "Take 1 tablet every 6 hours until breakfast the next morning", parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(course.stages[0].start).toBeUndefined();
      expect(member.onsetDays).toBeUndefined();
      expect(member.phaseEnd).toMatchObject({ anchor: "unresolved", description: "until breakfast the next morning" });
      expect(member.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
      expect(member.schedule?.recurrence?.anchors).toBeUndefined();
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it("keeps a separated occurrence cap beside a glucose threshold", () => {
    const source = "Take 1 tablet only if glucose is above 70, max twice in 24 hours";
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.predicate).toMatchObject({ kind: "measurement", name: "glucose", operation: "gt", value: 70 });
      expect(member.schedule?.recurrence?.occurrenceCap).toEqual({ max: 2, period: 24, periodUnit: "h" });
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it.each(["20mg/24h", "20 mg/24h", "20mg per 24 hours"])(
    "keeps a complete quantity cap separate from its PRN dose: %s", cap => {
    const source = "Take 5 mg as needed, max " + cap, parsed = parsePublicSig(source);
    const before = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mg" });
      expect(members[0].asNeeded).toBe(true);
      expect(members[0].limits).toMatchObject([{ scope: "period", amount: { value: 20, unit: "mg" }, period: { value: 24, unit: "h" } }]);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("keeps a different quantified prohibition independent of the standing dose", () => {
    const source = "Take 1 tablet daily for 2 days; do not take 2 tablets if you miss a dose";
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 3 };
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.predicate).toBeUndefined();
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      let evaluated = 0;
      expect(nextDueDoses(input, { ...query, evaluateCondition: () => { evaluated++; return false; } })).toEqual([
        "2026-12-01T09:00:00+00:00", "2026-12-02T09:00:00+00:00"
      ]);
      expect(evaluated).toBe(0);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("Do not take 2 tablets if you miss a dose.");
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each(["rolling", "consecutive"])("executes the typed elapsed occurrence window: %s", window => {
    const limit = `maximum 2 doses per ${window} 24 hours`;
    const source = "Take 1 tablet every 6 hours for 2 days, " + limit;
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    const query = { from: "2026-12-01T18:00:00Z", orderedAt: "2026-12-01T18:00:00Z", timeZone: "UTC", limit: 5 };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const inputBefore = JSON.stringify(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h", courseLength: { value: 2 } });
      const duration = member.schedule?.recurrence?.courseLength;
      expect(duration?.code ?? duration?.unit).toBe("d");
      expect(member.schedule?.recurrence?.occurrenceCap).toEqual({ max: 2, period: 24, periodUnit: "h" });
      expect(member.schedule?.recurrence?.countMax).toBeUndefined();
      expect(nextDueDoses(input, query)).toEqual([
        "2026-12-01T18:00:00+00:00", "2026-12-02T00:00:00+00:00",
        "2026-12-02T18:00:00+00:00", "2026-12-03T00:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 4, unit: "tab" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase())
        .toContain("maximum 2 doses per 24 hours");
      expect(JSON.stringify(input)).toBe(inputBefore);
    }
    expect(parsed.input).toBe(source);
    expect(parsed.meta.canonical.clauses[0].rawText).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("retains an elapsed occurrence ceiling without replacing it by civil buckets", () => {
    const source = "Take 1 tablet every 4 hours as needed for pain, maximum 1 dose within 6 hours";
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    const civil = parsePublicSig("Take 1 tablet every 4 hours as needed for pain, maximum 1 dose daily");
    const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC",
      limit: 4, evaluateCondition: () => true };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const inputBefore = JSON.stringify(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.asNeeded).toBe(true);
      expect(member.schedule?.recurrence).toMatchObject({ period: 4, periodUnit: "h" });
      expect(member.schedule?.recurrence?.occurrenceCap).toEqual({ max: 1, period: 6, periodUnit: "h" });
      expect(member.schedule?.recurrence?.countMax).toBeUndefined();
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(nextDueDoses(input, query)).toEqual([
        "2026-12-01T00:00:00+00:00", "2026-12-01T08:00:00+00:00",
        "2026-12-01T16:00:00+00:00", "2026-12-02T00:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 3, unit: "tab", quantityKind: "maximum" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase())
        .toContain("per 6 hours");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("ไม่เกิน 1 ครั้งต่อ6 ชั่วโมง");
      expect(JSON.stringify(input)).toBe(inputBefore);
    }
    for (const input of [civil.meta.canonical.course!, civil.fhir, civil.fhirNext]) {
      expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.occurrenceCap)
        .toEqual({ max: 1, period: 1, periodUnit: "d" });
      expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
        "2026-12-01T00:00:00+00:00", "2026-12-02T00:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 1, unit: "tab", quantityKind: "maximum" });
    }
    expect(parsed.input).toBe(source);
    expect(parsed.meta.canonical.clauses[0].rawText).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("keeps a supported elapsed quantity ceiling on the same period constituent", () => {
    const source = "Take 1 tablet every 4 hours for 2 days, maximum 1 tablet within 6 hours";
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 8 };
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.limits).toHaveLength(1);
      expect(member.limits?.[0]).toMatchObject({ scope: "period", amount: { value: 1, unit: "tab" },
        period: { value: 6, unit: "h" } });
      expect(member.schedule?.recurrence?.occurrenceCap).toBeUndefined();
      expect(nextDueDoses(input, query)).toEqual([
        "2026-12-01T00:00:00+00:00", "2026-12-01T08:00:00+00:00", "2026-12-01T16:00:00+00:00",
        "2026-12-02T00:00:00+00:00", "2026-12-02T08:00:00+00:00", "2026-12-02T16:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }).totalUnits).toBe(6);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("keeps the civil occurrence cap executable", () => {
    const source = "Take 1 tablet every 6 hours for 2 days, maximum 2 doses per day";
    const parsed = parsePublicSig(source);
    const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 5 };
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.occurrenceCap)
        .toEqual({ max: 2, period: 1, periodUnit: "d" });
      expect(nextDueDoses(input, query)).toEqual(["2026-12-01T00:00:00+00:00", "2026-12-01T06:00:00+00:00",
        "2026-12-02T00:00:00+00:00", "2026-12-02T06:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 4, unit: "tab" });
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it("uses the explicit clock as the early-morning administration", () => {
    const source = "Take 1 tablet early morning at 06:30 for 2 days", parsed = parsePublicSig(source);
    const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 5,
      eventClock: { "MORN.early": "05:00" } };
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence?.clocks).toEqual(["06:30:00"]);
      expect(member.schedule?.recurrence?.anchors).toBeUndefined();
      expect(nextDueDoses(input, query)).toEqual(["2026-12-01T06:30:00+00:00", "2026-12-02T06:30:00+00:00"]);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it("keeps the qualified early-morning predecessor finite before NEXT", () => {
    const source = "Take 1 tablet early morning at 06:30, then take 2 tablets at 07:00 the next morning";
    const parsed = parsePublicSig(source);
    const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 5,
      eventClock: { "MORN.early": "05:00", MORN: "09:00" } };
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      expect(course.stages[0].administrations[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(course.stages[1].administrations[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(nextDueDoses(input, query)).toEqual(["2026-12-01T06:30:00+00:00", "2026-12-02T07:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 3, unit: "tab" });
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });
});


describe("sequential temporal ownership", () => {
  const query = {
    orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z",
    timeZone: "UTC", limit: 8
  };

  it.each([
    ["in 2 hours 200 mL", true],
    ["after 2 hours 200 mL", true],
    ["200 mL in 2 hours", false]
  ] as const)("keeps a leading interval separate from inherited infusion run time: %s", (tail, delayed) => {
    const source = "Infuse 100 mL over 30 minutes, then " + tail;
    const parsed = parsePublicSig(source);
    const before = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses[1].schedule?.administrationOffsetMinutes).toBe(delayed ? 120 : undefined);
    // A start delay is represented in minutes. Runtime keeps its authored
    // quantity and unit through the selected schedule and both wire views.
    expect(parsed.meta.canonical.clauses[1].schedule?.administrationDuration).toBe(delayed ? undefined : 2);
    expect(parsed.meta.canonical.clauses[1].schedule?.administrationDurationUnit).toBe(delayed ? undefined : "h");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(2);
      const first = stages[0].administrations[0];
      const second = stages[1].administrations[0];
      expect(first.amounts?.[0].quantity).toMatchObject({ value: 100, unit: "mL" });
      expect(first.schedule?.recurrence).toMatchObject({ occurrenceDuration: 30, occurrenceDurationUnit: "min" });
      expect(second.amounts?.[0].quantity).toMatchObject({ value: 200, unit: "mL" });
      expect(second.delayMinutes).toBe(delayed ? 120 : undefined);
      expect(second.schedule?.recurrence?.occurrenceDuration).toBe(delayed ? undefined : 2);
      expect(second.schedule?.recurrence?.occurrenceDurationUnit).toBe(delayed ? undefined : "h");
      expect(second.schedule?.recurrence?.count).toBe(1);
      expect(nextDueDoses(input, query)).toEqual([
        "2026-12-01T00:00:00+00:00",
        delayed ? "2026-12-01T02:30:00+00:00" : "2026-12-01T00:30:00+00:00"
      ]);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each([
    ["daily at the same time for 2 days", true],
    ["from day 32 for 1 month", false]
  ] as const)("keeps cadence selectors separate from a donated clock: %s", (tail, localDaily) => {
    const source = "Take 1 tablet at 09:00 on days 1 and 15 of each month for 1 month, then take 2 tablets " + tail;
    const parsed = parsePublicSig(source);
    const before = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(2);
      expect(stages[0].administrations[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      const second = stages[1].administrations[0];
      expect(second.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      const recurrence = second.schedule?.recurrence;
      expect(recurrence?.clocks).toEqual(["09:00:00"]);
      expect(recurrence?.monthDays).toEqual(localDaily ? undefined : [1, 15]);
      if (localDaily) expect(recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(nextDueDoses(input, query)).toEqual([
        "2026-12-01T09:00:00+00:00", "2026-12-15T09:00:00+00:00",
        "2027-01-01T09:00:00+00:00",
        localDaily ? "2027-01-02T09:00:00+00:00" : "2027-01-15T09:00:00+00:00"
      ]);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each([
    ["daily", true],
    ["daily at the same time", true],
    ["at 08:00 daily", false]
  ] as const)("keeps an inherited meal event and its offset together: %s", (tail, inherited) => {
    const source = "Take 1 tablet daily 30 minutes before dinner for 2 days, then take 2 tablets " + tail + " for 2 days";
    const parsed = parsePublicSig(source);
    const before = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(2);
      const second = stages[1].administrations[0];
      expect(second.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      const recurrence = second.schedule?.recurrence;
      expect(recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(recurrence?.anchors).toEqual(inherited ? ["ACV"] : undefined);
      expect(recurrence?.offset).toBe(inherited ? 30 : undefined);
      expect(recurrence?.clocks).toEqual(inherited ? undefined : ["08:00:00"]);
      expect(nextDueDoses(input, { ...query, eventClock: { CV: "18:00" } })).toEqual([
        "2026-12-01T17:30:00+00:00", "2026-12-02T17:30:00+00:00",
        inherited ? "2026-12-03T17:30:00+00:00" : "2026-12-03T08:00:00+00:00",
        inherited ? "2026-12-04T17:30:00+00:00" : "2026-12-04T08:00:00+00:00"
      ]);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });
});


describe("quantified withholding target ownership", () => {
  const query = { from: "2026-12-07T00:00:00Z", orderedAt: "2026-12-07T00:00:00Z", timeZone: "UTC", limit: 10 };
  const standing = "Take 5 mL at 08:00 and 10 mL at 20:00 daily for 2 days";
  const allTimes = ["2026-12-07T08:00:00+00:00", "2026-12-07T20:00:00+00:00",
    "2026-12-08T08:00:00+00:00", "2026-12-08T20:00:00+00:00"];

  it.each([
    [". If dizzy, do not take 5 mL, and do not take 10 mL.", [true, true], false],
    [". If dizzy, do not take 5 mL.", [true, false], false],
    ["; if dizzy, do not take 5 mL.", [true, false], false],
    [". If dizzy, do not take 5 mL, and do not take 15 mL.", [true, false], false],
    [". If dizzy, do not take 5 mL at 20:00, and do not take 10 mL at 08:00.", [false, false], false],
    [". If dizzy, do not take the 5-mL evening dose, and do not take the 10-mL morning dose.", [false, false], false],
    [". If it is a dialysis day, do not take 5 mL.", [true, false], true]
  ] as const)("keeps each prohibited amount paired with its own timing: %s", (tail, guarded, calendar) => {
    const source = standing + tail, parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      for (let index = 0; index < members.length; index++) {
        const member = members[index];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: index ? 10 : 5, unit: "mL" });
        expect(member.schedule?.recurrence?.clocks).toEqual([index ? "20:00:00" : "08:00:00"]);
        const courseLength = member.schedule?.recurrence?.courseLength;
        expect(courseLength?.value).toBe(2);
        expect(courseLength?.code ?? courseLength?.unit).toBe("d");
        if (guarded[index]) expect(member.predicate).toMatchObject({ kind: "not", condition: calendar
          ? { kind: "text", text: "it is a dialysis day" }
          : { kind: "state", name: "dizzy", expected: true } });
        else expect(member.predicate).toBeUndefined();
        expect(member.calendarPredicate).toEqual(calendar && guarded[index] ? member.predicate : undefined);
      }
      expect(nextDueDoses(input, { ...query, evaluateCondition: () => true })).toEqual(allTimes);
      const remaining = allTimes.filter((_, index) => !guarded[index % 2]);
      expect(nextDueDoses(input, { ...query, evaluateCondition: () => false })).toEqual(remaining);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d",
        evaluateCondition: () => false })).toMatchObject({ totalUnits: (guarded[0] ? 0 : 10) + (guarded[1] ? 0 : 20), unit: "mL" });
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d",
        evaluateCondition: () => true })).toMatchObject({ totalUnits: 30, unit: "mL" });
      // Crossed targets must not erase a standing course bound after day two.
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d",
        evaluateCondition: () => true })).toMatchObject({ totalUnits: 30, unit: "mL" });
      const graph = members.flatMap(member => member.syntax?.instructionGraph ? [member.syntax.instructionGraph] : []).pop();
      expect(graph).toBeDefined();
      for (let action = 0; action < (graph?.actions.length ?? 0); action++) {
        if (graph!.actions[action].polarity !== "negate") continue;
        expect(graph!.relations?.some(relation => relation.kind === "if" && relation.toActionIndex === action)).toBe(true);
      }
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      if (tail.startsWith(";")) {
        for (const member of members) {
          const inheritedGraph = member.syntax?.instructionGraph;
          expect(inheritedGraph?.actions).toHaveLength(1);
          expect(inheritedGraph?.actions[0]).toMatchObject({
            polarity: "negate", predicate: { lemma: "take" }
          });
          expect(inheritedGraph?.relations).toContainEqual(expect.objectContaining({
            kind: "if", toActionIndex: 0, text: "if dizzy,"
          }));
          const condition = inheritedGraph!.relations!.find(relation => relation.kind === "if")!.condition!;
          expect("operator" in condition).toBe(false);
          if (!("operator" in condition)) {
            expect(condition.span).toBeDefined();
            expect(inheritedGraph!.sourceText!.slice(condition.span!.start, condition.span!.end)).toBe("dizzy");
          }
          // The selected quantity owns the noun once; no duplicate opaque Object.
          expect(inheritedGraph?.actions[0].args).toEqual([expect.objectContaining({
            role: "amount", quantity: { value: 5, unit: "mL" }
          })]);
          expect(inheritedGraph?.primaryOwnership?.administrationActionIndex).toBeUndefined();
        }
        const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(thai.match(/ถ้าเวียนศีรษะห้ามรับประทาน 5 มิลลิลิตร/gu)).toHaveLength(1);
        expect(english.match(/If dizzy, do not take 5 mL/gu)).toHaveLength(1);
        expect(thai).not.toContain("ห้ามรับประทาน 5 mL และ 5 mL");
        const first = { kind: "course" as const, stages: [{ administrations: [members[0]] }] };
        for (const locale of ["en", "th"]) for (const realizationMode of ["roundtrip", "normalized"] as const) {
          const single = formatSig(first, "long", { locale, realizationMode });
          expect(single).toContain(locale === "en" ? "If dizzy, do not take 5 mL" : "ถ้าเวียนศีรษะห้ามรับประทาน 5 มิลลิลิตร");
          expect(single).not.toMatch(/10 (?:mL|มิลลิลิตร)/u);
        }
      }
      if (tail.includes("5 mL at 20:00")) {
        expect(graph!.actions.filter(action => action.polarity === "negate").map(action => ({
          amount: action.args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity,
          clock: action.args.find(arg => arg.role === AdviceArgumentRole.Time)?.normalized
        }))).toEqual([
          { amount: { value: 5, unit: "mL" }, clock: "20:00:00" },
          { amount: { value: 10, unit: "mL" }, clock: "08:00:00" }
        ]);
        expect(english).toContain("If dizzy, do not take 5 mL at 20:00");
        expect(english).toContain("do not take 10 mL at 08:00");
        expect(english).not.toContain("do not take 5 mL at 08:00");
        expect(english).not.toContain("do not take 10 mL at 20:00");
      }
      if (tail.includes(", and")) {
        expect(english).toMatch(/If dizzy, do not take[^;]+ and do not take/u);
        expect(english).not.toContain("then do not take");
        const conditions = graph!.relations!.filter(relation => relation.kind === "if");
        expect(conditions.map(relation => relation.toActionIndex)).toEqual([0, 1]);
        expect(conditions.map(relation => "operator" in relation.condition! ? undefined : relation.condition!.coding?.code))
          .toEqual(["404640003", "404640003"]);
        expect(graph!.relations!.some(relation => relation.kind === "then")).toBe(false);
      }
      if (tail.includes("5-mL evening dose")) {
        const evening = graph!.actions[0], object = evening.args.find(argument => argument.role === AdviceArgumentRole.Object)!;
        expect(object).toMatchObject({ text: "the 5-mL evening dose",
          i18n: { en: "the evening dose", th: "มื้อเย็น" } });
        expect(object.coding?.code).toBeUndefined();
        expect(graph!.sourceText!.slice(object.span!.start, object.span!.end)).toBe(object.text);
        expect(evening.args.filter(argument => argument.role === AdviceArgumentRole.Amount))
          .toEqual([expect.objectContaining({ quantity: { value: 5, unit: "mL" } })]);
        const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(thai).toContain("ห้ามรับประทานมื้อเย็น 5 มิลลิลิตร");
        expect(thai).toContain("ห้ามรับประทานมื้อเช้า 10 มิลลิลิตร");
        expect(thai).not.toContain("evening dose");
      }
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each([
    "Take 5 mL at 08:00 daily for 2 days. If dizzy, do not take 5 mL. " +
      "Take 10 mL at 20:00 daily for 2 days. If dizzy, do not take 5 mL.",
    standing + ". If dizzy, do not take 5 mL. If dizzy, do not take 5 mL."
  ])("retains two separately authored identical warning occurrences: %s", source => {
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    const expectedStarts = [...source.matchAll(/do not take 5 mL/gu)].map(match => match.index);
    expect(expectedStarts).toHaveLength(2);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const projected = projectCanonicalCourse(course);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0].quantity)).toEqual([
        expect.objectContaining({ value: 5, unit: "mL" }),
        expect.objectContaining({ value: 10, unit: "mL" })
      ]);
      const occurrenceStarts = new Set<number>();
      for (const member of members) {
        const graph = member.syntax?.instructionGraph;
        if (!graph) continue;
        const offset = source.indexOf(graph.sourceText!);
        expect(offset).toBeGreaterThanOrEqual(0);
        for (let index = 0; index < graph.actions.length; index++) {
          const action = graph.actions[index];
          expect(action).toMatchObject({ polarity: "negate", predicate: { lemma: "take" } });
          expect(action.args).toContainEqual(expect.objectContaining({
            role: "amount", quantity: { value: 5, unit: "mL" }
          }));
          expect(action.span).toBeDefined();
          const start = offset + action.span!.start;
          occurrenceStarts.add(start);
          expect(source.slice(start, offset + action.span!.end)).toBe("do not take 5 mL");
          expect(graph.relations).toContainEqual(expect.objectContaining({
            kind: AdviceRelation.If, toActionIndex: index, text: "If dizzy,"
          }));
        }
      }
      expect([...occurrenceStarts].sort((a, b) => a - b)).toEqual(expectedStarts);
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(english.match(/If dizzy, do not take 5 mL/giu)).toHaveLength(2);
      expect(thai.match(/ถ้าเวียนศีรษะ\s*ห้ามรับประทาน 5 มิลลิลิตร/gu)).toHaveLength(2);
      expect(nextDueDoses(input, { ...query, evaluateCondition: () => true })).toEqual(allTimes);
      expect(calculateTotalUnits({ dosage: input, ...query, evaluateCondition: () => true,
        durationValue: 2, durationUnit: "d" })).toMatchObject({ totalUnits: 30, unit: "mL" });
      expect(course.instruction).toBe(source);
      expect(projected.fhirNext.renderedInstruction).toBe(source);
      expect(projectCanonicalCourse(importCanonicalCourse(input))).toEqual(projected);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("keeps shared-warning callback defaults complete for each selected member", () => {
    const source = standing + "; if dizzy, do not take 5 mL.";
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), projected = projectCanonicalCourse(importCanonicalCourse(input));
      const calls: string[] = [];
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized", i18n: {
        formatLong(context) {
          const clock = context.clause.schedule!.timeOfDay![0]; calls.push(clock);
          expect(context.clause.instructionGraph?.actions).toHaveLength(1);
          expect(context.clause.instructionGraph?.relations).toContainEqual(expect.objectContaining({
            kind: AdviceRelation.If, toActionIndex: 0, text: "if dizzy,"
          }));
          expect(context.defaultText).toContain("If dizzy, do not take 5 mL");
          expect(context.formatDefault("long")).toBe(context.defaultText);
          return clock === "08:00:00" ? "Clinic morning instruction!" : "Clinic evening instruction?";
        }
      } });
      expect(calls).toEqual(["08:00:00", "20:00:00"]);
      expect(text).toContain("Clinic morning instruction!; Clinic evening instruction?");
      expect(projectCanonicalCourse(importCanonicalCourse(input))).toEqual(projected);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("keeps a shared conditional warning without replaying a sibling's dose", () => {
    const source = "5 mL at 08:00 and 10 mL at 20:00 daily for 2 days; if dizzy, do not take 5 mL.";
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual([5, 10]);
      expect(nextDueDoses(input, { ...query, evaluateCondition: () => false })).toEqual([
        "2026-12-07T20:00:00+00:00", "2026-12-08T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d",
        evaluateCondition: () => false })).toMatchObject({ totalUnits: 20, unit: "mL" });
      const first = { kind: "course" as const, stages: [{ administrations: [members[0]] }] };
      for (const locale of ["en", "th"]) for (const realizationMode of ["roundtrip", "normalized"] as const) {
        const rendered = formatSig(first, "long", { locale, realizationMode });
        expect(rendered).toContain(locale === "en" ? "If dizzy, do not take 5 mL" : "ถ้าเวียนศีรษะห้ามรับประทาน 5 มิลลิลิตร");
        expect(rendered).not.toMatch(/10 (?:mL|มิลลิลิตร)/u);
      }
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each([
    [2, false, false, [7, 8, 9, 10, 11, 12, 13]],
    [1, false, false, [8, 9, 10, 11, 12, 13]],
    [2, true, false, [7, 8, 9, 10, 11, 12]],
    [2, false, true, [7, 8, 9, 10, 11, 12, 13]]
  ] as const)("retains the calendar on its quantified warning (%s, independent exclusion %s, guard %s)",
    (amount, excludedSunday, guarded, days) => {
      const source = "Take 1 tablet every morning for 7 days" +
        (excludedSunday ? " except Sunday" : guarded ? " if SBP > 160" : "") +
        ". On Mondays, do not take the " + amount + "-tablet morning dose.";
      const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        const member = members[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.predicate?.kind).toBe(guarded ? "measurement" : undefined);
        const expected = days.map(day => `2026-12-${("0" + day).slice(-2)}T08:00:00+00:00`);
        expect(nextDueDoses(input, { ...query, evaluateCondition: () => true })).toEqual(expected);
        expect(nextDueDoses(input, { ...query, evaluateCondition: () => false })).toEqual(guarded ? [] : expected);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d",
          evaluateCondition: () => true })).toMatchObject({ totalUnits: days.length, unit: "tab" });
        const warning = member.syntax?.instructionGraph?.actions.find(action => action.polarity === "negate");
        expect(warning?.args.some(argument => argument.role === "amount" && argument.quantity?.value === amount &&
          argument.quantity.unit === "tab")).toBe(true);
        expect(warning?.args.some(argument => argument.role === "time" && argument.relation === "on" &&
          argument.text === "Mondays")).toBe(true);
        const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(english).toContain("On Mondays, do not take the " + amount + "-tablet morning dose");
        if (amount === 2 && !excludedSunday) expect(english).not.toContain("except Monday");
      }
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(parsed)).toBe(before);
    });
});


describe("registered withholding calendar and maximum constituents", () => {
  it("uses canonical weekday and attached-amount lexemes without rewriting source", () => {
    const original = getMedicationLexerLocalePack("en");
    let weekdayHits = 0, amountHits = 0;
    registerMedicationLexerLocalePack({
      locale: "en",
      apply: (tokens, input) => (original?.apply(tokens, input) ?? tokens).map((token, index) => {
        if (token.lower === "zonaday") {
          weekdayHits++;
          return { ...token, index, canonical: "monday" };
        }
        if (token.lower === "cliniccap") {
          amountHits++;
          return { ...token, index, canonical: ".5ml" };
        }
        return { ...token, index };
      })
    });
    try {
      const query = { from: "2026-12-07T00:00:00Z", orderedAt: "2026-12-07T00:00:00Z", timeZone: "UTC", limit: 10 };
      const sources = [
        "Take 1 tablet daily on zonaday for 7 days",
        "Take 1 tablet every morning for 7 days. On zonaday, do not take the 1-tablet morning dose.",
        "Take 1 tablet every morning for 7 days. Do not take the 1-tablet morning dose on zonaday.",
        "Take 1 tablet every morning for 7 days. Do not take the 2-tablet morning dose on zonaday."
      ];
      for (let index = 0; index < sources.length; index++) {
        const source = sources[index], parsed = parsePublicSig(source), before = JSON.stringify(parsed);
        const expected = index === 0 ? ["2026-12-07T09:00:00+00:00"] :
          (index === 3 ? [7, 8, 9, 10, 11, 12, 13] : [8, 9, 10, 11, 12, 13])
            .map(day => `2026-12-${("0" + day).slice(-2)}T08:00:00+00:00`);
        for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
          JSON.parse(JSON.stringify(parsed.fhirNext))]) {
          const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
          expect(members).toHaveLength(1);
          expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
          expect(nextDueDoses(input, query)).toEqual(expected);
          expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
            .toMatchObject({ totalUnits: expected.length, unit: "tab" });
          if (index) {
            const warning = members[0].syntax?.instructionGraph?.actions.find(action => action.polarity === "negate");
            expect(warning?.args).toEqual(expect.arrayContaining([
              expect.objectContaining({ role: "time", relation: "on", text: "zonaday" })
            ]));
            const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
            expect(english).toContain("zonaday");
            if (index === 3) {
              expect(english).toContain("Do not take the 2-tablet morning dose on zonaday");
              expect(english).not.toContain("dose in the morning");
            }
          }
        }
        expect(parsed.fhirNext.renderedInstruction).toBe(source);
        expect(JSON.stringify(parsed)).toBe(before);
      }
      const source = "Take 0.25 mL every 6 hours, max cliniccap per day";
      const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 0.25, unit: "mL" });
        expect(member.limits).toEqual(expect.arrayContaining([expect.objectContaining({
          scope: "period", amount: expect.objectContaining({ value: 0.5, unit: "mL" }),
          period: expect.objectContaining({ value: 1 })
        })]));
        expect(member.limits?.[0].period?.code ?? member.limits?.[0].period?.unit).toBe("d");
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 0.5, unit: "mL" });
      }
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(parsed)).toBe(before);
      expect(weekdayHits).toBeGreaterThan(0);
      expect(amountHits).toBeGreaterThan(0);
    } finally {
      registerMedicationLexerLocalePack(original ?? {
        locale: "en", apply: tokens => tokens.map((token, index) => ({ ...token, index }))
      });
    }
  });
});


describe("withholding target identity", () => {
  it.each([
    ["Skip the drops in the left eye on Mondays. Skip the drops in the right eye on Fridays.", ["fri"], ["mon"]],
    ["Skip the drops in the right eye on Fridays. Skip the drops in the left eye on Mondays.", ["fri"], ["mon"]],
    ["Skip the drops in the left eye on Mondays. Skip the drops in the left eye on Fridays.", [], ["mon", "fri"]],
    ["Skip the drops in the left eye on Mondays. Skip the drops in the left eye on Mondays.", [], ["mon"]]
  ] as const)("composes independent site weekday targets without crossing them: %s", (advice, rightDays, leftDays) => {
    const source = "Instill 1 drop in the right eye at 08:00 and 1 drop in the left eye at 20:00 daily for 7 days. " + advice;
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    const query = { from: "2026-11-23T00:00:00Z", orderedAt: "2026-11-23T00:00:00Z", timeZone: "UTC", limit: 20 };
    const all = [
      "2026-11-23T08:00:00+00:00", "2026-11-23T20:00:00+00:00",
      "2026-11-24T08:00:00+00:00", "2026-11-24T20:00:00+00:00",
      "2026-11-25T08:00:00+00:00", "2026-11-25T20:00:00+00:00",
      "2026-11-26T08:00:00+00:00", "2026-11-26T20:00:00+00:00",
      "2026-11-27T08:00:00+00:00", "2026-11-27T20:00:00+00:00",
      "2026-11-28T08:00:00+00:00", "2026-11-28T20:00:00+00:00",
      "2026-11-29T08:00:00+00:00", "2026-11-29T20:00:00+00:00"
    ];
    // Monday evening is always withheld; Friday belongs only to its named eye.
    const omitted = [all[1], ...(rightDays.length ? [all[8]] : leftDays.length === 2 ? [all[9]] : [])];
    const expected = all.filter(at => omitted.indexOf(at) === -1);
    const currentSign = parseClauseSign(parsed.meta.canonical.clauses[1].rawText);
    const target = currentSign?.synsem.cont.clinicalAdjunct?.conditionTarget;
    if (advice.endsWith("Mondays. Skip the drops in the left eye on Mondays.")) {
      expect(target?.members).toBeUndefined();
      expect(target?.excludedWeekdays).toEqual(["mon"]);
    } else {
      expect(target?.members).toHaveLength(2);
      expect(target?.members?.every(member => !member.members)).toBe(true);
    }
    const previews = {
      en: formatSig(parsed.meta.canonical.course!, "long", { locale: "en", realizationMode: "normalized" }),
      th: formatSig(parsed.meta.canonical.course!, "long", { locale: "th", realizationMode: "normalized" })
    };
    expect(previews.en.match(/withhold\b/gi)).toHaveLength(2);
    expect(previews.th.match(/Skip the drops/g)).toHaveLength(2);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const inputBefore = JSON.stringify(input);
      for (const locale of ["en", "th"] as const) {
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toBe(previews[locale]);
      }
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.target?.coding?.[0]?.code)).toEqual(["1290032005", "1290031003"]);
      expect(members.map(member => member.amounts?.[0].quantity)).toMatchObject([
        { value: 1, unit: "drop" }, { value: 1, unit: "drop" }
      ]);
      expect(members.map(member => member.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["20:00:00"]]);
      expect(members[0].excludedWeekdays ?? []).toEqual(rightDays);
      expect((members[1].excludedWeekdays ?? []).slice().sort()).toEqual([...leftDays].sort());
      expect(members.some(member => member.predicate)).toBe(false);
      expect(nextDueDoses(input, query)).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: expected.length, unit: "drop" });
      const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
        .filter(action => action.predicate.lemma === "withhold-administration");
      expect(actions).toHaveLength(2);
      expect(actions.map(action => action.sourceText + ".").join(" ")).toBe(advice);
      for (const action of actions) {
        expect(action.args.some(argument => argument.role === "site" && argument.coding?.code)).toBe(true);
        expect(action.args.some(argument => argument.role === "time" && argument.relation === "on")).toBe(true);
      }
      expect(JSON.stringify(input)).toBe(inputBefore);
    }
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each([". Skip", ", then skip"])("keeps mixed calendar holds and coded advice once in source order: %s", connector => {
    const source = "Instill 1 drop in the right eye at 08:00 and 1 drop in the left eye at 20:00 daily for 7 days. " +
      "Skip the drops in the left eye on Mondays" + connector +
      " the drops in the right eye on Fridays. May cause drowsiness.";
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    const query = { from: "2026-11-23T00:00:00Z", orderedAt: "2026-11-23T00:00:00Z", timeZone: "UTC", limit: 20 };
    const expected = [
      "2026-11-23T08:00:00+00:00",
      "2026-11-24T08:00:00+00:00", "2026-11-24T20:00:00+00:00",
      "2026-11-25T08:00:00+00:00", "2026-11-25T20:00:00+00:00",
      "2026-11-26T08:00:00+00:00", "2026-11-26T20:00:00+00:00",
      "2026-11-27T20:00:00+00:00",
      "2026-11-28T08:00:00+00:00", "2026-11-28T20:00:00+00:00",
      "2026-11-29T08:00:00+00:00", "2026-11-29T20:00:00+00:00"
    ];
    for (const [index, input] of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))].entries()) {
      const inputBefore = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(nextDueDoses(input, query)).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 12, unit: "drop" });
      const member = course.stages.flatMap(stage => stage.administrations)
        .find(value => value.syntax?.additionalInstructions?.length)!;
      expect(member.patientInstruction).toBe(source.slice(source.indexOf("Skip"), -1));
      expect(member.syntax?.instructionGraph?.relations).toContainEqual(expect.objectContaining({
        kind: "then", fromActionIndex: 0, toActionIndex: 1,
        text: connector === ". Skip" ? "." : ", then"
      }));
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        const left = locale === "en" ? "withhold the drops in the left eye on mondays" : "skip the drops in the left eye on mondays";
        const right = locale === "en" ? "withhold the drops in the right eye on fridays" : "skip the drops in the right eye on fridays";
        const cause = locale === "en" ? "may cause drowsiness" : "อาจทำให้ง่วงซึม";
        expect(text.split(left)).toHaveLength(2);
        expect(text.split(right)).toHaveLength(2);
        expect(text.split(cause)).toHaveLength(2);
        expect(text.indexOf(left)).toBeLessThan(text.indexOf(right));
        expect(text.indexOf(right)).toBeLessThan(text.indexOf(cause));
      }
      if (index < 2) {
        expect(formatSig(input, "long", { locale: "en", realizationMode: "roundtrip" })).toBe(source);
      }
      expect(member.syntax?.instructionGraph?.sourceText).toContain(source.slice(source.indexOf("Skip")));
      const projected = projectCanonicalCourse(course);
      expect(projected.fhir.find(row => row.additionalInstruction?.length === 3)?.patientInstruction)
        .toBe(source.slice(source.indexOf("Skip"), -1));
      expect(projected.fhirNext.renderedInstruction).toBe(source);
      expect(projected.fhir.flatMap(row => row.additionalInstruction ?? []).map(row => row.text))
        .toEqual(["Skip the drops in the left eye on Mondays", connector === ". Skip" ? "Skip the drops in the right eye on Fridays" : "skip the drops in the right eye on Fridays", "May cause drowsiness"]);
      expect(JSON.stringify(input)).toBe(inputBefore);
    }
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each(["Do not drive.", "Do not drive if dizzy."])(
    "combines direct holds with the actually rendered graph warning: %s", warning => {
      const source = "Instill 1 drop in the right eye at 08:00 and 1 drop in the left eye at 20:00 daily for 7 days. " +
        "Skip the drops in the left eye on Mondays. Skip the drops in the right eye on Fridays. " + warning;
      const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
      const query = { from: "2026-11-23T00:00:00Z", orderedAt: "2026-11-23T00:00:00Z", timeZone: "UTC", limit: 20 };
      const expected = [
        "2026-11-23T08:00:00+00:00",
        "2026-11-24T08:00:00+00:00", "2026-11-24T20:00:00+00:00",
        "2026-11-25T08:00:00+00:00", "2026-11-25T20:00:00+00:00",
        "2026-11-26T08:00:00+00:00", "2026-11-26T20:00:00+00:00",
        "2026-11-27T20:00:00+00:00",
        "2026-11-28T08:00:00+00:00", "2026-11-28T20:00:00+00:00",
        "2026-11-29T08:00:00+00:00", "2026-11-29T20:00:00+00:00"
      ];
      const patientInstruction = "Skip the drops in the left eye on Mondays. " +
        "Skip the drops in the right eye on Fridays. " + warning.slice(0, -1);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const inputBefore = JSON.stringify(input), course = importCanonicalCourse(input);
        expect(nextDueDoses(input, query)).toEqual(expected);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 12, unit: "drop" });
        const member = course.stages.flatMap(stage => stage.administrations)
          .find(value => value.syntax?.additionalInstructions?.length)!;
        expect(member.patientInstruction).toBe(patientInstruction);
        expect(member.syntax?.instructionGraph?.actions[2]).toMatchObject({
          predicate: { lemma: "drive" }, polarity: "negate"
        });
        if (warning === "Do not drive if dizzy.") {
          expect(member.syntax?.instructionGraph?.relations).toContainEqual(expect.objectContaining({
            kind: "if", toActionIndex: 2, text: "if dizzy"
          }));
        }
        for (const locale of ["en", "th"] as const) {
          const text = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
          const left = locale === "en" ? "withhold the drops in the left eye on mondays" : "skip the drops in the left eye on mondays";
          const right = locale === "en" ? "withhold the drops in the right eye on fridays" : "skip the drops in the right eye on fridays";
          const prohibition = locale === "en" ? "do not drive" : "ห้าม";
          expect(text.split(left)).toHaveLength(2);
          expect(text.split(right)).toHaveLength(2);
          expect(text.split(prohibition)).toHaveLength(2);
          expect(text.indexOf(left)).toBeLessThan(text.indexOf(right));
          expect(text.indexOf(right)).toBeLessThan(text.indexOf(prohibition));
          if (warning === "Do not drive if dizzy.") {
            expect(text).toContain(locale === "en" ? "do not drive if dizzy" : "ถ้าเวียนศีรษะ");
          }
        }
        const projected = projectCanonicalCourse(course);
        expect(projected.fhir.find(row => row.site?.coding?.some(coding =>
          coding.system === "http://snomed.info/sct" && coding.code === "1290031003"
        ))?.patientInstruction).toBe(patientInstruction);
        expect(projected.fhirNext.renderedInstruction).toBe(source);
        expect(JSON.stringify(input)).toBe(inputBefore);
      }
      expect(JSON.stringify(parsed)).toBe(before);
    }
  );

  it("retains both identical authored holds beside an independent coded warning", () => {
    const source = "Instill 1 drop in the right eye at 08:00 and 1 drop in the left eye at 20:00 daily for 7 days. " +
      "Skip the drops in the left eye on Mondays. Skip the drops in the left eye on Mondays. May cause drowsiness.";
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    const query = { from: "2026-11-23T00:00:00Z", orderedAt: "2026-11-23T00:00:00Z", timeZone: "UTC", limit: 20 };
    const expected = [
      "2026-11-23T08:00:00+00:00",
      "2026-11-24T08:00:00+00:00", "2026-11-24T20:00:00+00:00",
      "2026-11-25T08:00:00+00:00", "2026-11-25T20:00:00+00:00",
      "2026-11-26T08:00:00+00:00", "2026-11-26T20:00:00+00:00",
      "2026-11-27T08:00:00+00:00", "2026-11-27T20:00:00+00:00",
      "2026-11-28T08:00:00+00:00", "2026-11-28T20:00:00+00:00",
      "2026-11-29T08:00:00+00:00", "2026-11-29T20:00:00+00:00"
    ];
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const inputBefore = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(nextDueDoses(input, query)).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 13, unit: "drop" });
      const member = course.stages.flatMap(stage => stage.administrations)
        .find(value => value.syntax?.additionalInstructions?.length)!;
      const holds = member.syntax!.additionalInstructions!.flatMap(row => row.frames ?? [])
        .filter(frame => frame.predicate.lemma === "withhold-administration");
      expect(holds).toHaveLength(2);
      expect(holds[0].span.end).toBeLessThan(holds[1].span.start);
      expect(member.patientInstruction).toBe(source.slice(source.indexOf("Skip"), -1));
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        const hold = locale === "en" ? "withhold the drops in the left eye on mondays" : "skip the drops in the left eye on mondays";
        const cause = locale === "en" ? "may cause drowsiness" : "อาจทำให้ง่วงซึม";
        expect(text.split(hold)).toHaveLength(3);
        expect(text.split(cause)).toHaveLength(2);
        expect(text.lastIndexOf(hold)).toBeLessThan(text.indexOf(cause));
      }
      const projected = projectCanonicalCourse(course);
      expect(projected.fhir.flatMap(row => row.additionalInstruction ?? []).map(row => row.text))
        .toEqual(["Skip the drops in the left eye on Mondays", "Skip the drops in the left eye on Mondays", "May cause drowsiness"]);
      expect(projected.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(input)).toBe(inputBefore);
    }
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("retains complete current row occurrences and nested annotations through both wire forms", () => {
    const source = "Instill 1 drop in the right eye at 08:00 and 1 drop in the left eye at 20:00 daily for 7 days. " +
      "Skip the drops in the left eye on Mondays. Skip the drops in the left eye on Mondays.";
    const parsed = parsePublicSig(source);
    const hold = "Skip the drops in the left eye on Mondays";
    const first = { start: source.indexOf(hold), end: source.indexOf(hold) + hold.length };
    const second = { start: source.lastIndexOf(hold), end: source.lastIndexOf(hold) + hold.length };
    expect(first.end).toBeLessThan(second.start);
    const graph = parsed.meta.canonical.course!.stages[0].administrations
      .find(member => member.syntax?.additionalInstructions?.length)!.syntax!.instructionGraph!;
    expect(graph.sourceText).toBe(source);
    expect(graph.actions.map(action => action.span)).toEqual([first, second]);
    const graphUrl = "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph";
    const rowNote = { url: "https://example.org/row-note", valueString: "current advice" };
    const coverageNote = { url: "https://example.org/coverage-note", valueString: "current coverage" };
    const textElement = { id: "owned-text", extension: [
      { url: "https://example.org/text-note", valueString: "text annotation" }
    ] };
    const labelCoding = [{ system: "urn:clinic:labels", display: "Selected calendar instruction",
      id: "label-id", _display: { id: "label-display" }, extension: [
        { url: "https://example.org/code-note", valueString: "nonsemantic coding annotation" }
      ] }];
    for (const input of [JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const rows = Array.isArray(input) ? input : input.step.flatMap((step: any) => step.component ?? []);
      const selectedRows = rows.flatMap((row: any) => row.additionalInstruction ?? []);
      expect(selectedRows).toHaveLength(2);
      const advice = selectedRows.find((row: any) =>
        parseInstructionGraphExtension(row.extension)?.actions[0].sequenceIndex === 0);
      expect(parseInstructionGraphExtension(advice.extension)?.actions[0]).toMatchObject({
        sequenceIndex: 0, span: first
      });
      advice.id = "owned-row";
      advice._text = textElement;
      advice.coding = labelCoding;
      advice.extension.push(rowNote);
      const carrier = advice.extension.find((field: any) => field.url === graphUrl);
      expect(carrier.extension.map((field: any) => field.url)).toEqual(["action", "attachment", "coverage"]);
      expect(carrier.extension.find((field: any) => field.url === "attachment")?.valueCode).toBe("independent");
      const coverage = carrier.extension.find((field: any) => field.url === "coverage");
      coverage.id = "owned-coverage";
      coverage.extension.push(coverageNote);
      coverage.extension.find((field: any) => field.url === "complete").id = "complete-annotation";
      const before = JSON.stringify(input);
      const projected = projectCanonicalCourse(importCanonicalCourse(input));
      for (const current of [projected.fhir, projected.fhirNext]) {
        const normalized = formatSig(current, "long", { locale: "en", realizationMode: "normalized" });
        expect(normalized.match(/withhold\b/gi)).toHaveLength(2);
        const rebuilt = projectCanonicalCourse(importCanonicalCourse(JSON.parse(JSON.stringify(current))));
        const rebuiltRows = rebuilt.fhir.flatMap(row => row.additionalInstruction ?? []);
        expect(rebuiltRows).toHaveLength(2);
        const occurrence0 = rebuiltRows.find(row =>
          parseInstructionGraphExtension(row.extension)?.actions[0].sequenceIndex === 0)!;
        const occurrence1 = rebuiltRows.find(row =>
          parseInstructionGraphExtension(row.extension)?.actions[0].sequenceIndex === 1)!;
        expect(parseInstructionGraphExtension(occurrence0.extension)?.actions[0]).toMatchObject({
          sequenceIndex: 0, span: first
        });
        expect(parseInstructionGraphExtension(occurrence1.extension)?.actions[0]).toMatchObject({
          sequenceIndex: 1, span: second
        });
        expect(rebuiltRows.map(row => row.text)).toEqual([
          "Skip the drops in the left eye on Mondays", "Skip the drops in the left eye on Mondays"
        ]);
        expect(occurrence0).toMatchObject({ id: "owned-row", _text: textElement, coding: labelCoding });
        expect(occurrence0.extension).toContainEqual(rowNote);
        const retained = occurrence0.extension?.find(field => field.url === graphUrl)?.extension
          ?.find(field => field.url === "coverage");
        expect(retained?.id).toBe("owned-coverage");
        expect(retained?.extension).toContainEqual(coverageNote);
        expect(retained?.extension?.find(field => field.url === "complete"))
          .toMatchObject({ id: "complete-annotation", valueBoolean: true });
        expect(occurrence1.id).toBeUndefined();
        expect(occurrence1._text).toBeUndefined();
        expect(occurrence1.coding).toBeUndefined();
        expect(occurrence1.extension).not.toContainEqual(rowNote);
        const independent = occurrence1.extension?.find(field => field.url === graphUrl)?.extension
          ?.find(field => field.url === "coverage");
        expect(independent?.id).toBeUndefined();
        expect(independent?.extension).not.toContainEqual(coverageNote);
        expect(independent?.extension?.find(field => field.url === "complete")?.id).toBeUndefined();
        expect(formatSig(rebuilt.fhirNext, "long", { locale: "th", realizationMode: "normalized" }))
          .toBe(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }));
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("flattens calendar target leaves while retaining scalar, duplicate and predicate boundaries", () => {
    const left: HpsgClinicalAdjunctFeature = {
      conditionTarget: { site: { text: "left eye" }, excludedWeekdays: [FhirDayOfWeek.Monday] },
      localRanges: [{ start: 0, end: 10 }],
      evidence: [{ rule: "calendar-target", kind: "calendar-exclusion", ranges: [{ start: 0, end: 10 }] }]
    };
    const right: HpsgClinicalAdjunctFeature = {
      conditionTarget: { site: { text: "right eye" }, excludedWeekdays: [FhirDayOfWeek.Friday] },
      localRanges: [{ start: 20, end: 30 }],
      evidence: [{ rule: "calendar-target", kind: "calendar-exclusion", ranges: [{ start: 20, end: 30 }] }]
    };
    const merge = (a: HpsgClinicalAdjunctFeature, b: HpsgClinicalAdjunctFeature) => unifySynsem(
      { head: {}, valence: {}, cont: { clinicalAdjunct: a } },
      { head: {}, valence: {}, cont: { clinicalAdjunct: b } },
      { normalizeSiteText: text => text, isCompatibleRouteRefinement: (a, b) => a === b }
    )?.cont.clinicalAdjunct;
    expect(merge(left, left)).toEqual(left);
    const composite = merge(left, right)!;
    expect(composite.conditionTarget).toEqual({ members: [left.conditionTarget, right.conditionTarget] });
    expect(merge(composite, left)).toEqual(composite);
    const nested = { ...left, conditionTarget: { members: [left.conditionTarget!, { members: [right.conditionTarget!] }] } };
    expect(merge(nested, right)?.conditionTarget).toEqual(composite.conditionTarget);
    const aggregate: HpsgClinicalAdjunctFeature = { ...left, conditionTarget: {
      timeOfDay: ["08:00:00", "20:00:00"], excludedWeekdays: [FhirDayOfWeek.Monday],
      members: [{ timeOfDay: ["08:00:00"] }, { timeOfDay: ["20:00:00"] }]
    } };
    expect(merge(aggregate, right)?.conditionTarget)
      .toEqual({ members: [aggregate.conditionTarget, right.conditionTarget] });
    const predicate = { kind: "state" as const, name: "dizzy", expected: true };
    expect(merge(left, { ...right, condition: predicate,
      conditionTarget: { site: right.conditionTarget!.site } })).toBeUndefined();
    expect(merge({ ...left, condition: predicate },
      { ...right, condition: { ...predicate, name: "nauseated" } })).toBeUndefined();
  });

  it.each([
    "Skip the drops in the left eye on Mondays.",
    "On Mondays skip the drops in the left eye."
  ])("binds a site-only weekday withholding target: %s", advice => {
    const source = "Instill 1 drop in the right eye at 08:00 and 1 drop in the left eye at 20:00 daily for 7 days. " + advice;
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    const query = { from: "2026-11-23T00:00:00Z", orderedAt: "2026-11-23T00:00:00Z", timeZone: "UTC", limit: 20 };
    const expected = [
      "2026-11-23T08:00:00+00:00",
      "2026-11-24T08:00:00+00:00", "2026-11-24T20:00:00+00:00",
      "2026-11-25T08:00:00+00:00", "2026-11-25T20:00:00+00:00",
      "2026-11-26T08:00:00+00:00", "2026-11-26T20:00:00+00:00",
      "2026-11-27T08:00:00+00:00", "2026-11-27T20:00:00+00:00",
      "2026-11-28T08:00:00+00:00", "2026-11-28T20:00:00+00:00",
      "2026-11-29T08:00:00+00:00", "2026-11-29T20:00:00+00:00"
    ];
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const inputBefore = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.target?.coding?.[0]?.code)).toEqual(["1290032005", "1290031003"]);
      expect(members.map(member => member.amounts?.[0].quantity)).toMatchObject([
        { value: 1, unit: "drop" }, { value: 1, unit: "drop" }
      ]);
      expect(members.map(member => member.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["20:00:00"]]);
      expect(members[0].excludedWeekdays).toBeUndefined();
      expect(members[1].excludedWeekdays).toEqual(["mon"]);
      const warnings = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
        .filter(action => action.predicate.lemma === "withhold-administration");
      expect(warnings).toHaveLength(1);
      expect(warnings[0].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: "site", coding: expect.objectContaining({ code: "1290031003" }) }),
        expect.objectContaining({ role: "time", relation: "on", text: expect.stringContaining("Mondays") })
      ]));
      expect(warnings[0].sourceText).toBe(advice.slice(0, -1));
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.match(/\b(?:skip|withhold)\b/gi)).toHaveLength(1);
      expect(en).toMatch(/(?:Skip the drops in the left eye on Mondays|On Mondays skip the drops in the left eye|Withhold the drops in the left eye on Mondays)\.$/);
      expect(th.split(advice).length - 1).toBe(1);
      expect(nextDueDoses(input, query)).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 13, unit: "drop" });
      expect(JSON.stringify(input)).toBe(inputBefore);
    }
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 8 };
  it.each([
    ["in the left eye", ["20:00:00"], 2],
    ["", ["08:00:00", "20:00:00"], 0]
  ] as const)("keeps a named site on its own conditional target: %s", (site, guardedClocks, expectedTotal) => {
    const source = "Instill 1 drop in the right eye at 08:00 and 1 drop in the left eye at 20:00 daily for 2 days. " +
      `If dizzy, do not instill 1 drop${site ? " " + site : ""}.`;
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.amounts?.[0].quantity)).toMatchObject([
        { value: 1, unit: "drop" }, { value: 1, unit: "drop" }
      ]);
      expect(members.map(member => member.target?.coding?.[0]?.code)).toEqual(["1290032005", "1290031003"]);
      expect(members.filter(member => member.predicate).flatMap(member => member.schedule?.recurrence?.clocks ?? []))
        .toEqual(guardedClocks);
      expect(nextDueDoses(input, { ...query, evaluateCondition: () => false })).toEqual(expectedTotal ?
        ["2026-12-01T08:00:00+00:00", "2026-12-02T08:00:00+00:00"] : []);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d", evaluateCondition: () => false }))
        .toMatchObject({ totalUnits: expectedTotal, unit: "drop" });
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d", evaluateCondition: () => true }))
        .toMatchObject({ totalUnits: 4, unit: "drop" });
      const warning = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
        .find(action => action.polarity === "negate");
      if (site) expect(warning?.args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: "site", coding: expect.objectContaining({ code: "1290031003" }) })
      ]));
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each([
    ["about ", "5-mL", true], ["", "5-mL", true],
    ["about ", "15-mL", false], ["about ", "5-mg", false]
  ] as const)("matches an unqualified target without replacing the standing dose: %s / %s", (qualifier, target, matches) => {
    const source = `Take ${qualifier}5 mL at 08:00 and 10 mL at 20:00 daily for 2 days. If dizzy, do not take the ${target} morning dose.`;
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    const all = ["2026-12-01T08:00:00+00:00", "2026-12-01T20:00:00+00:00",
      "2026-12-02T08:00:00+00:00", "2026-12-02T20:00:00+00:00"];
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(members[0].amounts?.[0].quantity?.comparator).toBe(qualifier ? "~" : undefined);
      expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(members.filter(member => member.predicate).flatMap(member => member.schedule?.recurrence?.clocks ?? []))
        .toEqual(matches ? ["08:00:00"] : []);
      expect(nextDueDoses(input, { ...query, evaluateCondition: () => false })).toEqual(matches ? [all[1], all[3]] : all);
      const withheld = () => calculateTotalUnits({ dosage: input, ...query, durationValue: 2,
        durationUnit: "d", evaluateCondition: () => false });
      if (matches) expect(withheld()).toMatchObject({ totalUnits: 20, unit: "mL" });
      else {
        // Neither the tolerance of "about" nor a concentration is stated.
        // Keep the times but require review before allocating a withheld share.
        const unresolved = members.filter(member => member.conditionAllocationUnresolved);
        expect(unresolved).toHaveLength(1);
        expect(unresolved[0].conditionTarget?.condition).toMatchObject({
          kind: "not", condition: { kind: "state", name: "dizzy" }
        });
        expect(withheld).toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
      }
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d", evaluateCondition: () => true }))
        .toMatchObject({ totalUnits: 30, unit: "mL" });
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });
});

describe("registered weekday and hard-delimiter vocabulary", () => {
  it.each([
    ["Mond", ["mon"], ["03", "04", "05", "06", "07", "08"]],
    ["weekdays", ["mon", "tue", "wed", "thu", "fri"], ["07", "08"]],
    ["weekends", ["sat", "sun"], ["02", "03", "04", "05", "06"]]
  ] as const)("keeps registered %s calendar vocabulary consistent with execution", (weekday, excluded, days) => {
    const source = "Take 1 tablet daily for 7 days except " + weekday, parsed = parsePublicSig(source);
    const query = { orderedAt: "2026-11-02T00:00:00Z", from: "2026-11-02T00:00:00Z", timeZone: "UTC" };
    expect(parsed.meta.canonical.clauses[0].clinicalAdjuncts?.excludedWeekdays).toEqual(excluded);
    for (const dosage of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, { ...query, limit: 8 })
        .map(at => at.slice(0, 10))).toEqual(days.map(day => "2026-11-" + day));
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: "d" }).totalUnits).toBe(days.length);
      expect(JSON.stringify(dosage)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it("keeps short Thai weekday aliases contextual while complete calendar nouns remain licensed", () => {
    const clause = parseClauseState("กิน 1 เม็ด ทุกวันจ").primaryClause;
    expect(clause.dose).toEqual({ value: 1, unit: "tab" });
    expect(clause.schedule?.dayOfWeek).toEqual(["mon"]);
    expect(matchCalendarExclusion("except จ")).toBeUndefined();
    expect(matchCalendarExclusion("except อ")).toBeUndefined();
    expect(matchCalendarExclusion("except workdays")?.excluded).toEqual(["mon", "tue", "wed", "thu", "fri"]);
    expect(matchCalendarExclusion("ยกเว้นวันหยุด")?.excluded).toEqual(["sat", "sun"]);
    expect(matchCalendarExclusion("ยกเว้นวันปิดคลินิก")).toBeUndefined();
    expect(matchCalendarExclusion("except วันจันทร์")?.excluded).toEqual(["mon"]);
    expect(matchCalendarExclusion("เว้นวันอังคาร")?.excluded).toEqual(["tue"]);
  });

  it("keeps the word thus outside registered weekday vocabulary", () => {
    const thursday = medicationConditionLexicalFeatures("en").calendar.weekdays.find(entry => entry.day === "thu")!;
    expect(thursday.patterns.some(pattern => new RegExp(pattern.source, "iu").test("thus"))).toBe(false);
  });

  it.each(["Thu", "Thur", "Thurs", "Thursday", "Thursdays"])("keeps the Thursday exclusion for %s", weekday => {
    const source = "Take 1 tablet daily except " + weekday, parsed = parsePublicSig(source);
    const query = { orderedAt: "2026-11-02T00:00:00Z", from: "2026-11-02T00:00:00Z", timeZone: "UTC" };
    expect(parsed.meta.canonical.clauses[0].clinicalAdjuncts?.excludedWeekdays).toEqual(["thu"]);
    for (const dosage of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, { ...query, limit: 8 }).map(at => at.slice(0, 10))).toEqual([
        "2026-11-02", "2026-11-03", "2026-11-04", "2026-11-06", "2026-11-07", "2026-11-08", "2026-11-09", "2026-11-10"
      ]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: "d" }).totalUnits).toBe(6);
      expect(JSON.stringify(dosage)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it("keeps the complete double-slash boundary between independent eyes", () => {
    const source = "Instill 1 drop OD qAM // Instill 1 drop OS qHS";
    const tokens = tokenize(source), delimiter = tokens.filter(token => token.original.includes("/"));
    expect(delimiter).toHaveLength(1);
    expect(delimiter[0]).toMatchObject({ original: "//", sourceStart: source.indexOf("//"), sourceEnd: source.indexOf("//") + 2 });
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => ({ eye: member.target?.coding?.[0]?.code, dose: member.amounts?.[0]?.quantity,
        anchors: member.schedule?.recurrence?.anchors }))).toMatchObject([
        { eye: "1290032005", dose: { value: 1, unit: "drop" }, anchors: ["MORN"] },
        { eye: "1290031003", dose: { value: 1, unit: "drop" }, anchors: ["HS"] }
      ]);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    const daily = parsePublicSig("Take 5 mg/day");
    expect(daily.meta.canonical.clauses[0]).toMatchObject({ dose: { value: 5, unit: "mg" },
      schedule: { frequency: 1, period: 1, periodUnit: "d" } });
  });
});

describe("HPSG inherited phase origins and complete anchor groups", () => {
  it("retains the civil treatment-day origin through a finite hold and resume", () => {
    const source = "From day 3, take 1 tablet at 08:00 daily for 5 days, then hold for 2 days, then resume 1 tablet at 08:00 daily";
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    const query = { from: "2026-12-01T12:00:00Z", orderedAt: "2026-12-01T12:00:00Z", timeZone: "UTC", limit: 8 };
    const expected = [3, 4, 5, 6, 7, 10, 11, 12].map(day => `2026-12-${("0" + day).slice(-2)}T08:00:00+00:00`);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      expect(course.stages.map(stage => stage.start)).toEqual([
        expect.objectContaining({ anchor: "treatment-day-start", displacement: expect.objectContaining({ value: 2, unit: "d" }) }),
        // The two-day hold starts after the five-day phase. Only the
        // first administration has an explicitly indexed treatment day.
        expect.objectContaining({ anchor: "previous-phase-end", displacement: expect.objectContaining({ value: 2, unit: "d" }) })
      ]);
      const length = course.stages[0].administrations[0].schedule?.recurrence?.courseLength;
      expect([length?.value, length?.code ?? length?.unit]).toEqual([5, "d"]);
      expect(course.instruction).toBe(source);
      expect(nextDueDoses(input, query)).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 11, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 8, unit: "tab" });
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each([["BID", 2, 10], ["daily", 1, 6]] as const)(
    "inherits a complete event and offset only when compatible with the successor cadence: %s",
    (cadence, frequency, total) => {
      const source = `Take 1 tablet daily 30 minutes before dinner for 2 days, then take 2 tablets ${cadence} at the same time`;
      const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
      const expected = ["2026-12-01T18:00:00+00:00", "2026-12-02T18:00:00+00:00",
        ...(frequency === 2
          ? ["2026-12-03T08:00:00+00:00", "2026-12-03T20:00:00+00:00",
            "2026-12-04T08:00:00+00:00", "2026-12-04T20:00:00+00:00"]
          : ["2026-12-03T18:00:00+00:00", "2026-12-04T18:00:00+00:00"])];
      const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z",
        timeZone: "UTC", eventClock: { CV: "18:30" }, limit: expected.length };
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(2);
        expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual([1, 2]);
        expect(members[0].schedule?.recurrence).toMatchObject({ anchors: ["ACV"], offset: 30 });
        const next = members[1].schedule?.recurrence;
        expect(next).toMatchObject({ frequency, period: 1, periodUnit: "d" });
        expect(next?.anchors).toEqual(frequency === 1 ? ["ACV"] : undefined);
        expect(next?.offset).toBe(frequency === 1 ? 30 : undefined);
        expect(nextDueDoses(input, query)).toEqual(expected);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: "d" }))
          .toMatchObject({ totalUnits: total, unit: "tab" });
      }
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(parsed)).toBe(before);
    });
});

describe("bilateral withholding target multiplicity", () => {
  it.each([
    ["in both eyes", "at 08:00", 2],
    ["in both eyes", "at 08:00 and 20:00", 4],
    ["OU", "at 08:00 and 20:00", 4],
    ["OU", "at 08:00 and 20:00", 4, "in both eyes"]
  ] as const)("retains the named bilateral target: %s %s", (site, clocks, administrations, target = site) => {
    const source = `Instill 1 drop ${site} daily ${clocks} for 2 days. If itchy, do not instill 1 drop ${target}.`;
    const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    const options = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 8 };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.target?.coding?.[0]?.code).toBe("40638003");
      expect(member.targetCount).toBe(2);
      const namedSites = member.syntax?.instructionGraph?.actions.filter(action => action.polarity === "negate")
        .flatMap(action => action.args.filter(argument => argument.role === "site")) ?? [];
      for (const argument of namedSites) expect(argument.administrationTargetCount).toBe(2);
      if (target === "in both eyes") expect(namedSites).toHaveLength(1);
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
      expect(nextDueDoses(input, { ...options, evaluateCondition: () => false })).toEqual([]);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d", evaluateCondition: () => false }))
        .toMatchObject({ totalUnits: 0, unit: "drop" });
      expect(nextDueDoses(input, { ...options, evaluateCondition: () => true })).toHaveLength(administrations);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d", evaluateCondition: () => true }))
        .toMatchObject({ totalUnits: administrations * 2, unit: "drop" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

describe("registered route and anchored site ownership", () => {
  it.each(["", " OPH", " CLINICEYE"])("keeps a route alias outside the left-eye constituent: %s", suffix => {
    const phrase = "in the left eye" + suffix;
    const tokens = tokenize(phrase);
    const options = { routeMap: { cliniceye: RouteCode["Ophthalmic route"] } };
    const context: HpsgClauseContext = {
      state: new ParserState(phrase, tokens), tokens, limit: tokens.length, options,
      dateSpans: [], clinicalCache: {}, deps: {} as HpsgClauseContext["deps"]
    };
    const site = siteLexicalRule().match(context, 0).find(sign => sign.type === "site-sign")!;
    expect(site.synsem.valence.site).toMatchObject({ text: "left eye", coding: { code: "1290031003" } });
    if (suffix) expect(site.tokens.some(token => token.original === suffix.trim())).toBe(false);
    const source = "Instill 1 drop " + phrase + " daily", parsed = parseSig(source, options);
    for (const row of [parsed.fhir, ...toFhirR5Dosages(toDosageDetails([parsed.fhir]))]) {
      expect(row.site?.coding?.[0]?.code).toBe("1290031003");
      expect(row.route?.coding?.[0]?.code).toBe(RouteCode["Ophthalmic route"]);
      expect(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "drop" });
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(toDosageDetails([parsed.fhir])))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].method?.text).toBe("Instill");
      expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
      expect(rows[0].target?.coding?.[0].code).toBe("1290031003");
      expect(rows[0].route?.coding?.[0].code).toBe(RouteCode["Ophthalmic route"]);
      expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    }
  });

  it.each(["OPH", "CLINICEYE"])("retains the separately authored %s without inventing a recurrence", alias => {
    const source = `Instill 1 drop in the left eye ${alias}.`;
    const parsed = parsePublicSig(source, { routeMap: { cliniceye: RouteCode["Ophthalmic route"] } });
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
      expect(rows[0].target?.coding?.[0].code).toBe("1290031003");
      expect(rows[0].route?.coding?.[0].code).toBe(RouteCode["Ophthalmic route"]);
      expect(rows[0].schedule?.recurrence).toBeUndefined();
    }
  });
});

describe("shared bounds of a selectively partitioned administration", () => {
  const query = { orderedAt: "2026-11-23T00:00:00Z", from: "2026-11-23T00:00:00Z", timeZone: "UTC", limit: 5 };
  const warning = " On Mondays, do not take the 1-tablet morning dose";
  const ordinary = "Take 1 tablet at 08:00 and 20:00 for 4 doses.";
  const selected = ["2026-11-23T20:00:00+00:00", "2026-11-24T08:00:00+00:00",
    "2026-11-24T20:00:00+00:00", "2026-11-25T08:00:00+00:00"];
  const civil = ["2026-11-23T20:00:00+00:00", "2026-11-24T08:00:00+00:00",
    "2026-11-25T08:00:00+00:00", "2026-11-26T08:00:00+00:00"];
  const rolling = ["2026-11-23T20:00:00+00:00", "2026-11-24T20:00:00+00:00",
    "2026-11-25T20:00:00+00:00", "2026-11-26T20:00:00+00:00"];

  it.each([
    ["ordinary four", ordinary, false, 4, undefined, [
      "2026-11-23T08:00:00+00:00", "2026-11-23T20:00:00+00:00",
      "2026-11-24T08:00:00+00:00", "2026-11-24T20:00:00+00:00"]],
    ["shared four", ordinary + warning, true, 4, undefined, selected],
    ["shared upper four", "Take 1 tablet at 08:00 and 20:00 up to 4 doses." + warning,
      true, undefined, 4, selected],
    ["shared four and civil occurrence cap",
      "Take 1 tablet at 08:00 and 20:00 for 4 doses, maximum 1 dose per day." + warning,
      true, 4, undefined, civil],
    ["shared four and rolling quantity cap",
      "Take 1 tablet at 08:00 and 20:00 for 4 doses, maximum 1 tablet per day." + warning,
      true, 4, undefined, rolling],
    ["shared civil occurrence cap without finite count",
      "Take 1 tablet at 08:00 and 20:00, maximum 1 dose per day." + warning,
      true, undefined, undefined, [...civil, "2026-11-27T08:00:00+00:00"]]
  ] as const)("preserves the accepted occurrence owner: %s", (name, source, shared, count, countMax, expected) => {
    const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    if (shared) {
      expect(parsed.meta.canonical.clauses.every(clause => clause.sourceProjectionVerified === false)).toBe(true);
      const morning = parsed.items.find(item => item.fhir.timing?.repeat?.timeOfDay?.[0] === "08:00:00")!;
      const evening = parsed.items.find(item => item.fhir.timing?.repeat?.timeOfDay?.[0] === "20:00:00")!;
      expect(morning.shortText).toMatch(/08:00\b.*except Monday\.$/u);
      expect(morning.shortText.match(/Monday/gu)).toHaveLength(1);
      expect(evening.shortText).not.toContain("Monday");
      if (name === "shared four") {
        expect(morning.shortText).toBe("Schedule sharing its limits and a total of 4 administrations: 1 tab PO 08:00 except Monday.");
        const thai = parsePublicSig(source, { locale: "th" });
        const thaiMorning = thai.items.find(item => item.fhir.timing?.repeat?.timeOfDay?.[0] === "08:00:00")!;
        const thaiEvening = thai.items.find(item => item.fhir.timing?.repeat?.timeOfDay?.[0] === "20:00:00")!;
        expect(thaiMorning.shortText).toBe("ตารางให้ยาที่ใช้ข้อจำกัดร่วมกัน และให้ยา 4 ครั้งรวมทั้งชุด: 1 เม็ด PO 08:00 ยกเว้นวันจันทร์.");
        expect(thaiEvening.shortText).not.toContain("วันจันทร์");
      }
    }
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(shared ? 2 : 1);
      expect(members.every(member => member.amounts?.[0].quantity?.value === 1)).toBe(true);
      if (shared) {
        const groups = members.map(member => member.schedule?.recurrence?.sharedCount);
        expect(groups.every(group => Boolean(group?.groupId))).toBe(true);
        expect(groups.every(group => group?.sameAdministration === true)).toBe(true);
        expect(new Set(groups.map(group => group?.groupId)).size).toBe(1);
        for (const member of members) {
          expect(member.schedule?.recurrence?.count).toBeUndefined();
          expect(member.schedule?.recurrence?.countMax).toBeUndefined();
          expect(member.schedule?.recurrence?.sharedCount?.count).toBe(count);
          expect(member.schedule?.recurrence?.sharedCount?.countMax).toBe(countMax);
        }
        const morning = members.find(member => member.schedule?.recurrence?.clocks?.[0] === "08:00:00")!;
        const evening = members.find(member => member.schedule?.recurrence?.clocks?.[0] === "20:00:00")!;
        expect(morning.excludedWeekdays).toEqual(["mon"]);
        expect(evening.excludedWeekdays).toBeUndefined();
      } else {
        expect(members[0].schedule?.recurrence?.count).toBe(4);
        expect(members[0].schedule?.recurrence?.sharedCount).toBeUndefined();
      }
      expect(nextDueDoses(input, query)).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: count === undefined && countMax === undefined ? 7 : 4, unit: "tab" });
      if (name === "ordinary four" || name === "shared four") {
        const late = { ...query, from: "2026-11-24T00:00:00Z" };
        expect(nextDueDoses(input, late)).toEqual(expected.filter(time => time >= late.from));
        expect(calculateTotalUnits({ dosage: input, ...late, durationValue: 7, durationUnit: "d" }))
          .toMatchObject({ totalUnits: shared ? 3 : 2, unit: "tab" });
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    { name: "scalar rolling", dose: "1 tablet", period: "24 hours", total: 4, clocks: ["20", "20", "20", "20"] },
    { name: "ranged civil", dose: "1-2 tablets", period: "day", total: 8, clocks: ["20", "08", "08", "08"] },
    { name: "ranged rolling", dose: "1-2 tablets", period: "24 hours", total: 8, clocks: ["20", "20", "20", "20"] }
  ])("keeps one source occurrence policy for $name", fixture => {
    const source = `Take ${fixture.dose} at 08:00 and 20:00 for 4 doses, maximum 1 dose per ${fixture.period}.` +
      " On Mondays, do not take the morning dose";
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    const expected = fixture.clocks.map((hour, index) => `2026-11-${23 + index}T${hour}:00:00+00:00`);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.every(member => member.schedule?.recurrence?.sharedCount?.sameAdministration === true)).toBe(true);
      expect(new Set(members.map(member => member.schedule?.recurrence?.sharedCount?.groupId)).size).toBe(1);
      expect(nextDueDoses(input, query)).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: fixture.total, unit: "tab", quantityKind: fixture.total === 4 ? "scheduled" : "maximum" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("retains an independent count and current shared-timing annotations through fresh wire inputs", () => {
    const url = "urn:ezmedicationinput:StructureDefinition:medication-timing-shared-count";
    const marker = (index: number) => ({ url, id: `quota-${index}`, extension: [
      { url: "groupId", valueString: "daily-pair", id: `group-${index}` },
      { url: "count", valueInteger: 4, _valueInteger: { id: `total-${index}`,
        extension: [{ url: "https://example.org/total-note", valueString: "authored" }] } },
      { url: "https://example.org/quota-note", valueString: `retained-${index}` }
    ] });
    const rows = JSON.parse(JSON.stringify([
      ...[["20:00:00", undefined], ["08:00:00", ["tue", "wed", "thu", "fri", "sat", "sun"]]].map(([clock, dayOfWeek], index) => ({
        sequence: 1, id: `row-${index}`,
        extension: [{ url: "https://example.org/row-note", valueString: `current-${index}` }],
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { frequency: 1, period: 1, periodUnit: "d",
          timeOfDay: [clock], dayOfWeek, extension: [marker(index)] } }
      })),
      { sequence: 1, id: "independent", doseAndRate: [{ doseQuantity: { value: 2, unit: "tab" } }],
        timing: { repeat: { count: 1, timeOfDay: ["12:00:00"] } } }
    ]));
    const original = JSON.stringify(rows);
    for (const input of [importCanonicalCourse(rows), rows, JSON.parse(JSON.stringify(toDosageDetails(rows)))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(3);
      for (const member of members.slice(0, 2)) {
        expect(member.schedule?.recurrence?.sharedCount).toEqual({ groupId: "daily-pair", count: 4 });
        expect(member.schedule?.recurrence?.count).toBeUndefined();
      }
      expect(members[2].schedule?.recurrence?.count).toBe(1);
      expect(members[2].schedule?.recurrence?.sharedCount).toBeUndefined();
      expect(nextDueDoses(input, query)).toEqual(["2026-11-23T12:00:00+00:00", ...selected]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 6, unit: "tab" });
      const projected = courseToR5(course);
      for (let index = 0; index < 2; index++) {
        expect(projected[index].timing?.repeat?.extension?.find(extension => extension.url === url)).toEqual(marker(index));
        expect(projected[index].extension).toContainEqual({
          url: "https://example.org/row-note", valueString: `current-${index}`
        });
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(rows)).toBe(original);
  });
});


describe("advice-owned continuation and procedural conditions", () => {
  const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z",
    timeZone: "UTC", limit: 2, eventClock: { [EventTiming["Before Sleep"]]: "22:00" } };

  it("keeps a next-day warning and its affected-driving condition off the standing bedtime dose", () => {
    const source = "Take 1 tablet once daily at bedtime. Causes drowsiness which may continue the next day. If affected do not drive or operate machinery. Avoid alcohol.";
    const parsed = parseSig(source), before = JSON.stringify(parsed);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", when: [EventTiming["Before Sleep"]] });
    expect(clause.prn).toBeUndefined();
    expect(clause.schedule?.treatmentStartOffsetDays).toBeUndefined();
    expect(clause.additionalInstructions?.map(instruction => instruction.coding?.code)).not.toContain("418954008");
    expect(clause.additionalInstructions?.map(instruction => instruction.coding?.code)).not.toContain("418914006");
    const continuation = clause.instructionGraph?.actions.find(frame => frame.predicate.lemma === "cause");
    expect(continuation?.predicate.semanticClass).toBe("effect");
    expect(continuation?.force).toBe("warning");
    expect(continuation?.sourceText).toBe("Causes drowsiness which may continue the next day");
    expect(source.slice(continuation!.span.start, continuation!.span.end)).toBe(continuation!.sourceText);
    const graph = clause.instructionGraph!;
    const drive = graph.actions.findIndex(action => action.predicate.lemma === "drive");
    expect(drive).toBeGreaterThanOrEqual(0);
    expect(graph.actions[drive].polarity).toBe("negate");
    expect(graph.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: drive, text: "If affected" }));
    expect(graph.actions[drive].sourceText).toContain("do not drive or operate machinery");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const original = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].asNeeded).not.toBe(true);
      expect(members[0].predicate).toBeUndefined();
      expect(nextDueDoses(input, query)).toEqual(["2026-12-01T22:00:00+00:00", "2026-12-02T22:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }).totalUnits).toBe(2);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain("next day");
      expect(en).toMatch(/if affected.*do not drive or operate machinery/i);
      expect(en.match(/do not drive/gi)).toHaveLength(1);
      expect(en).toMatch(/avoid alcohol/i);
      for (const row of projectCanonicalCourse(importCanonicalCourse(input)).fhir) {
        expect(row.additionalInstruction?.filter(instruction =>
          instruction.text === "Causes drowsiness which may continue the next day")).toHaveLength(1);
      }
      expect(en).not.toMatch(/from day 2|as needed|no doses on/i);
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain("1");
      expect(th).toContain("affected");
      expect(th.match(/ขับรถ/gu)).toHaveLength(1);
      expect(JSON.stringify(input)).toBe(original);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("uses the canonical prefixed warning head without qualifying an unconditional driving prohibition", () => {
    const source = "Take 1 tablet at bedtime. May cause drowsiness; do not drive.";
    const parsed = parseSig(source), before = JSON.stringify(parsed);
    const clause = parsed.meta.canonical.clauses[0];
    const cause = clause.additionalInstructions?.flatMap(instruction => instruction.frames ?? [])
      .find(frame => frame.predicate.lemma === "cause");
    expect(cause).toMatchObject({ force: "warning", modality: "may",
      predicate: { lemma: "cause", semanticClass: "effect", realizer: "default" } });
    expect(cause?.sourceText).toBe("May cause drowsiness");
    expect(clause.instructionGraph?.actions.find(frame => frame.predicate.lemma === "drive")?.polarity).toBe("negate");
    expect(clause.additionalInstructions?.some(instruction => ["418954008", "418914006"].indexOf(instruction.coding?.code ?? "") >= 0)).not.toBe(true);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.asNeeded).not.toBe(true);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toMatch(/may cause drowsiness/i);
      expect(en).toMatch(/do not drive/i);
      expect(en).not.toContain("if affected");
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("keeps positive driving history inside its medication guard", () => {
    const source = "Only if you have finished driving, take 1 tablet at bedtime";
    const parsed = parseSig(source), before = JSON.stringify(parsed);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.instructionGraph?.actions.some(action => action.predicate.lemma === "drive")).not.toBe(true);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.predicate).toMatchObject({ kind: "state", name: "you have finished driving", expected: true });
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain("only if you have finished driving");
      expect(en).not.toMatch(/then drive|do not drive/i);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("keeps a covering condition on the complete material-bearing procedure", () => {
    const source = "Apply ointment then cover with occlusive dressing if instructed";
    const parsed = parseSig(source), before = JSON.stringify(parsed);
    const clause = parsed.meta.canonical.clauses[0], graph = clause.instructionGraph!;
    expect(clause.prn).toBeUndefined();
    const cover = graph.actions.findIndex(action => action.predicate.lemma === "cover");
    expect(cover).toBeGreaterThanOrEqual(0);
    expect(graph.actions[cover].args).toContainEqual(expect.objectContaining({ role: "material", text: "occlusive dressing" }));
    expect(graph.actions[cover].sourceText).toBe("cover with occlusive dressing");
    expect(graph.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: cover, text: "if instructed" }));
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const original = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.asNeeded).not.toBe(true);
      expect(member.predicate).toBeUndefined();
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toMatch(/cover with (?:an )?occlusive dressing if instructed/i);
      expect(en.match(/if instructed/gi)).toHaveLength(1);
      expect(en).not.toContain("as needed");
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th.match(/instructed/g)).toHaveLength(1);
      expect(JSON.stringify(input)).toBe(original);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("keeps a modal covering condition in the standard advice row", () => {
    const source = "Apply ointment then may cover with occlusive dressing if instructed";
    const parsed = parseSig(source), before = JSON.stringify(parsed);
    const clause = parsed.meta.canonical.clauses[0], graph = clause.instructionGraph!;
    const cover = graph.actions.findIndex(action => action.predicate.lemma === "cover");
    expect(graph.actions[cover].modality).toBe("may");
    expect(graph.actions[cover].polarity).not.toBe("negate");
    expect(graph.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: cover, text: "if instructed" }));
    expect(clause.prn).toBeUndefined();
    expect(clause.additionalInstructions).toContainEqual(expect.objectContaining({
      text: "may cover with occlusive dressing if instructed",
      frames: [expect.objectContaining({ modality: "may", predicate: expect.objectContaining({ lemma: "cover" }) })]
    }));
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const original = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.asNeeded).not.toBe(true);
      expect(member.predicate).toBeUndefined();
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toMatch(/may cover with (?:an )?occlusive dressing if instructed/i);
      expect(en.match(/if instructed/gi)).toHaveLength(1);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }).match(/instructed/g)).toHaveLength(1);
      for (const row of projectCanonicalCourse(importCanonicalCourse(input)).fhir) {
        expect(row.additionalInstruction?.map(instruction => instruction.text)).toContain("may cover with occlusive dressing if instructed");
        expect(row.additionalInstruction?.some(instruction => instruction.coding?.some(coding => coding.code === "OCD"))).not.toBe(true);
      }
      expect(JSON.stringify(input)).toBe(original);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each([
    ["Take 1 tablet once daily at bedtime.", "2026-12-01T22:00:00+00:00"],
    ["Take 1 tablet once daily at bedtime. Do not drive if drowsy.", "2026-12-01T22:00:00+00:00"],
    ["Take 1 tablet once daily at bedtime starting the next day.", "2026-12-02T22:00:00+00:00"]
  ])("preserves the existing dose-onset owner for %s", (source, first) => {
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses[0].prn).toBeUndefined();
    expect(nextDueDoses(parsed.meta.canonical.course!, { ...query, limit: 1 })).toEqual([first]);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });
});


describe("complete withholding weekday arguments", () => {
  it.each([
    ["Mondays and Wednesdays", [7, 9], false],
    ["Mondays and Wednesdays", [7, 9], true],
    ["Monday and Wednesday", [7, 9], false],
    ["Monday and Wednesday", [7, 9], true],
    ["Mon-Wed", [7, 8, 9], false],
    ["Mon-Wed", [7, 8, 9], true],
    ["Monday", [7], false],
    ["Monday", [7], true]
  ] as const)("withholds only the selected morning doses on %s", (days, excluded, preposed) => {
    const withholding = preposed ? `On ${days}, hold the morning dose.` : `Hold the morning dose on ${days}.`;
    const source = `Take 1 tablet at 08:00 and 20:00 for 7 days. ${withholding}`;
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    const expected: string[] = [];
    for (let day = 7; day <= 13; day++) {
      const date = `2026-12-${("0" + day).slice(-2)}`;
      if (!(excluded as readonly number[]).includes(day)) expected.push(`${date}T08:00:00+00:00`);
      expected.push(`${date}T20:00:00+00:00`);
    }
    const query = { orderedAt: "2026-12-07T00:00:00Z", from: "2026-12-07T00:00:00Z", timeZone: "UTC", limit: 20 };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const current = JSON.stringify(input);
      expect(nextDueDoses(input, query)).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: expected.length, unit: "tab" });
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(2);
      const morning = members.find(member => member.schedule?.recurrence?.clocks?.includes("08:00:00"));
      const hold = morning?.syntax?.instructionGraph?.actions.find(action => action.predicate.lemma === "hold");
      expect(hold?.args).toEqual(expect.arrayContaining([expect.objectContaining({ role: "time", text: days })]));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase()).toContain(days.toLowerCase());
      expect(JSON.stringify(input)).toBe(current);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });
});


describe("clinical guard complement ownership", () => {
  it.each([" ", ", "])("keeps the tolerated activity inside the guard before a quantified consequent: %j", separator => {
    const source = `Only if you tolerate drinking water${separator}take 1 tablet`;
    const parsed = parsePublicSig(source);
    const condition = "you tolerate drinking water";
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].predicate).toMatchObject({ kind: "state", name: condition, expected: true, text: condition });
      expect(members[0].asNeeded).not.toBe(true);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Take 1 tablet orally only if you tolerate drinking water.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("รับประทานครั้งละ 1 เม็ด เฉพาะเมื่อ you tolerate drinking water.");
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhir[0].text).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it.each([false, true])("retains a history frequency and only a separately stated medication maximum: %j", withMaximum => {
    const condition = "you are using your rescue inhaler no more than twice a day";
    const source = `Take 1 tablet only if ${condition}${withMaximum ? ", maximum 4 doses per day" : ""}`;
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].predicate).toMatchObject({ kind: "state", name: condition, expected: true, text: condition });
      expect(members[0].asNeeded).not.toBe(true);
      expect(members[0].limits).toBeUndefined();
      if (withMaximum) {
        expect(members[0].schedule?.recurrence?.occurrenceCap).toEqual({ max: 4, period: 1, periodUnit: "d" });
      } else {
        expect(members[0].schedule?.recurrence?.occurrenceCap).toBeUndefined();
        expect(members[0].schedule?.recurrence?.frequency).toBeUndefined();
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain(`only if ${condition}`);
      expect(th).toContain(`เฉพาะเมื่อ ${condition}`);
      if (!withMaximum) expect(en).toBe(`Take 1 tablet orally only if ${condition}.`);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhir[0].text).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });


});

describe("selected instruction refinement at HPSG unification", () => {
  it.each([
    { text: "not crush or chew", heads: ["crush", "chew"], spans: [{ start: 24, end: 33 }, { start: 37, end: 41 }] },
    { text: "not chew or crush", heads: ["chew", "crush"], spans: [{ start: 24, end: 32 }, { start: 36, end: 41 }] }
  ])("retains each coordinated lexical action occurrence: $text", ({ text, heads, spans }) => {
    const rows = parseAdditionalInstructions(text, { start: 24, end: 24 + text.length });
    expect(rows).toHaveLength(1);
    expect(rows[0].frames.map(frame => frame.predicate.lemma)).toEqual(heads);
    expect(rows[0].frames.map(frame => frame.span)).toEqual(spans);
    for (const frame of rows[0].frames) {
      expect(frame.force).toBe(AdviceForce.Warning);
      expect(frame.polarity).toBe(AdvicePolarity.Negate);
      expect(frame.args).toEqual([]);
      expect(frame.sourceText).toBe(text.slice(frame.span.start - 24, frame.span.end - 24));
    }
  });

  it("retains shared complements and polarity when coordinated heads receive source spans", () => {
    const source = "do not crush or chew tablets";
    const frames = parseAdditionalInstructions(source, { start: 0, end: source.length })[0].frames;
    expect(frames).toHaveLength(2);
    expect(frames.map(frame => frame.polarity)).toEqual([AdvicePolarity.Negate, AdvicePolarity.Negate]);
    expect(frames.map(frame => frame.args)).toEqual([
      [{ role: AdviceArgumentRole.Object, text: "tablets", normalized: "tablet",
        conceptId: "medication-tablet", i18n: { en: "tablet", th: "ยาเม็ด" } }],
      [{ role: AdviceArgumentRole.Object, text: "tablets", normalized: "tablet",
        conceptId: "medication-tablet", i18n: { en: "tablet", th: "ยาเม็ด" } }]
    ]);
    expect(frames.map(frame => frame.span)).toEqual([
      { start: 0, end: source.length }, { start: source.indexOf("chew"), end: source.length }
    ]);
  });

  const standing = "Take 5 mL at 08:00 and 10 mL at 20:00 daily for 2 days. ";
  const merge = (left: HpsgInstructionFeature, right: HpsgInstructionFeature) => unifySynsem(
    { head: {}, valence: { instructions: [left] }, cont: {} },
    { head: {}, valence: { instructions: [right] }, cont: {} },
    { normalizeSiteText: text => text, isCompatibleRouteRefinement: (a, b) => a === b }
  )?.valence.instructions;

  it.each([
    "If dizzy, do not take 5 mL, and do not take 10 mL.",
    "If dizzy, do not take 5 mL at 20:00, and do not take 10 mL at 08:00."
  ])("selects the complete quantified withholding instruction before graph construction: %s", tail => {
    const source = standing + tail;
    const selected = parseClauseSign(source)!.synsem.cont.utterance!;
    expect(selected.members).toHaveLength(2);
    // Each selected member retains the complete coordinated warning.
    // Check both amounts and their exact local clocks before graph projection.
    for (const member of selected.members) {
      const instructions = member.synsem.valence.instructions;
      expect(instructions).toHaveLength(1);
      expect(instructions![0].text).toBe(tail.slice(0, -1));
      expect(instructions![0].frames).toHaveLength(2);
      expect(instructions![0].frames!.map(frame => frame.args.find(arg => arg.quantity)?.quantity))
        .toEqual([{ value: 5, unit: "mL" }, { value: 10, unit: "mL" }]);
      expect(instructions![0].frames!.map(frame => source.slice(frame.span.start, frame.span.end)))
        .toEqual(tail.includes("20:00")
          ? ["do not take 5 mL at 20:00", "do not take 10 mL at 08:00"]
          : ["do not take 5 mL", "do not take 10 mL"]);
    }
  });

  it("keeps the richer selected valence in either merge order without merging distinct or coded occurrences", () => {
    const source = standing + "If dizzy, do not take 5 mL at 20:00, and do not take 10 mL at 08:00.";
    const selected = parseClauseSign(source)!.synsem.cont.utterance!;
    expect(selected.members).toHaveLength(2);
    const rich = selected.members[0].synsem.valence.instructions![0];
    expect(selected.members[1].synsem.valence.instructions![0]).toEqual(rich);
    const action = rich.frames![1];
    const amount = action.args.find(arg => arg.role === AdviceArgumentRole.Amount)!;
    const weak = parseAdditionalInstructions("and do not take 10 mL", {
      start: action.span.start - 4, end: amount.span!.end
    })[0];
    expect(weak.frames![0].span).toEqual({ start: action.span.start, end: amount.span!.end });
    expect(source.slice(weak.frames![0].span.start, weak.frames![0].span.end))
      .toBe(weak.frames![0].sourceText);
    const before = JSON.stringify([rich, weak]);
    expect(merge(rich, weak)).toEqual([rich]);
    expect(merge(weak, rich)).toEqual([rich]);
    const separate = { ...weak, frames: weak.frames!.map(frame => ({ ...frame,
      span: { start: source.length + 1, end: source.length + 22 } })) };
    expect(merge(rich, separate)).toEqual([rich, separate]);
    const coded = { ...weak, coding: { system: "http://snomed.info/sct", code: "418693002" } };
    expect(merge(rich, coded)).toEqual([rich, coded]);
    expect(merge(coded, rich)).toEqual([coded, rich]);
    expect(JSON.stringify([rich, weak])).toBe(before);
  });

  it("retains explicit argument, qualifier and same-role order differences", () => {
    const frame: AdviceFrame = {
      force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
      predicate: { lemma: "take", semanticClass: "administration" },
      args: [{ role: AdviceArgumentRole.Object, text: "water", normalized: "water" }],
      span: { start: 0, end: 20 }, sourceText: "Do not take water"
    };
    const left = { text: "Do not take water", frames: [frame] };
    const nominal = { text: "Do not take milk", frames: [{ ...frame,
      args: [{ role: AdviceArgumentRole.Object, text: "milk", normalized: "milk" }] }] };
    expect(merge(left, nominal)).toEqual([left, nominal]);
    const crossing = { ...left, frames: [{ ...frame, span: { start: 10, end: 30 } }] };
    expect(merge(left, crossing)).toEqual([left, crossing]);
    expect(merge(crossing, left)).toEqual([crossing, left]);
    const typed = { ...frame, args: [
      { role: AdviceArgumentRole.Amount, text: "5 mL", quantity: { value: 5, unit: "mL" } },
      { role: AdviceArgumentRole.Amount, text: "10 mL", quantity: { value: 10, unit: "mL" } }
    ] };
    const selected = { text: "selected amounts", frames: [typed] };
    const reordered = { text: "reordered amounts", frames: [{ ...typed, args: [...typed.args].reverse() }] };
    expect(merge(selected, reordered)).toEqual([selected, reordered]);
    const morning = { text: "Do not take at 08:00", frames: [{ ...frame, args: [{
      role: AdviceArgumentRole.Time, relation: AdviceRelation.On, text: "08:00", normalized: "08:00:00"
    }] }] };
    const evening = { text: "Do not take at 20:00", frames: [{ ...frame, args: [{
      role: AdviceArgumentRole.Time, relation: AdviceRelation.On, text: "20:00", normalized: "20:00:00"
    }] }] };
    expect(merge(morning, evening)).toEqual([morning, evening]);
    expect(merge(evening, morning)).toEqual([evening, morning]);
    const modal = { ...left, text: "May not take water", frames: [{ ...frame, modality: AdviceModality.May }] };
    const different = { ...left, text: "Should not take water", frames: [{ ...frame, modality: AdviceModality.Should }] };
    expect(merge(modal, different)).toEqual([modal, different]);
  });
});


describe("both dose-opportunity withholding targets", () => {
  const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 10 };
  it.each([false, true])("binds two selected clocks within one state; extra midday slot %s", midday => {
    const source = "Take 1 tablet at " + (midday ? "08:00, 14:00 and 20:00" : "08:00 and 20:00") +
      " daily for 2 days. Hold both the 08:00 and 20:00 doses if dizzy.";
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    expect(parsed.warnings).not.toContain("Unresolved medication-condition target: confirm which administration the instruction refers to.");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const inputBefore = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      const held = members.find(member => member.schedule?.recurrence?.clocks?.includes("08:00:00"))!;
      expect(held.schedule?.recurrence?.clocks).toEqual(["08:00:00", "20:00:00"]);
      expect(held.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "dizzy", expected: true } });
      const unaffected = members.find(member => member.schedule?.recurrence?.clocks?.includes("14:00:00"));
      expect(unaffected?.predicate).toBeUndefined();
      expect(members).toHaveLength(midday ? 2 : 1);
      for (const dizzy of [false, true]) {
        const options = { ...query, evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { dizzy, nausea: !dizzy }) };
        const expected = ["2026-12-01", "2026-12-02"].flatMap(date =>
          (dizzy ? midday ? ["14:00"] : [] : midday ? ["08:00", "14:00", "20:00"] : ["08:00", "20:00"])
            .map(clock => date + "T" + clock + ":00+00:00"));
        expect(nextDueDoses(input, options)).toEqual(expected);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: expected.length, unit: "tab" });
      }
      expect(JSON.stringify(input)).toBe(inputBefore);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });
});


describe("current guard and postfix action ownership", () => {
  const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

  it("keeps a complete measurement guard on a unitless numeric administration", () => {
    const source = "If SBP > 160 take 1 PO", parsed = parsePublicSig(source);
    const saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toHaveLength(1);
      expect(members[0].amounts![0].quantity).toEqual({ value: 1 });
      expect(members[0].predicate).toEqual({ kind: "measurement", name: "sbp", operation: "gt", value: 160, text: "SBP > 160" });
      expect(members[0].route?.coding?.[0].code).toBe(RouteCode["Oral route"]);
      expect(members[0].asNeeded).not.toBe(true);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Take 1 orally only if SBP > 160.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("รับประทานครั้งละ 1 เฉพาะเมื่อ SBP > 160.");
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhir[0].text).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([false, true])("keeps a retrospective per-day threshold inside its predicate (separate maximum=%s)", capped => {
    const history = "you took no more than 2 tablets per day last week";
    const source = `Take 1 tablet daily only if ${history}${capped ? ", maximum 4 tablets per day" : ""}`;
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].predicate).toMatchObject({ kind: "state", name: history, expected: true, text: history });
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      if (capped) {
        expect(members[0].limits).toHaveLength(1);
        expect(members[0].limits![0]).toMatchObject({ scope: "period",
          amount: { value: 4, unit: "tab" }, period: { value: 1, unit: "d" } });
      } else expect(members[0].limits).toBeUndefined();
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain(history);
        expect(text.split(history)).toHaveLength(2);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhir[0].text).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each(["symptomMap", "prnReasonMap"] as const)("uses the existing %s provider to complete a selected state before its limit", map => {
    const source = "Take 1 tablet daily only if breakthrough no more than 4 tablets per day";
    const parsed = parsePublicSig(source, { [map]: {
      "breakthrough symptom": { text: "Breakthrough symptom", aliases: ["breakthrough"] }
    } });
    const saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.predicate).toMatchObject({ kind: "state", name: "breakthrough", expected: true });
      expect(member.asNeeded).not.toBe(true);
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.limits).toHaveLength(1);
      expect(member.limits![0]).toMatchObject({ scope: "period", amount: { value: 4, unit: "tab" },
        period: { value: 1, unit: "d" } });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("only if breakthrough");
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);

    const state = "you have a rash";
    const stateSource = "Take 1 tablet daily only when " + state;
    const configuredFinding = { system: "urn:clinic:findings", code: "selected-rash",
      version: "2026", display: "Clinic rash" };
    for (const configured of [false, true]) {
      const options = configured ? { [map]: { [state]: { text: state, coding: configuredFinding } } } : {};
      const optionsBefore = JSON.stringify(options);
      const selected = parsePublicSig(stateSource, options), selectedBefore = JSON.stringify(selected);
      const expectedFinding = configured ? configuredFinding
        : { system: "http://snomed.info/sct", code: "271807003" };
      for (const input of [selected.meta.canonical.course!, fresh(selected.fhir), fresh(selected.fhirNext)]) {
        const before = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.predicate).toMatchObject({ kind: "state", name: state,
          expected: true, text: state, finding: expectedFinding });
        expect(member.asNeeded).not.toBe(true);
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(selected.fhir[0].text).toBe(stateSource);
      expect(selected.fhirNext.renderedInstruction).toBe(stateSource);
      expect(JSON.stringify(selected)).toBe(selectedBefore);
      expect(JSON.stringify(options)).toBe(optionsBefore);
    }
  });


  it.each(["symptomMap", "prnReasonMap"] as const)("preserves state observation keys when %s supplies fallback finding coding", map => {
    const rash = { text: "Rash", coding: { system: "urn:clinic:findings", code: "rash" } };
    const onset = { text: "Rash develops", coding: { system: "urn:clinic:findings", code: "rash-onset" } };
    const cases = [
      { state: "rash develops", other: "rash", entries: { rash }, finding: rash.coding },
      { state: "rash develops", other: "rash", entries: { rash, "rash develops": onset }, finding: onset.coding },
      { state: "rash", other: "rash develops", entries: { rash }, finding: rash.coding }
    ];
    for (const row of cases) {
      const source = "Take 1 tablet daily only when " + row.state;
      const options = { [map]: row.entries }, optionsBefore = JSON.stringify(options);
      const parsed = parsePublicSig(source, options), saved = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!,
        fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
        const before = JSON.stringify(input);
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.predicate).toMatchObject({ kind: "state", name: row.state,
          text: row.state, expected: true, finding: row.finding });
        expect(evaluateMedicationCondition(member.predicate!, { [row.state]: true })).toBe(true);
        expect(evaluateMedicationCondition(member.predicate!, { [row.state]: false })).toBe(false);
        expect(evaluateMedicationCondition(member.predicate!, { [row.other]: true })).toBeUndefined();
        expect(evaluateMedicationCondition(member.predicate!, { [row.state]: false, [row.other]: true })).toBe(false);
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(parsed.fhir[0].text).toBe(source);
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(parsed)).toBe(saved);
      expect(JSON.stringify(options)).toBe(optionsBefore);
    }
  });

  it.each([", and ", "; "])("keeps each postfix condition with its own action across %j", join => {
    const source = "Take 1 tablet daily. Do not drive if dizzy" + join + "call the clinic if symptoms persist.";
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0], graph = member.syntax?.instructionGraph;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.predicate).toBeUndefined();
      expect(graph?.actions).toHaveLength(2);
      expect(graph?.actions[0]).toMatchObject({ predicate: { lemma: "drive" }, polarity: AdvicePolarity.Negate });
      expect(graph?.actions[1].predicate.lemma).toBe("call");
      expect(graph?.actions[1].polarity).not.toBe(AdvicePolarity.Negate);
      expect(graph?.relations?.filter(relation => relation.kind === AdviceRelation.If)).toEqual([
        expect.objectContaining({ toActionIndex: 0, text: "if dizzy" }),
        expect.objectContaining({ toActionIndex: 1, text: "if symptoms persist" })
      ]);
      for (const relation of graph!.relations!.filter(relation => relation.kind === AdviceRelation.If))
        expect(source.slice(relation.span!.start, relation.span!.end)).toBe(relation.text);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.toLowerCase()).toContain("do not drive if dizzy");
      expect(en.toLowerCase()).toContain("call the clinic if symptoms persist");
      expect(en.toLowerCase().match(/drive/gu)).toHaveLength(1);
      expect(en.toLowerCase().match(/call/gu)).toHaveLength(1);
      expect(en.toLowerCase()).not.toContain("do not call");
      expect(th).toContain("เวียนศีรษะ");
      expect(th).toContain("ถ้าsymptoms persist");
      expect(th).not.toContain("ห้ามติดต่อ");
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.meta.canonical.clauses[0].rawText).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each(["INR=.9", "INR==.9", "INR=0.9."])("retains the complete equality measurement %s", comparison => {
    const source = "Take 1 tablet only if " + comparison, parsed = parsePublicSig(source);
    const saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].predicate).toMatchObject({ kind: "measurement", name: "inr", operation: "eq", value: 0.9 });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Take 1 tablet orally only if inr = 0.9.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("รับประทานครั้งละ 1 เม็ด เฉพาะเมื่อ inr = 0.9.");
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhir[0].text).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


describe("measurement comparisons inside mixed postfix advice guards", () => {
  it.each([
    { condition: "if SBP no more than 160 and dizzy", measurement: true, state: true },
    { condition: "if SBP no more than 160", measurement: true, state: false },
    { condition: "if SBP <= 160 and dizzy", measurement: true, state: true },
    { condition: "if dizzy", measurement: false, state: true }
  ])("keeps the complete $condition on Drive beside an independent medication cap", fixture => {
    const source = "Take 1 tablet daily, maximum 2 tablets per day; Do not drive " + fixture.condition;
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      const medication = members.filter(member => member.amounts?.some(amount =>
        amount.quantity?.value === 1 && amount.quantity.unit === "tab"));
      expect(medication).toHaveLength(1);
      const member = medication[0];
      expect(member.predicate).toBeUndefined();
      expect(member.asNeeded).not.toBe(true);
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.limits).toHaveLength(1);
      expect(member.limits![0]).toMatchObject({ scope: "period", amount: { value: 2, unit: "tab" },
        period: { value: 1, unit: "d" } });
      const graph = member.syntax!.instructionGraph!;
      const drives = graph.actions.map((action, index) => ({ action, index }))
        .filter(({ action }) => action.predicate.lemma === "drive");
      expect(drives).toHaveLength(1);
      expect(drives[0].action.polarity).toBe(AdvicePolarity.Negate);
      const conditions = graph.relations?.filter(relation => relation.kind === AdviceRelation.If &&
        relation.toActionIndex === drives[0].index && relation.fromActionIndex === undefined);
      expect(conditions).toHaveLength(1);
      expect(conditions![0].text).toBe(fixture.condition);
      expect(source.slice(conditions![0].span!.start, conditions![0].span!.end)).toBe(fixture.condition);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.toLowerCase().match(/do not drive/gu)).toHaveLength(1);
      expect(en).toContain("Do not drive " + fixture.condition);
      if (fixture.measurement) { expect(en).toContain("160"); expect(th).toContain("160"); }
      if (fixture.state) { expect(en).toContain("dizzy"); expect(th.includes("เวียนศีรษะ") || th.includes("dizzy")).toBe(true); }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


describe("reviewed guard ownership", () => {
  const query = { orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-01T00:00:00Z", timeZone: "UTC" };
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  it("retains a fronted measurement guard on an omitted context-defaulted dose", () => {
    const source = "If SBP > 160 take by mouth twice daily";
    const parsed = parsePublicSig(source, { context: { dosageForm: "tablet" }, assumeSingleDiscreteDose: true });
    const saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 160, text: "SBP > 160" });
      expect(members[0].route?.coding?.[0].code).toBe(RouteCode["Oral route"]);
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(nextDueDoses(input, { ...query, limit: 2, evaluateCondition: () => true })).toEqual([
        "2026-01-01T08:00:00+00:00", "2026-01-01T20:00:00+00:00"]);
      expect(nextDueDoses(input, { ...query, limit: 2, evaluateCondition: () => false })).toEqual([]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d", evaluateCondition: () => true }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe("Take 1 tablet orally twice daily only if SBP > 160.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe("รับประทานครั้งละ 1 เม็ด วันละ 2 ครั้ง เฉพาะเมื่อ SBP > 160.");
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


describe("reviewed Boolean history ownership", () => {
  it.each([false, true])("keeps a history predicate distinct from an independent cap (cap=%s)", cap => {
    const history = "no more than 2 doses were taken today";
    const source = cap ? "Take 1 tablet only if SBP > 160, no more than 2 doses in 24 hours" :
      "Take 1 tablet only if SBP > 160 and " + history;
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence?.countMax).toBeUndefined();
      expect(member.limits).toBeUndefined();
      if (cap) {
        expect(member.predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 160, text: "SBP > 160" });
        expect(member.schedule?.recurrence?.occurrenceCap).toEqual({ max: 2, period: 24, periodUnit: "h" });
      } else {
        expect(member.predicate).toMatchObject({ kind: "all", conditions: [
          { kind: "measurement", name: "sbp", operation: "gt", value: 160 },
          { kind: "not", condition: { text: "more than 2 doses were taken today" } }] });
        expect(member.schedule?.recurrence?.occurrenceCap).toBeUndefined();
        for (const locale of ["en", "th"] as const) {
          const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
          expect(text).toContain("SBP > 160");
          expect(text).toContain((locale === "en" ? "not" : "ไม่") + " (more than 2 doses were taken today)");
          expect(text.split("more than 2 doses were taken today")).toHaveLength(2);
        }
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


describe("reviewed qualified dose-slot ownership", () => {
  it("selects the early-morning clock without withholding the late-morning dose", () => {
    const source = "Take 1 tablet daily at 06:00 and 11:30. If dizzy, do not take the early morning dose.";
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    const query = { orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-01T00:00:00Z", timeZone: "UTC" };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      const early = members.find(member => member.schedule?.recurrence?.clocks?.includes("06:00:00"))!;
      const late = members.find(member => member.schedule?.recurrence?.clocks?.includes("11:30:00"))!;
      expect(early.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(late.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(early.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "dizzy", expected: true } });
      expect(late.predicate).toBeUndefined();
      expect(nextDueDoses(input, { ...query, limit: 2, evaluateCondition: () => false })).toEqual([
        "2026-01-01T11:30:00+00:00", "2026-01-02T11:30:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d", evaluateCondition: () => false }))
        .toMatchObject({ totalUnits: 1, unit: "tab" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


describe("reviewed site and amount boundaries", () => {
  it("stops the anchored left-knee constituent before a registered pea-sized amount", () => {
    const phrase = "to the left knee a pea-sized amount daily", tokens = tokenize(phrase);
    const context: HpsgClauseContext = { state: new ParserState(phrase, tokens), tokens, limit: tokens.length,
      dateSpans: [], clinicalCache: {}, deps: {} as HpsgClauseContext["deps"] };
    const site = siteLexicalRule().match(context, 0).find(sign => sign.type === "site-sign")!;
    expect(site.synsem.valence.site).toMatchObject({ text: "left knee", coding: { code: "82169009" } });
    expect(site.tokens.every(token => token.sourceEnd <= phrase.indexOf("pea-sized"))).toBe(true);
    const source = "Apply " + phrase, parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].target).toMatchObject({ text: "left knee", coding: [{ code: "82169009" }] });
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "pea-sized amount" });
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe("Apply 1 pea-sized amount once daily to the left knee.");
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


describe("reviewed maximum-period token windows", () => {
  it("does not read the bare period unit beyond the exclusive clause limit", () => {
    const tokens = tokenize("maximum 2 tablets per hour"), start = tokens.findIndex(token => token.lower === "per");
    expect(start).toBeGreaterThanOrEqual(0);
    expect(maximumDosePeriodAt({ tokens, limit: start + 1 }, start)).toBeUndefined();
    expect(maximumDosePeriodAt({ tokens, limit: tokens.length }, start)).toMatchObject({ period: 1, periodUnit: "h" });
  });
  it("does not read the hybrid compact period unit beyond the exclusive clause limit", () => {
    const tokens = tokenize("maximum 2 tablets/24 hours"), start = tokens.findIndex(token => token.lower.includes("/24"));
    expect(start).toBeGreaterThanOrEqual(0);
    expect(compactMaximumPeriodAt({ tokens, limit: start + 1 }, start, tokens[start].lower)).toBeUndefined();
    expect(compactMaximumPeriodAt({ tokens, limit: tokens.length }, start, tokens[start].lower)).toMatchObject({ unitSurface: "tablets", period: { period: 24, periodUnit: "h" } });
  });
});


describe("review867 complete guards and negative meal complements", () => {
  it.each([
    { source: "If systolic BP drops by 20 mmHg infuse saline at 100 mL/hr",
      condition: { kind: "text", text: "systolic BP drops by 20 mmHg" } },
    { source: "If systolic BP drops by 20 mmHg, infuse saline at 100 mL/hr",
      condition: { kind: "text", text: "systolic BP drops by 20 mmHg" } },
    { source: "If SBP < 90 infuse saline at 100 mL/hr",
      condition: { kind: "measurement", name: "sbp", operation: "lt", value: 90, text: "SBP < 90" } }
  ])("retains a complete observation before a rate-only administration: $source", ({ source, condition }) => {
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.predicate).toEqual(condition);
      expect(member.amounts).toHaveLength(1);
      expect(member.amounts![0]).toMatchObject({ rate: { value: 100, unit: "mL/h" } });
      expect(member.amounts![0].quantity).toBeUndefined();
      expect(member.amounts![0].range).toBeUndefined();
      expect(member.asNeeded).not.toBe(true);
      expect(member.schedule?.recurrence).toBeUndefined();
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain(condition.text);
        expect(text).toContain("100 mL/h");
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each(["twice", "2 times"].flatMap(count => [false, true].map(capped => ({ count, capped }))))(
    "retains a symptom-history count beside a separately stated cap ($count, $capped)", ({ count, capped }) => {
    const condition = "vomiting no more than " + count + " within 24 hours";
    const source = "Take 1 tablet only if " + condition + (capped ? ", maximum 4 doses per day" : "");
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts).toHaveLength(1);
      expect(member.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.predicate).toMatchObject({ kind: "state", name: condition, expected: true, text: condition });
      expect(member.asNeeded).not.toBe(true);
      expect(member.schedule?.recurrence?.occurrenceCap).toEqual(capped ? { max: 4, period: 1, periodUnit: "d" } : undefined);
      expect(member.schedule?.recurrence?.frequency).toBeUndefined();
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(member.limits).toBeUndefined();
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("only if " + condition);
      expect(th).toContain("เฉพาะเมื่อ " + condition);
      expect(en.split(count + " within 24 hours")).toHaveLength(2);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    "Take 1 tablet only if vomiting maximum 2 doses within 24 hours",
    "Take 1 tablet only if vomiting, no more than twice within 24 hours"
  ])("retains a separately authored occurrence cap after a registered state: %s", source => {
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.predicate).toMatchObject({ kind: "state", name: "vomiting", expected: true });
      expect(member.schedule?.recurrence?.occurrenceCap).toEqual({ max: 2, period: 24, periodUnit: "h" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it.each(["without any food", "without food", "with food", "with any food"])(
    "retains the polarity of a meal complement: %s", complement => {
      const source = "Swallow 1 tablet " + complement, parsed = parsePublicSig(source);
      const negative = complement.startsWith("without"), saved = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(members[0].schedule?.recurrence?.anchors).toEqual(negative ? undefined : [EventTiming.Meal]);
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        if (negative) {
          expect(en).toMatch(/\bwithout (?:any )?food\b/i);
          expect(en).not.toContain("with meals");
          expect(th).toContain("โดยไม่มี");
          expect(th).not.toContain("พร้อมอาหาร");
        } else {
          expect(en).toContain("with meals");
          expect(th).toContain("พร้อมอาหาร");
        }
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(parsed)).toBe(saved);
    });
});


describe("guarded rate administration duration ownership", () => {
  it.each([
    { source: "If SBP < 90, infuse saline at 100 mL/hr over 2 hours.", duration: true,
      condition: { kind: "measurement", name: "sbp", operation: "lt", value: 90, text: "SBP < 90" } },
    { source: "If SBP < 90 infuse saline at 100 mL/hr over 2 hours.", duration: true,
      condition: { kind: "measurement", name: "sbp", operation: "lt", value: 90, text: "SBP < 90" } },
    { source: "If SBP < 90, infuse saline at 100 mL/hr.", duration: false,
      condition: { kind: "measurement", name: "sbp", operation: "lt", value: 90, text: "SBP < 90" } },
    { source: "Infuse saline at 100 mL/hr over 2 hours.", duration: true, condition: undefined },
    { source: "If SBP < 90, infuse at 100 mL/hr over 2 hours.", duration: true,
      condition: { kind: "measurement", name: "sbp", operation: "lt", value: 90, text: "SBP < 90" } },
    { source: "If systolic BP drops by 20 mmHg, infuse saline at 100 mL/hr over 2 hours.", duration: true,
      condition: { kind: "text", text: "systolic BP drops by 20 mmHg" } },
    { source: "If systolic BP drops by 20 mmHg infuse saline at 100 mL/hr over 2 hours.", duration: true,
      condition: { kind: "text", text: "systolic BP drops by 20 mmHg" } }
  ])("retains the selected rate, guard and administration duration: $source", ({ source, condition, duration }) => {
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.method?.text).toBe("Infuse");
      expect(member.predicate).toEqual(condition);
      expect(member.amounts).toHaveLength(1);
      expect(member.amounts![0].rate).toMatchObject({ value: 100, unit: "mL/h" });
      expect(member.amounts![0].quantity).toBeUndefined();
      expect(member.amounts![0].range).toBeUndefined();
      expect(member.asNeeded).not.toBe(true);
      const recurrence = member.schedule?.recurrence;
      if (duration) expect(recurrence).toMatchObject({ count: 1, occurrenceDuration: 2, occurrenceDurationUnit: "h" });
      else expect(recurrence?.occurrenceDuration).toBeUndefined();
      expect(recurrence?.frequency).toBeUndefined();
      expect(recurrence?.period).toBeUndefined();
      expect(recurrence?.courseLength).toBeUndefined();
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain("100 mL/h");
        if (condition) expect(text).toContain(condition.text);
        if (duration) expect(text).toContain(locale === "en" ? "2 hours" : "2 ชั่วโมง");
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    ["if nauseated, take with food", "If nauseated, take with food."],
    ["if nauseated, contact the doctor", "If nauseated, contact the doctor."]
  ])("keeps undosed conditional counseling separate: %s", (advice, expected) => {
      const source = `Take 1 tablet daily; ${advice}.`;
      const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts).toHaveLength(1);
        expect(members[0].amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(members[0].predicate).toBeUndefined();
        expect(members[0].asNeeded).not.toBe(true);
        expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        expect(members[0].schedule?.recurrence?.occurrenceDuration).toBeUndefined();
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toContain(expected);
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(parsed)).toBe(saved);
    }
  );
});


describe("reviewed explicit clock and canonical connector ownership", () => {
  it.each(["8 PM", "20:00", "PM"])("retains the complete withholding clock: %s", target => {
    const source = "Take 1 tablet daily at 18:00 and 20:00. If dizzy, hold the " + target + " dose.";
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    const query = { orderedAt: "2026-11-22T00:00:00Z", from: "2026-11-22T00:00:00Z", timeZone: "UTC", limit: 2 };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      const guarded = members.filter(member => member.predicate);
      expect(guarded.flatMap(member => member.schedule?.recurrence?.clocks ?? [])).toEqual(
        target === "PM" ? [] : ["20:00:00"]);
      for (const member of members) {
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.schedule?.recurrence).toMatchObject({
          frequency: target === "PM" ? 2 : 1, period: 1, periodUnit: "d"
        });
      }
      if (target === "PM") {
        // Both clocks are PM. Keep the warning without choosing a dose.
        expect(members).toHaveLength(1);
        expect(guarded).toHaveLength(0);
        expect(members[0].schedule?.recurrence?.clocks).toEqual(["18:00:00", "20:00:00"]);
        const graph = members[0].syntax?.instructionGraph;
        expect(graph?.actions[0]).toMatchObject({
          predicate: { lemma: "hold" }, args: [expect.objectContaining({ text: "the PM dose" })]
        });
        expect(graph?.relations?.[0]).toMatchObject({ kind: "if", toActionIndex: 0, condition: { text: "dizzy" } });
      }
      for (const member of guarded) expect(member.predicate).toMatchObject(
        { kind: "not", condition: { kind: "state", name: "dizzy", expected: true } });
      expect(nextDueDoses(input, { ...query, evaluateCondition: () => false })).toEqual(target === "PM" ? [
        "2026-11-22T18:00:00+00:00", "2026-11-22T20:00:00+00:00"] : [
        "2026-11-22T18:00:00+00:00", "2026-11-23T18:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d", evaluateCondition: () => false }))
        .toMatchObject({ totalUnits: target === "PM" ? 2 : 1, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("retains a registered two-word conjunction and its shared cadence", () => {
    const original = getMedicationLexerLocalePack("en");
    registerMedicationLexerLocalePack({ locale: "en", apply: (tokens, input) =>
      (original?.apply(tokens, input) ?? tokens).map((token, index) => ({ ...token, index,
        ...(token.lower === "encore" ? { canonical: "again" } : {}) })) });
    try {
      for (const conjunction of ["and again", "and encore", ", and encore"]) {
        const source = "Instill 1 drop in left eye " + conjunction + " 2 drops in right eye twice daily";
        const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
        for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
          const before = JSON.stringify(input), course = importCanonicalCourse(input);
          const members = course.stages.flatMap(stage => stage.administrations);
          expect(members).toHaveLength(2);
          expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual([1, 2]);
          expect(members.map(member => member.target?.text)).toEqual(["left eye", "right eye"]);
          for (const member of members) expect(member.schedule?.recurrence)
            .toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
          expect(calculateTotalUnits({ dosage: input, orderedAt: "2026-11-22T00:00:00Z",
            from: "2026-11-22T00:00:00Z", timeZone: "UTC", durationValue: 1, durationUnit: "d" }))
            .toMatchObject({ totalUnits: 6, unit: "drop" });
          expect(course.instruction).toBe(source);
          expect(JSON.stringify(input)).toBe(before);
        }
        expect(parsed.fhirNext.renderedInstruction).toBe(source);
        expect(JSON.stringify(parsed)).toBe(saved);
      }
    } finally {
      registerMedicationLexerLocalePack(original ?? { locale: "en",
        apply: tokens => tokens.map((token, index) => ({ ...token, index })) });
    }
  });
});

describe("article-scoped clinical meal events", () => {
  it.each([
    ["after a meal", EventTiming["After Meal"], "after meals"],
    ["before a meal", EventTiming["Before Meal"], "before meals"],
    ["with a meal", EventTiming.Meal, "with meals"],
    ["after the evening meal", EventTiming["After Dinner"], "after dinner"],
    ["before the morning meal", EventTiming["Before Breakfast"], "before breakfast"],
    ["after the noon meal", EventTiming["After Lunch"], "after lunch"]
  ] as const)("composes %s without detaching the relation", (tail, event, wording) => {
    const source = "Take 1 tablet daily " + tail;
    const result = parsePublicSig(source);
    expect(result.meta.canonical.course?.instruction).toBe(source);
    expect(result.meta.canonical.clauses[0].schedule).toMatchObject({
      frequency: 1, period: 1, periodUnit: "d", when: [event]
    });
    expect(result.meta.canonical.clauses[0].leftovers).toEqual([]);
    expect(result.fhir[0].timing?.repeat?.when).toEqual([event]);
    expect(result.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    const before = JSON.stringify([result.fhir, result.fhirNext]);
    for (const value of [result.meta.canonical.course!,
      JSON.parse(JSON.stringify(result.fhir)), JSON.parse(JSON.stringify(result.fhirNext))]) {
      const text = formatSig(value, "long", { locale: "en" });
      expect(text).toContain(wording);
      expect(text).toContain("1 tablet");
      expect(text).toContain("once daily");
      expect(text).not.toMatch(/\bUse\b|\bTake with a\b/u);
    }
    expect(JSON.stringify([result.fhir, result.fhirNext])).toBe(before);
  });

  it("uses registered canonical articles and event vocabulary without rewriting source", () => {
    const original = getMedicationLexerLocalePack("th")!;
    const vocabulary: Record<string, string> = { apres: "after", un: "a", repas: "meal" };
    registerMedicationLexerLocalePack({
      locale: "th",
      apply: (tokens, input) => original.apply(tokens, input).map((token, index) =>
        vocabulary[token.lower] ? { ...token, index, canonical: vocabulary[token.lower] } : token)
    });
    try {
      const source = "รับประทาน 1 เม็ด วันละครั้ง apres un repas";
      const result = parsePublicSig(source);
      expect(result.meta.canonical.course?.instruction).toBe(source);
      expect(result.fhir[0].timing?.repeat?.when).toEqual([EventTiming["After Meal"]]);
      expect(result.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      for (const value of [result.meta.canonical.course!,
        JSON.parse(JSON.stringify(result.fhir)), JSON.parse(JSON.stringify(result.fhirNext))])
        expect(formatSig(value, "long", { locale: "en" })).toContain("once daily after meals");
    } finally {
      registerMedicationLexerLocalePack(original);
    }
  });

  it("retains the signed relation and duration of an article-scoped event offset", () => {
    const result = parsePublicSig("Take 1 tablet daily 30 minutes after a meal");
    expect(result.meta.canonical.clauses[0].schedule).toMatchObject({
      when: [EventTiming["After Meal"]], offset: 30, frequency: 1, period: 1, periodUnit: "d"
    });
    expect(result.fhir[0].timing?.repeat).toMatchObject({
      when: [EventTiming["After Meal"]], offset: 30
    });
    for (const value of [result.meta.canonical.course!,
      JSON.parse(JSON.stringify(result.fhir)), JSON.parse(JSON.stringify(result.fhirNext))])
      expect(formatSig(value, "long", { locale: "en" })).toContain("30 minutes after meals");
  });

  it("does not schedule a meal noun owned by negative accompaniment", () => {
    const result = parsePublicSig("Take 1 tablet daily without a meal");
    expect(result.fhir[0].timing?.repeat?.when).toBeUndefined();
    for (const value of [result.meta.canonical.course!,
      JSON.parse(JSON.stringify(result.fhir)), JSON.parse(JSON.stringify(result.fhirNext))]) {
      const text = formatSig(value, "long", { locale: "en" });
      expect(text).toContain("without");
      expect(text).not.toContain("with meals");
      expect(text).toContain("1 tablet");
    }
  });
});


describe("qualified meal-state adjunct ownership", () => {
  const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
  const cases = [false, true].flatMap(daily => ["before", "after", "with"].flatMap(relation =>
    [false, true].map(article => ({ daily, relation, article,
      source: `Take 1 tablet ${daily ? "daily " : ""}${relation} ${article ? "a " : ""}light meal` }))));

  it.each(cases)("keeps the complete qualified nominal: $source", ({ source, daily, relation, article }) => {
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts).toHaveLength(1);
      expect(member.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence?.anchors).toBeUndefined();
      if (daily) expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      else {
        expect(member.schedule?.recurrence?.frequency).toBeUndefined();
        expect(member.schedule?.recurrence?.period).toBeUndefined();
      }
      const projection = projectCanonicalCourse(course);
      const row = projection.fhir[0];
      const frames = [parseInstructionGraphExtension(row.extension),
        ...(row.additionalInstruction ?? []).map(instruction => parseInstructionGraphExtension(instruction.extension))]
        .flatMap(graph => graph?.actions ?? []);
      const nominal = frames.flatMap(frame => frame.args.map(argument => ({ frame, argument })))
        .find(({ argument }) => argument.role === AdviceArgumentRole.MealState);
      expect(nominal?.frame.relation).toBe(relation);
      expect(nominal?.argument).toMatchObject({
        role: AdviceArgumentRole.MealState, conceptId: "light_meal",
        text: `${article ? "a " : ""}light meal`, normalized: "light meal"
      });
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.toLowerCase().split("light meal")).toHaveLength(2);
        if (locale === "en") {
          expect(text.toLowerCase()).toContain(`${relation} ${article ? "a " : ""}light meal`);
          expect(text).not.toContain("with meals");
        }
      }
      expect(course.instruction).toBe(source);
      expect(projection.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    { nominal: "an evening meal", role: AdviceArgumentRole.Time, conceptId: "evening" },
    { nominal: "the morning meal", role: AdviceArgumentRole.Time, conceptId: "morning" },
    { nominal: "a light meal", role: AdviceArgumentRole.MealState, conceptId: "light_meal" }
  ])(
    "retains the complete negative meal nominal: $nominal", ({ nominal, role, conceptId }) => {
      const source = `Take 2 tablets daily without ${nominal}`, parsed = parsePublicSig(source);
      const saved = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const member = course.stages[0].administrations[0];
        expect(member.amounts![0].quantity).toMatchObject({ value: 2, unit: "tab" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        expect(member.schedule?.recurrence?.anchors).toBeUndefined();
        const row = projectCanonicalCourse(course).fhir[0];
        const frames = (row.additionalInstruction ?? []).flatMap(instruction =>
          parseInstructionGraphExtension(instruction.extension)?.actions ?? []);
        const frame = frames.find(candidate => candidate.relation === AdviceRelation.Without);
        expect(frame?.args).toContainEqual(expect.objectContaining({
          role, conceptId, text: nominal, normalized: conceptId === "light_meal" ? "light meal" : nominal
        }));
        expect(frame?.sourceText).toBe(`without ${nominal}`);
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en).toContain(`without ${nominal}`);
        expect(en).not.toContain("with meals");
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(th).toContain(nominal);
        expect(th).toContain("โดยไม่");
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(parsed.input).toBe(source);
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(parsed)).toBe(saved);
    }
  );

  it.each([
    ["after meal", EventTiming["After Meal"]],
    ["before meal", EventTiming["Before Meal"]],
    ["with food", EventTiming.Meal],
    ["after breakfast", EventTiming["After Breakfast"]],
    ["without food", undefined],
    ["without any food", undefined],
    ["on an empty stomach", undefined]
  ])("retains the independent ordinary event or advice: %s", (tail, event) => {
    const source = `Take 1 tablet daily ${tail}`, parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(members[0].schedule?.recurrence?.anchors).toEqual(event ? [event] : undefined);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      if (!event) expect(en.toLowerCase()).toContain(tail);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each(["r5", "r6"] as const)("preserves independent current annotations with the qualified advice in %s", form => {
    const source = "Take 1 tablet daily after a light meal", parsed = parsePublicSig(source);
    const input = form === "r5" ? fresh(parsed.fhir) : fresh(parsed.fhirNext);
    const row = Array.isArray(input) ? input[0] : input.step![0].component![0];
    const note = { url: "https://example.test/meal-review", valueString: "retain this current annotation" };
    const amountNote = { id: "authored-dose", extension: [{ url: "https://example.test/dose-review", valueBoolean: true }] };
    row.extension = [...(row.extension ?? []), note];
    row.doseAndRate![0].doseQuantity!._value = amountNote;
    const before = JSON.stringify(input), course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
    expect(projected.fhir[0].extension).toContainEqual(note);
    expect(projected.fhirNext.step![0].component![0].extension).toContainEqual(note);
    expect(projected.fhir[0].doseAndRate![0].doseQuantity!._value).toEqual(amountNote);
    expect(projected.fhirNext.step![0].component![0].doseAndRate![0].doseQuantity!._value).toEqual(amountNote);
    expect(course.stages[0].administrations[0].schedule?.recurrence?.anchors).toBeUndefined();
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("after a light meal");
    const frame = projected.fhir[0].additionalInstruction?.flatMap(instruction =>
      parseInstructionGraphExtension(instruction.extension)?.actions ?? [])[0];
    expect(frame?.sourceText).toBe("after a light meal");
    if (form === "r6") expect(projected.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(input)).toBe(before);
  });
});


describe("review b03 complete guard and consequent boundaries", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

  it.each([".", ","])("keeps a fronted measurement before a %s-delimited dose", delimiter => {
    const source = `If SBP < 100 mmHg${delimiter} Take 1 tablet`;
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    const guard = parseMedicationGuard(source)!;
    expect(guard.condition).toMatchObject({ kind: "measurement", name: "sbp", operation: "lt",
      value: 100, unit: "mmHg", text: "SBP < 100 mmHg" });
    // Clinical predicate trimming does not rewrite the independently owned source extent.
    expect(guard.text).toBe(source.slice(0, delimiter === "." ? source.indexOf("Take") : source.indexOf(",")));
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "lt",
        value: 100, unit: "mmHg", text: "SBP < 100 mmHg" });
      expect(members[0].asNeeded).not.toBe(true);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("only if SBP < 100 mmHg");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("SBP < 100 mmHg");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    { tail: "", anchored: false }, { tail: ", contact your doctor", anchored: false },
    { tail: "", anchored: true }, { tail: ", contact your doctor", anchored: true }
  ])("keeps a preceding dose hold (anchored=$anchored, advice=$tail)", ({ tail, anchored }) => {
    const source = "Take 1 tablet" + (anchored ? " at 08:00 daily for 2 days" : " daily") +
      "; do not take the morning dose if SBP < 100 mmHg" + tail;
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      if (anchored) {
        expect(member.predicate).toMatchObject({ kind: "not", condition: {
          kind: "measurement", name: "sbp", operation: "lt", value: 100, unit: "mmHg"
        } });
        expect(member.schedule?.recurrence).toMatchObject({ clocks: ["08:00:00"], courseLength: { value: 2 } });
        expect(member.schedule?.recurrence?.courseLength?.code ?? member.schedule?.recurrence?.courseLength?.unit).toBe("d");
        const query = { orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-01T00:00:00Z", timeZone: "UTC", limit: 3 };
        for (const sbp of [90, 110]) {
          const evaluateCondition = (condition: NonNullable<typeof member.predicate>) => evaluateMedicationCondition(condition, { sbp });
          expect(nextDueDoses(input, { ...query, evaluateCondition })).toEqual(sbp < 100 ? [] : [
            "2026-01-01T08:00:00+00:00", "2026-01-02T08:00:00+00:00"
          ]);
          expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d", evaluateCondition }))
            .toMatchObject({ totalUnits: sbp < 100 ? 0 : 2, unit: "tab" });
        }
      } else {
        // A daily cadence alone does not bind an authored morning-dose target.
        expect(member.predicate).toBeUndefined();
        expect(course.instruction).toBe(source);
        expect(parsed.meta.canonical.clauses[0].clinicalAdjuncts?.conditionTarget?.condition)
          .toMatchObject({ kind: "not", condition: { kind: "measurement", name: "sbp", value: 100 } });
      }
      expect(member.asNeeded).not.toBe(true);
      const graph = member.syntax!.instructionGraph!;
      const hold = graph.actions.findIndex(action => action.predicate.lemma === "take" && action.polarity === AdvicePolarity.Negate);
      expect(hold).toBeGreaterThanOrEqual(0);
      const conditions = graph.relations?.filter(relation => relation.kind === AdviceRelation.If && relation.toActionIndex === hold);
      expect(conditions).toHaveLength(1);
      expect(conditions![0].text).toBe("if SBP < 100 mmHg");
      if (tail) {
        const contact = graph.actions.findIndex(action => action.predicate.lemma === "contact");
        expect(contact).toBeGreaterThanOrEqual(0);
        expect(graph.relations?.some(relation => relation.kind === AdviceRelation.If && relation.toActionIndex === contact)).not.toBe(true);
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain("SBP < 100 mmHg");
      expect(en).not.toContain("only if SBP < 100 mmHg");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("SBP < 100 mmHg");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each(["-.5", "-0.5"])("keeps the signed decimal threshold %s", number => {
    const source = `Take 1 tablet only if weight change < ${number} kg`;
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].predicate).toMatchObject({ kind: "measurement", name: "weight change",
        operation: "lt", value: -0.5, unit: "kg" });
      expect(members[0].asNeeded).not.toBe(true);
      for (const locale of ["en", "th"])
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain("weight change < -0.5 kg");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


describe("registered dotted weekday exclusion scope", () => {
  it.each([
    { tail: "Mon. and Wed.", excluded: ["mon", "wed"], dates: [3, 5, 6, 7, 8], total: 5 },
    { tail: "Mon and Wed", excluded: ["mon", "wed"], dates: [3, 5, 6, 7, 8], total: 5 },
    { tail: "Monday and Wednesday", excluded: ["mon", "wed"], dates: [3, 5, 6, 7, 8], total: 5 },
    { tail: "Mon.", excluded: ["mon"], dates: [3, 4, 5, 6, 7], total: 6 },
    { tail: "Mon., Wed. and Fri.", excluded: ["mon", "wed", "fri"], dates: [3, 5, 7, 8, 10], total: 4 },
    { tail: "Mon. and Wed. Take with food.", excluded: ["mon", "wed"], dates: [3, 5, 6, 7, 8], total: 5 }
  ])("retains the complete exclusion list in $tail", ({ tail, excluded, dates, total }) => {
    const source = "Take 1 tablet daily except " + tail;
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    const query = { orderedAt: "2026-03-02T00:00:00Z", from: "2026-03-02T00:00:00Z", timeZone: "UTC", limit: 5,
      frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"], "freq:1/per:1d": ["08:00"] } } };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].excludedWeekdays).toEqual(excluded);
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(nextDueDoses(input, query)).toEqual(dates.map(day => "2026-03-" + (day < 10 ? "0" : "") + day + "T08:00:00+00:00"));
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: total, unit: "tab", quantityKind: "scheduled" });
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(english).toContain("except Monday");
      expect(thai).toContain("ยกเว้นวันจันทร์");
      if (excluded.indexOf("wed") >= 0) { expect(english).toContain("Wednesday"); expect(thai).toContain("วันพุธ"); }
      if (tail.endsWith("Take with food.")) {
        expect(english).toContain("with meals");
        expect(thai).toContain("พร้อมอาหาร");
      }
      if (Array.isArray(input))
        expect(formatSig(input, "long", { realizationMode: "roundtrip" })).toBe(source);
      if (tail.endsWith("Take with food.")) expect(members[0].schedule?.recurrence?.anchors).toEqual([EventTiming.Meal]);
      expect(course.instruction).toBe(source);
      expect(projectCanonicalCourse(course).fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.input).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});

describe("converted scalar withholding target identity", () => {
  it.each([
    { morning: 350, evening: 175, unit: "mcg", target: "0.35 mg", bound: true, total: 525, supplyUnit: "ug" },
    { morning: 350, evening: 175, unit: "mcg", target: "350 mcg", bound: true, total: 525, supplyUnit: "ug" },
    { morning: 0.35, evening: 0.175, unit: "mg", target: "350 mcg", bound: true, total: 0.525, supplyUnit: "mg" },
    { morning: 350, evening: 175, unit: "mcg", target: "0.36 mg", bound: false, total: 525, supplyUnit: "ug" }
  ])("binds only the equivalent morning amount for $target against $morning $unit", fixture => {
    const source = "Take " + fixture.morning + " " + fixture.unit + " every morning and " + fixture.evening + " " + fixture.unit +
      " every evening; do not take " + fixture.target + " if systolic blood pressure is below 100";
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    const query = { orderedAt: "2026-03-02T00:00:00Z", from: "2026-03-02T00:00:00Z", timeZone: "UTC", limit: 2,
      eventClock: { MORN: "08:00", EVE: "20:00" } };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.amounts?.[0].quantity)).toMatchObject([
        { value: fixture.morning, unit: fixture.unit }, { value: fixture.evening, unit: fixture.unit }
      ]);
      expect(members[0].schedule?.recurrence?.anchors).toEqual(["MORN"]);
      expect(members[1].schedule?.recurrence?.anchors).toEqual(["EVE"]);
      if (fixture.bound) expect(members[0].predicate).toMatchObject({ kind: "not", condition: {
        kind: "measurement", name: "sbp", operation: "lt", value: 100
      } });
      else expect(members[0].predicate).toBeUndefined();
      expect(members[1].predicate).toBeUndefined();
      const graph = members[0].syntax?.instructionGraph;
      const amount = graph?.actions[0].args.find(argument => argument.role === AdviceArgumentRole.Amount);
      expect(amount?.text).toBe(fixture.target);
      expect(source.slice(amount!.span!.start, amount!.span!.end)).toBe(fixture.target);
      expect(graph?.relations?.[0]).toMatchObject({ kind: "if", toActionIndex: 0, text: "if systolic blood pressure is below 100" });
      for (const sbp of [90, 120]) for (const key of ["systolic blood pressure", "sbp", "systolic bp"]) {
        const options = { ...query, evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { [key]: sbp }) };
        const withheld = fixture.bound && sbp === 90;
        expect(nextDueDoses(input, options)).toEqual(withheld
          ? ["2026-03-02T20:00:00+00:00", "2026-03-03T20:00:00+00:00"]
          : ["2026-03-02T08:00:00+00:00", "2026-03-02T20:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }))
          .toMatchObject({ totalUnits: withheld ? fixture.evening : fixture.total, unit: fixture.supplyUnit });
      }
      const wire = projectCanonicalCourse(course);
      expect(wire.fhir.map(row => row.doseAndRate?.[0]?.doseQuantity)).toMatchObject([
        { value: fixture.morning, unit: fixture.unit }, { value: fixture.evening, unit: fixture.unit }
      ]);
      expect(course.instruction).toBe(source);
      expect(wire.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


describe("weekday exclusion sentence continuation boundary", () => {
  it.each([
    { tail: "Monday. And take with food.", excluded: ["mon"], dates: [3, 4, 5, 6, 7, 8, 10], total: 0 },
    { tail: "Mon. And take with food.", excluded: ["mon"], dates: [3, 4, 5, 6, 7, 8, 10], total: 0 },
    { tail: "Monday. Take with food.", excluded: ["mon"], dates: [3, 4, 5, 6, 7, 8, 10], total: 0 },
    { tail: "Tue. and Fri. Take with food.", excluded: ["tue", "fri"], dates: [2, 4, 5, 7, 8, 9, 11], total: 1 },
    { tail: "Mon., Wed., and Fri. Take with food.", excluded: ["mon", "wed", "fri"], dates: [3, 5, 7, 8, 10, 12, 14], total: 0 }
  ])("retains the selected weekdays before $tail", ({ tail, excluded, dates, total }) => {
    const source = "Take 1 tablet daily except " + tail;
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    const query = { orderedAt: "2026-03-02T00:00:00Z", from: "2026-03-02T00:00:00Z", timeZone: "UTC", limit: 7,
      eventClock: { C: "08:00" } };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].excludedWeekdays).toEqual(excluded);
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d",
        anchors: [EventTiming.Meal] });
      expect(nextDueDoses(input, query)).toEqual(dates.map(day => "2026-03-" + (day < 10 ? "0" : "") + day + "T08:00:00+00:00"));
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: total, unit: "tab", quantityKind: "scheduled" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("with meals");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("พร้อมอาหาร");
      if (Array.isArray(input))
        expect(formatSig(input, "long", { realizationMode: "roundtrip" })).toBe(source);
      expect(course.instruction).toBe(source);
      expect(projectCanonicalCourse(course).fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.input).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


describe("review 2cb complete observation before a later comma action", () => {
  it.each([
    "If systolic BP < 90 take 1 tablet, take with food",
    "If systolic BP < 90, take 1 tablet with food"
  ])("retains the typed threshold and its administered dose: %s", source => {
    const parsed = parsePublicSig(source), saved = structuredClone(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].predicate).toMatchObject({ kind: "measurement", name: "sbp",
        operation: "lt", value: 90, text: "systolic BP < 90" });
      expect(members[0].asNeeded).not.toBe(true);
      expect(members[0].schedule?.recurrence?.anchors).toEqual(["C"]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("only if SBP < 90");
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });
});


describe("independent anatomical counts after selective clock partition", () => {
  const base = "Instill 1 drop in the right eye and left eye at 08:00 and 20:00";
  const omitRight = "; skip the right-eye evening dose on Fridays";
  const omitLeft = "; skip the left-eye morning dose on Fridays";
  const ordinary = ["2026-12-04T08:00:00+00:00", "2026-12-04T20:00:00+00:00", "2026-12-05T08:00:00+00:00"];
  const rightSelected = ["2026-12-04T08:00:00+00:00", "2026-12-05T08:00:00+00:00", "2026-12-05T20:00:00+00:00"];
  const leftSelected = ["2026-12-04T20:00:00+00:00", "2026-12-05T08:00:00+00:00", "2026-12-05T20:00:00+00:00"];
  const civil = ["2026-12-04T08:00:00+00:00", "2026-12-05T08:00:00+00:00", "2026-12-06T08:00:00+00:00"];
  const civilLeft = ["2026-12-04T20:00:00+00:00", "2026-12-05T08:00:00+00:00", "2026-12-06T08:00:00+00:00"];
  const query = { orderedAt: "2026-12-04T00:00:00Z", from: "2026-12-04T00:00:00Z", timeZone: "UTC", limit: 12 };
  it.each([
    { name: "exact count without exclusion", suffix: " for 3 doses", right: ordinary, left: ordinary, upper: false, capped: false, both: false },
    { name: "one selected anatomical exclusion", suffix: " for 3 doses" + omitRight, right: rightSelected, left: ordinary, upper: false, capped: false, both: false },
    { name: "two independent anatomical exclusions", suffix: " for 3 doses" + omitRight + omitLeft, right: rightSelected, left: leftSelected, upper: false, capped: false, both: true },
    { name: "upper count with two exclusions", suffix: " up to 3 doses" + omitRight + omitLeft, right: rightSelected, left: leftSelected, upper: true, capped: false, both: true },
    { name: "civil cap without exclusion", suffix: " for 3 doses, maximum 1 dose per day", right: civil, left: civil, upper: false, capped: true, both: false },
    { name: "civil cap with two exclusions", suffix: " for 3 doses, maximum 1 dose per day" + omitRight + omitLeft, right: civil, left: civilLeft, upper: false, capped: true, both: true }
  ])("preserves each eye's allowance: $name", ({ suffix, right, left, upper, capped, both }) => {
    const source = base + suffix, parsed = parsePublicSig(source), saved = structuredClone(parsed);
    const native = importCanonicalCourse(parsed), projected = projectCanonicalCourse(native);
    const expected = [...right, ...left].sort();
    const late = { ...query, from: "2026-12-05T00:00:00Z" };
    const expectedLate = expected.filter(at => Date.parse(at) >= Date.parse(late.from));
    for (const input of [native, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const current = projectCanonicalCourse(course), members = course.stages.flatMap(stage => stage.administrations);
      const siteGroups: string[] = [];
      for (const [code, dates] of [["1290032005", right], ["1290031003", left]] as const) {
        const targetRows = current.fhir.filter(row => row.site?.coding?.some(coding => coding.code === code));
        expect(targetRows.length).toBeGreaterThan(0);
        expect(nextDueDoses(targetRows, query)).toEqual(dates);
        expect(calculateTotalUnits({ dosage: targetRows, ...query, durationValue: 7, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 3, unit: "drop" });
        const selected = members.filter(member => member.target?.coding?.some(coding => coding.code === code));
        expect(selected.length).toBeGreaterThan(0);
        for (const member of selected) {
          expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
          const recurrence = member.schedule?.recurrence;
          expect(upper ? recurrence?.countMax ?? recurrence?.sharedCount?.countMax
            : recurrence?.count ?? recurrence?.sharedCount?.count).toBe(3);
          if (capped) expect(recurrence?.occurrenceCap).toEqual({ max: 1, period: 1, periodUnit: "d" });
        }
        if (both) {
          const groups = selected.map(member => member.schedule?.recurrence?.sharedCount?.groupId);
          expect(groups.every(Boolean)).toBe(true);
          expect(new Set(groups).size).toBe(1);
          siteGroups.push(groups[0]!);
        }
      }
      expect(nextDueDoses(input, query)).toEqual(expected);
      if (both) expect(new Set(siteGroups).size).toBe(2);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 6, unit: "drop" });
      expect(nextDueDoses(input, late)).toEqual(expectedLate);
      expect(calculateTotalUnits({ dosage: input, ...late, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: expectedLate.length, unit: "drop" });
      expect(current.fhirNext.renderedInstruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed.input).toBe(source);
    for (const item of parsed.items) {
      const clause = item.meta.canonical.clauses[0];
      expect(clause.rawText).toBe(source);
      expect(clause.dose).toEqual({ value: 1, unit: "drop" });
      expect(clause.administrationTargetGroup?.targets.map(site => site.coding?.code))
        .toEqual(["1290032005", "1290031003"]);
    }
    expect(parsed).toStrictEqual(saved);
  });
});


describe("review3f complete guarded consequents and negative event lists", () => {
  it("keeps a complete measured and activity antecedent before the selected consequent", () => {
    const source = "If glucose is below 70 mg/dL and you cannot swallow, inject 1 mg IM";
    const parsed = parsePublicSig(source), saved = structuredClone(parsed);
    const condition = { kind: "all", conditions: [
      { kind: "measurement", name: "glucose", operation: "lt", value: 70, unit: "mg/dL",
        text: "glucose is below 70 mg/dL" },
      { kind: "state", name: "you cannot swallow", expected: true, text: "you cannot swallow" }
    ] };
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "mg" });
      expect(member.route?.coding).toContainEqual(expect.objectContaining({ code: RouteCode["Intramuscular route"] }));
      expect(member.predicate).toEqual(condition);
      expect(evaluateMedicationCondition(member.predicate!, { glucose: 60, "you cannot swallow": true })).toBe(true);
      expect(evaluateMedicationCondition(member.predicate!, { glucose: 80, "you cannot swallow": true })).toBe(false);
      expect(evaluateMedicationCondition(member.predicate!, { glucose: 60, "you cannot swallow": false })).toBe(false);
      expect(member.syntax?.instructionGraph?.actions.some(action => action.predicate.lemma === "swallow") ?? false).toBe(false);
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain("you cannot swallow");
        expect(text).toContain("70 mg/dL");
      }
      expect(course.instruction).toBe(source);
      expect(projectCanonicalCourse(course).fhirNext.renderedInstruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });

  it.each(["", ", call the doctor"])("keeps an undelimited observation's actual administration boundary: %s", tail => {
    const source = "If glucose is below 70 mg/dL inject 1 mg IM" + tail;
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.predicate).toEqual({ kind: "measurement", name: "glucose", operation: "lt", value: 70,
        unit: "mg/dL", text: "glucose is below 70 mg/dL" });
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "mg" });
      expect(member.route?.coding).toContainEqual(expect.objectContaining({ code: RouteCode["Intramuscular route"] }));
      if (tail) expect(member.syntax?.instructionGraph?.actions.map(action => action.predicate.lemma)).toContain("call");
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
  });

  it.each(["breakfast, lunch, or dinner", "breakfast, lunch or dinner", "breakfast, lunch, and dinner"])(
    "keeps every adjacent negative event daughter out of scheduling: %s", list => {
    const source = "Take 1 tablet daily without " + list, parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(members[0].schedule?.recurrence?.anchors).toBeUndefined();
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(/without breakfast, lunch,? (?:or|and) dinner/iu);
      expect(course.instruction).toBe(source);
      expect(projectCanonicalCourse(course).fhirNext.renderedInstruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
  });

  it("keeps a later independent positive meal instruction outside the negative list", () => {
    const source = "Take 1 tablet daily without breakfast. Take 2 tablets with dinner", parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual([1, 2]);
      expect(members[0].schedule?.recurrence?.anchors).toBeUndefined();
      expect(members[1].schedule?.recurrence?.anchors).toEqual([EventTiming.Dinner]);
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
  });
});


describe("typed calendar, guard and event ownership after full review", () => {
  const query = { orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC", limit: 20 };
  function forms(source: string) {
    const parsed = parsePublicSig(source);
    return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))];
  }
  it("keeps an immediate event independent of negative meal accompaniment", () => {
    const source = "1 tab PO without food, STAT";
    for (const dosage of forms(source)) {
      const before = structuredClone(dosage), course = importCanonicalCourse(dosage);
      expect(course.stages[0].administrations[0].schedule?.recurrence?.anchors).toEqual([EventTiming.Immediate]);
      expect(nextDueDoses(dosage, query).map(value => new Date(value).toISOString())).toEqual(["2026-01-05T00:00:00.000Z"]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 1, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(dosage).toEqual(before);
    }
  });
  it.each([["no greater than", "le", 1, 0], ["greater than", "gt", 0, 1]] as const)(
    "keeps the complete %s operator in execution", (phrase, operation, atBoundary, aboveBoundary) => {
    const source = `Take 1 tablet daily at 08:00 for 1 day only if SBP is ${phrase} 100 mmHg`;
    for (const dosage of forms(source)) {
      const before = structuredClone(dosage), course = importCanonicalCourse(dosage);
      expect(course.stages[0].administrations[0].predicate).toMatchObject({ operation, value: 100, name: "sbp" });
      for (const [sbp, total] of [[100, atBoundary], [101, aboveBoundary]]) {
        const evaluateCondition = (condition: Parameters<typeof evaluateMedicationCondition>[0]) => evaluateMedicationCondition(condition, { sbp });
        expect(nextDueDoses(dosage, { ...query, evaluateCondition })).toHaveLength(total);
        expect(calculateTotalUnits({ dosage, ...query, evaluateCondition, durationValue: 1, durationUnit: "d" }).totalUnits).toBe(total);
      }
      expect(course.instruction).toBe(source);
      expect(dosage).toEqual(before);
    }
  });
  it.each([[" on Mondays, Wednesdays and Fridays", 6], ["", 14]] as const)(
    "codes a daily shorthand only when its complete recurrence permits it: %s", (days, total) => {
    const source = `Take 1 tablet BID${days} at 08:00 and 20:00 for 7 days`;
    const parsed = parsePublicSig(source);
    for (const timing of [parsed.fhir[0].timing, parsed.fhirNext.step![0].component[0].timing]) {
      expect(timing?.code?.coding).toEqual([{ system: "urn:ezmedicationinput:CodeSystem:timing-shorthand", code: "BID" }]);
    }
    for (const dosage of forms(source)) {
      const before = structuredClone(dosage);
      const expectedDays = days ? [5, 7, 9] : [5, 6, 7, 8, 9, 10, 11];
      expect(nextDueDoses(dosage, query).map(date => new Date(date).toISOString())).toEqual(
        expectedDays.flatMap(day => ["08", "20"].map(hour => `2026-01-${("0" + day).slice(-2)}T${hour}:00:00.000Z`)));
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: "d" }).totalUnits).toBe(total);
      expect(importCanonicalCourse(dosage).instruction).toBe(source);
      expect(dosage).toEqual(before);
    }
  });
  it("uses standard BID coding only for the unrestricted shorthand recurrence", () => {
    const parsed = parsePublicSig("Take 1 tablet BID for 7 days");
    for (const timing of [parsed.fhir[0].timing, parsed.fhirNext.step![0].component[0].timing])
      expect(timing?.code?.coding).toEqual([{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "BID" }]);
  });
  it("binds both conjunctive eye administrations without multiplying a selected target twice", () => {
    const source = "Instill 1 drop in the right eye and left eye daily at 09:00 for 2 days; skip both doses if the eyes are irritated";
    for (const dosage of forms(source)) {
      const before = structuredClone(dosage), course = importCanonicalCourse(dosage);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      for (const member of members) expect(member.predicate).toMatchObject({ kind: "not", condition: { name: "the eyes are irritated" } });
      for (const [irritated, total] of [[false, 2], [true, 0]] as const) {
        const evaluateCondition = (condition: Parameters<typeof evaluateMedicationCondition>[0]) => evaluateMedicationCondition(condition, { "the eyes are irritated": irritated });
        expect(calculateTotalUnits({ dosage, ...query, evaluateCondition, durationValue: 1, durationUnit: "d" })).toMatchObject({ totalUnits: total, unit: "drop" });
        const due = nextDueDoses(dosage, { ...query, evaluateCondition, limit: 1 });
        expect(due.map(date => new Date(date).toISOString())).toEqual(irritated ? [] : ["2026-01-05T09:00:00.000Z"]);
      }
      expect(course.instruction).toBe(source);
      expect(dosage).toEqual(before);
    }
  });
});


it("retains terminology lookup evidence on both clock daughters of a selected guard", () => {
  const source = "Apply 1 g to {forearm} at 08:00 and 20:00 prn {ache}; skip the evening dose if irritated";
  const options = {
    siteCodeResolvers: () => ({ text: "clinic forearm", coding: { system: "urn:clinic:site", code: "FOREARM", display: "Clinic forearm" } }),
    prnReasonResolvers: () => ({ text: "clinic ache", coding: { system: "urn:clinic:reason", code: "ACHE", display: "Clinic ache" } })
  };
  const parsed = parsePublicSig(source, options), before = structuredClone(parsed);
  expect(parsed.items).toHaveLength(2);
  for (const item of parsed.items) {
    expect(item.meta.siteLookups?.map(entry => entry.request.canonical)).toEqual(["forearm"]);
    expect(item.meta.prnReasonLookups?.map(entry => entry.request.canonical)).toEqual(["ache"]);
    expect(item.meta.prnReasonLookups![0].suggestions).toContainEqual(expect.objectContaining({ coding: expect.objectContaining({ code: "ACHE" }) }));
  }
  for (const dosage of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const course = importCanonicalCourse(dosage), members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(2);
    for (const member of members) {
      expect(member.target?.coding).toContainEqual(expect.objectContaining({ code: "FOREARM" }));
      expect(member.asNeeded).toBe(true);
      const clock = member.schedule?.recurrence?.clocks?.[0];
      expect(["08:00:00", "20:00:00"]).toContain(clock);
      if (clock === "08:00:00") expect(member.predicate).toBeUndefined();
      else expect(member.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "irritated", expected: true } });
    }
    for (const row of projectCanonicalCourse(course).fhir)
      expect(row.asNeededFor?.[0].coding).toContainEqual(expect.objectContaining({ code: "ACHE" }));
    expect(course.instruction).toBe(source);
  }
  expect(parsed).toEqual(before);
});


it("preserves configured TID clock identity on a weekday-restricted recurrence", () => {
  const source = "1 tablet TID on Monday and Wednesday";
  const parsed = parsePublicSig(source), native = parsed.meta.canonical.course!;
  const wire = projectCanonicalCourse(native);
  const query = { orderedAt: "2026-11-02T00:00:00Z", from: "2026-11-02T00:00:00Z", timeZone: "UTC", limit: 6,
    frequencyDefaults: { byCode: { TID: ["08:00", "12:00", "20:00"] } } };
  for (const dosage of [native, JSON.parse(JSON.stringify(wire.fhir)), JSON.parse(JSON.stringify(wire.fhirNext))]) {
    const before = structuredClone(dosage), restored = importCanonicalCourse(dosage);
    expect(nextDueDoses(dosage, query).map(date => new Date(date).toISOString())).toEqual(
      [2, 4].flatMap(day => ["08", "12", "20"].map(hour => `2026-11-0${day}T${hour}:00:00.000Z`)));
    expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: "d" }).totalUnits).toBe(6);
    expect(restored.stages[0].administrations[0].schedule?.recurrence).toMatchObject({ frequency: 3, period: 1, periodUnit: "d", dayOfWeek: ["mon", "wed"] });
    for (const output of [projectCanonicalCourse(restored).fhir[0], projectCanonicalCourse(restored).fhirNext.step![0].component[0]]) {
      expect(output.timing?.code?.text).toBe("TID");
      expect(output.timing?.code?.coding).toEqual([{ system: "urn:ezmedicationinput:CodeSystem:timing-shorthand", code: "TID" }]);
    }
    expect(restored.instruction).toBe(source);
    expect(dosage).toEqual(before);
  }
  const uncoded: import("../src/types").FhirDosage = { timing: { code: { text: "TID" } }, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  expect(importCanonicalCourse(uncoded).stages[0].administrations[0].schedule?.code?.coding).toBeUndefined();
});


describe("typed anatomical condition-target containment", () => {
  const query = { from: "2026-12-04T00:00:00Z", orderedAt: "2026-12-03T00:00:00Z", timeZone: "UTC", limit: 12 };
  const families = [
    ["eyes", "eye", "Instill", "drop"],
    ["ears", "ear", "Instill", "drop"],
    ["nostrils", "nostril", "Use", "spray"],
    ["ear canals", "ear canal", "Instill", "drop"]
  ] as const;
  for (const [plural, singular, action, unit] of families) {
    for (const site of [`the right ${singular} and left ${singular}`, `both ${plural}`]) {
      it.each([["both", 0], ["left", 2], ["right", 2], ["unrelated", 4]] as const)(
        `${site}: selects the %s anatomical target`, (selection, total) => {
          const target = selection === "both" ? `both ${plural}` : `the ${selection} ${singular}`;
          const hold = selection === "unrelated" ? "hold your breath on Fridays" :
            `skip the ${unit}s in ${target} on Fridays`;
          const source = `${action} 1 ${unit} in ${site} at 08:00 and 20:00; ${hold}`;
          const parsed = parsePublicSig(source);
          const forms = [importCanonicalCourse(parsed), JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))];
          for (const dosage of forms) {
            const before = structuredClone(dosage);
            const course = importCanonicalCourse(dosage);
            expect(course.instruction).toBe(source);
            expect(calculateTotalUnits({ ...query, dosage, durationValue: 1, durationUnit: "d" })).toMatchObject({ totalUnits: total, unit });
            const friday = nextDueDoses(dosage, query).filter(date => date.startsWith("2026-12-04"));
            expect([...new Set(friday)]).toEqual(total ? ["2026-12-04T08:00:00+00:00", "2026-12-04T20:00:00+00:00"] : []);
            expect(calculateTotalUnits({ ...query, from: query.orderedAt, dosage, durationValue: 1, durationUnit: "d" }).totalUnits).toBe(4);
            if (selection === "left" || selection === "right") {
              const held = course.stages.flatMap(stage => stage.administrations).filter(admin => admin.excludedWeekdays?.includes(FhirDayOfWeek.Friday));
              expect(held).toHaveLength(1);
              expect(held[0].target?.text).toBe(`${selection} ${singular}`);
            }
            expect(dosage).toEqual(before);
          }
        }
      );
    }
  }
});

it.each(["only ", "the ", ""])("retains the registered temporal dose nominal modifier %s", modifier => {
  const source = "Take 1 tablet at 08:00 and 20:00; hold " + modifier + "20:00 on Fridays";
  const parsed = parsePublicSig(source);
  const query = { from: "2026-12-04T00:00:00Z", orderedAt: "2026-12-03T00:00:00Z", timeZone: "UTC", limit: 3 };
  for (const dosage of [importCanonicalCourse(parsed), JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const before = structuredClone(dosage);
    expect(nextDueDoses(dosage, query).filter(date => date.startsWith("2026-12-04"))).toEqual(["2026-12-04T08:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage, durationValue: 1, durationUnit: "d" }).totalUnits).toBe(1);
    expect(importCanonicalCourse(dosage).instruction).toBe(source);
    expect(dosage).toEqual(before);
  }
});

describe("qualified anatomical heads and typed withholding ellipsis", () => {
  const query = { from: "2026-12-04T00:00:00Z", orderedAt: "2026-12-03T00:00:00Z", timeZone: "UTC", limit: 12 };
  const forms = (source: string) => {
    const parsed = parsePublicSig(source);
    return [importCanonicalCourse(parsed), JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))];
  };
  it.each([
    ["Instill", "drop", "in the right eye only", "right-eye", "ตาขวา"],
    ["Instill", "drop", "in only the right eye", "right-eye", "ตาขวา"],
    ["Instill", "drop", "right eye only", "right-eye", "ตาขวา"],
    ["Instill", "drop", "OD only", "right-eye", "ตาขวา"],
    ["Instill", "drop", "in the right ear only", "right-ear", "หูขวา"],
    ["Instill", "drop", "in only the right ear", "right-ear", "หูขวา"],
    ["Use", "spray", "in the right nostril only", "right-nostril", "รูจมูกขวา"],
    ["Use", "spray", "in only the right nostril", "right-nostril", "รูจมูกขวา"]
  ])("retains the selected anatomy and focus in %s 1 %s %s", (action, unit, site, target, thai) => {
    const source = `${action} 1 ${unit} ${site} at 08:00 and 20:00; skip the ${target} evening dose on Fridays`;
    for (const dosage of forms(source)) {
      const before = structuredClone(dosage), course = importCanonicalCourse(dosage);
      expect(course.instruction).toBe(source);
      expect(course.stages[0].administrations.every(admin => Boolean(admin.target?.coding?.some(coding => coding.code)))).toBe(true);
      expect(nextDueDoses(dosage, query).filter(date => date.startsWith("2026-12-04"))).toEqual(["2026-12-04T08:00:00+00:00"]);
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 1, durationUnit: "d" })).toMatchObject({ totalUnits: 1, unit });
      expect(calculateTotalUnits({ ...query, from: "2026-12-05T00:00:00Z", dosage, durationValue: 1, durationUnit: "d" }).totalUnits).toBe(2);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain("only");
      const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain(thai);
      expect(th).toContain("เท่านั้น");
      expect(dosage).toEqual(before);
    }
  });
  it.each([
    ["Instill", "drop", "the right eye and left eye", "skip both eyes", 0],
    ["Instill", "drop", "both eyes", "skip both eyes", 0],
    ["Instill", "drop", "both eyes", "omit the left eye", 2],
    ["Instill", "drop", "the right ear and left ear", "skip both ears", 0],
    ["Instill", "drop", "both ears", "omit the left ear", 2],
    ["Use", "spray", "both nostrils", "skip both nostrils", 0],
    ["Instill", "drop", "both eyes", "skip the left ear", 4],
    ["Instill", "drop", "both eyes", "hold both eyes", 0],
    ["Instill", "drop", "both eyes", "hold your breath", 4],
    ["Instill", "drop", "both eyes", "close both eyes", 4]
  ] as const)("binds the typed site in %s 1 %s in %s; %s", (action, unit, site, withholding, total) => {
    const source = `${action} 1 ${unit} in ${site} at 08:00 and 20:00; ${withholding} on Fridays`;
    for (const dosage of forms(source)) {
      const before = structuredClone(dosage);
      const friday = nextDueDoses(dosage, query).filter(date => date.startsWith("2026-12-04"));
      expect([...new Set(friday)]).toEqual(total ? ["2026-12-04T08:00:00+00:00", "2026-12-04T20:00:00+00:00"] : []);
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 1, durationUnit: "d" })).toMatchObject({ totalUnits: total, unit });
      expect(calculateTotalUnits({ ...query, from: "2026-12-05T00:00:00Z", dosage, durationValue: 1, durationUnit: "d" }).totalUnits).toBe(4);
      const course = importCanonicalCourse(dosage);
      expect(course.instruction).toBe(source);
      if (withholding === "hold both eyes") {
        // The standing administration supplies the selected medication target;
        // its explicitly withheld Friday cannot retain the scheduled doses.
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members.every(member => member.target?.coding?.some(coding => coding.code === "40638003"))).toBe(true);
        expect(members.every(member => member.excludedWeekdays?.includes("fri"))).toBe(true);
        const saturday = nextDueDoses(dosage, { ...query, from: "2026-12-05T00:00:00Z" })
          .filter(date => date.startsWith("2026-12-05"));
        expect([...new Set(saturday)]).toEqual(["2026-12-05T08:00:00+00:00", "2026-12-05T20:00:00+00:00"]);
      }
      if (withholding.startsWith("omit the left")) {
        const codes = withholding.endsWith("eye") ? ["1290031003", "1290032005"] : ["89644007", "25577004"];
        const members = course.stages.flatMap(stage => stage.administrations);
        const left = members.find(member => member.target?.coding?.some(coding => coding.code === codes[0]))!;
        const right = members.find(member => member.target?.coding?.some(coding => coding.code === codes[1]))!;
        expect(left).toBeDefined();
        expect(right).toBeDefined();
        expect(left.excludedWeekdays).toContain("fri");
        expect(right.excludedWeekdays ?? []).not.toContain("fri");
        for (const [member, expected] of [[left, []], [right, [
          "2026-12-04T08:00:00+00:00", "2026-12-04T20:00:00+00:00"
        ]]] as const) {
          const isolated = { kind: "course" as const, stages: [{ administrations: [member] }] };
          expect(nextDueDoses(isolated, query).filter(date => date.startsWith("2026-12-04"))).toEqual(expected);
        }
      }
      expect(dosage).toEqual(before);
    }
  });
});

it.each(["right eye", "in the right eye", "OD"])("leaves the complete conditional marker after the site %s", site => {
  const source = `Instill 1 drop at 08:00 ${site} only if IOP > 25`;
  const parsed = parsePublicSig(source);
  const query = { from: "2026-12-04T00:00:00Z", orderedAt: "2026-12-04T00:00:00Z", timeZone: "UTC", limit: 1 };
  for (const dosage of [importCanonicalCourse(parsed), JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const before = structuredClone(dosage), course = importCanonicalCourse(dosage);
    const member = course.stages[0].administrations[0];
    expect(member.target?.coding).toContainEqual(expect.objectContaining({ code: "1290032005" }));
    expect(member.target?.coding).not.toContainEqual(expect.objectContaining({ code: "1290031003" }));
    expect(member.target?.text?.toLowerCase()).toContain("right eye");
    expect(member.predicate).toMatchObject({ kind: "measurement", operation: "gt", name: "iop", value: 25 });
    for (const [iop, total] of [[25, 0], [26, 1]]) {
      const evaluateCondition = (condition: Parameters<typeof evaluateMedicationCondition>[0]) => evaluateMedicationCondition(condition, { iop });
      expect(nextDueDoses(dosage, { ...query, evaluateCondition })).toEqual(total ? ["2026-12-04T08:00:00+00:00"] : []);
      expect(calculateTotalUnits({ ...query, dosage, evaluateCondition, durationValue: 1, durationUnit: "d" }).totalUnits).toBe(total);
    }
    expect(course.instruction).toBe(source);
    expect(dosage).toEqual(before);
  }
});


describe("administration heads with typed timing complements after sentence connectors", () => {
  it.each([
    ["Take 1 tablet daily. Take with food.", "with meals", "พร้อมอาหาร"],
    ["Take 1 tablet daily. And take with food.", "with meals", "พร้อมอาหาร"],
    ["Take 1 tablet daily. Take after meals.", "after meals", "หลังอาหาร"],
    ["Take 1 tablet daily. Take at 08:00.", "8:00 am", "08:00"],
  ])("keeps the whole head-complement constituent in %s", (source, english, thai) => {
    const parsed = parsePublicSig(source);
    const query = { orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC",
      limit: 2, eventClock: { C: "08:00", PC: "08:00" } };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      const rows = course.stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(en).toContain(english);
      expect(en).not.toMatch(/\.\s*(?:And\s+)?Take\./iu);
      expect(th).toContain(thai);
      expect(th).not.toMatch(/\bTake\b/iu);
      expect(nextDueDoses(input, query)).toEqual(["2026-01-05T08:00:00+00:00", "2026-01-06T08:00:00+00:00"]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(input).toEqual(before);
    }
  });
  it("keeps three independent administered amounts with their own repeated timing qualifiers", () => {
    const source = "Take 1 tablet daily. Take with food. Take 2 tablets daily. Take at 18:00. Take 3 tablets daily. And take with food.";
    const parsed = parsePublicSig(source);
    const query = { orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC",
      eventClock: { C: "08:00" } };
    for (const input of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
      structuredClone(parsed.fhirNext)]) {
      const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => row.amounts[0].quantity?.value)).toEqual([1, 2, 3]);
      expect(rows.every(row => row.schedule?.recurrence?.frequency === 1)).toBe(true);
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text.match(/with meals/giu)).toHaveLength(2);
      expect(text).toMatch(/2 tablets[^.]*6:00 pm/iu);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 12, unit: "tab" });
    }
  });
  it.each([
    ["Take 1 tablet daily. Take with water.", "with water", "น้ำ"],
    ["Take 1 tablet daily. Do not crush.", "Do not crush", "ห้ามบด"],
    ["Take 1 tablet daily. Do not take with food.", "not take", "ห้าม"],
  ])("retains an independent instruction in %s", (source, english, thai) => {
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(english);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(thai);
      expect(course.stages[0].administrations[0].schedule?.recurrence?.anchors).toBeUndefined();
      expect(course.instruction).toBe(source);
      expect(input).toEqual(before);
    }
  });
});

describe("typed administration boundaries in guarded and modal clauses", () => {
  const query = { from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC", limit: 1 };
  it.each([["at bedtime", "22:00:00"], ["at 08:00", "08:00:00"]])(
    "keeps a dose-less consequent outside an approval predicate: %s", (timing, clock) => {
      const source = `Only if the prescriber approves take ${timing}`, parsed = parsePublicSig(source);
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const before = structuredClone(input), course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
        expect(member.predicate).toMatchObject({ kind: "text", text: "the prescriber approves" });
        expect(member.amounts).toBeUndefined();
        for (const approved of [true, false]) {
          const evaluateCondition = () => approved;
          expect(nextDueDoses(input, { ...query, evaluateCondition }))
            .toEqual(approved ? [`2026-01-05T${clock}+00:00`] : []);
        }
        expect(course.instruction).toBe(source);
        expect(input).toEqual(before);
      }
    }
  );
  it.each(["the 2.50 mL dose", "any 2.50 mL dose", "08:00 dose", "the 08.00 dose", "the 8 am dose", "the 8.00 am dose"])(
    "binds a withholding target by its typed quantity or clock: %s", target => {
      const source = `Take 2.5 mL at 08:00 and 5 mL at 20:00 daily. If dizzy, skip ${target}.`;
      const parsed = parsePublicSig(source);
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const before = structuredClone(input), course = importCanonicalCourse(input), members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(2);
        expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 2.5, unit: "mL" });
        expect(members[0].predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "dizzy" } });
        expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
        expect(members[1].predicate).toBeUndefined();
        for (const [dizzy, total] of [[false, 7.5], [true, 5]] as const) {
          const evaluateCondition = (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { dizzy });
          const options = { ...query, limit: 2, evaluateCondition };
          expect(nextDueDoses(input, options).filter(at => at.startsWith("2026-01-05"))).toEqual(dizzy
            ? ["2026-01-05T20:00:00+00:00"]
            : ["2026-01-05T08:00:00+00:00", "2026-01-05T20:00:00+00:00"]);
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }))
            .toMatchObject({ totalUnits: total, unit: "mL" });
        }
        expect(course.instruction).toBe(source);
        expect(input).toEqual(before);
      }
    }
  );
  it.each(["may", "can", "might", "could"])("keeps the primary %s modality without duplicating it as advice", modality => {
    const source = `You ${modality} take 1 tablet every 8 hours as needed for pain`, parsed = parsePublicSig(source);
    const primary = parsed.meta.canonical.clauses[0];
    expect(primary.instructionGraph?.actions.some(action => action.modality === modality)).toBe(true);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ period: 8, periodUnit: "h" });
      expect(member.asNeeded).toBe(true);
      expect(member.additionalInstructions ?? []).toEqual([]);
      expect(course.instruction).toBe(source);
      expect(input).toEqual(before);
    }
  });
});


describe("selective withholding of equal doses by authored clocks", () => {
  it.each(["08.00", "08:00", "8 am", "8.00am"])("retains the other daily dose when withholding %s", clock => {
    const source = `Take 1 tablet at 08:00 and 20:00 daily. If dizzy, skip the ${clock} dose.`;
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      for (const dizzy of [false, true]) {
        const evaluateCondition = (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { dizzy });
        const options = { from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC", limit: 2, evaluateCondition };
        expect(nextDueDoses(input, options).filter(at => at.startsWith("2026-01-05"))).toEqual(dizzy
          ? ["2026-01-05T20:00:00+00:00"]
          : ["2026-01-05T08:00:00+00:00", "2026-01-05T20:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }))
          .toMatchObject({ totalUnits: dizzy ? 1 : 2, unit: "tab" });
      }
      expect(course.instruction).toBe(source);
      expect(input).toEqual(before);
    }
  });
});


describe("reviewed fronted guard coordination", () => {
  const origin = "2026-01-05T00:00:00Z";
  const forms = (parsed: ReturnType<typeof parsePublicSig>) => [
    parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)
  ];
  it.each(["Only if BP > 100", "If BP > 100", "Unless BP < 100"].flatMap(marker =>
    [2, 3].map(count => ({ marker, count }))))
  ("scopes $marker over $count coordinated dose-clock daughters", ({ marker, count }) => {
    const clocks = ["08:00", "20:00", "22:00"].slice(0, count);
    const source = marker + ", take 1 tablet at 08:00 and 2 tablets at 20:00" +
      (count === 3 ? " and 3 tablets at 22:00" : "") + " daily";
    const parsed = parsePublicSig(source);
    const predicate = marker.startsWith("Unless")
      ? { kind: "not", condition: { kind: "measurement", name: "bp", operation: "lt", value: 100 } }
      : { kind: "measurement", name: "bp", operation: "gt", value: 100 };
    for (const input of forms(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual(count === 2 ? [1, 2] : [1, 2, 3]);
      expect(members.map(member => member.schedule?.recurrence?.clocks?.[0]?.slice(0, 5))).toEqual(clocks);
      for (const member of members) expect(member.predicate).toMatchObject(predicate);
      for (const bp of [101, 99]) {
        const options = { from: origin, orderedAt: origin, timeZone: "UTC", limit: count,
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { bp }) };
        expect(nextDueDoses(input, options).map(value => new Date(value).toISOString()))
          .toEqual(bp === 101 ? clocks.map(clock => "2026-01-05T" + clock + ":00.000Z") : []);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }).totalUnits)
          .toBe(bp === 101 ? count === 2 ? 3 : 6 : 0);
      }
      expect(input).toStrictEqual(before);
    }
  });
  it("retains the guard with terminal advice but stops at an independent medication sentence", () => {
    for (const suffix of ["; take the tablets with water", ", take the tablets with water", "; take 3 tablets at 22:00 daily"]) {
      const parsed = parsePublicSig("Only if BP > 100, take 1 tablet at 08:00 and 2 tablets at 20:00 daily" + suffix);
      const independent = suffix.includes("3 tablets");
      for (const input of forms(parsed)) {
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(independent ? 3 : 2);
        for (const member of members.slice(0, 2)) expect(member.predicate)
          .toMatchObject({ kind: "measurement", name: "bp", operation: "gt", value: 100 });
        if (independent) expect(members[2].predicate).toBeUndefined();
        else expect(members.flatMap(member => member.additionalInstructions ?? []).some(item => /water/i.test(item.text ?? ""))).toBe(true);
        const options = { from: origin, orderedAt: origin, timeZone: "UTC", limit: 1,
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) => evaluateMedicationCondition(condition, { bp: 99 }) };
        expect(nextDueDoses(input, options).map(value => new Date(value).toISOString()))
          .toEqual(independent ? ["2026-01-05T22:00:00.000Z"] : []);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }).totalUnits)
          .toBe(independent ? 3 : 0);
      }
    }
  });
});


describe("reviewed medication nominal advice attachment", () => {
  it.each([
    { unit: "tablet", plural: "tablets", expected: "tab", manner: "with water" },
    { unit: "capsule", plural: "capsules", expected: "cap", manner: "with water" },
    { unit: "tablet", plural: "tablets", expected: "tab", manner: "with food" },
    { unit: "capsule", plural: "capsules", expected: "cap", manner: "with food" },
    { unit: "tablet", plural: "tablets", expected: "tab", manner: "whole" },
    { unit: "tablet", plural: "tablets", expected: "tab", manner: "with 250 mL water", expectedAdvice: "water" }
  ])("attaches an undosed $plural nominal $manner to its coordinated administrations", ({ unit, plural, expected, manner, expectedAdvice }) => {
    const source = `Take 1 ${unit} at 08:00 and 2 ${plural} at 20:00 daily, take the ${plural} ${manner}`;
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const course = importCanonicalCourse(input), members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual([1, 2]);
      expect(members.map(member => member.schedule?.recurrence?.clocks?.[0]?.slice(0, 5))).toEqual(["08:00", "20:00"]);
      expect(members.flatMap(member => member.additionalInstructions ?? []).some(item => item.text?.toLowerCase().includes(expectedAdvice ?? manner))).toBe(true);
      expect(calculateTotalUnits({ dosage: input, from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z",
        timeZone: "UTC", durationValue: 1, durationUnit: "d" })).toMatchObject({ totalUnits: 3, unit: expected });
      expect(course.instruction).toBe(source);
    }
  });
  it("retains quantified and referenced same-medication third administrations", () => {
    // A new named medication is outside this single-medication boundary contract.
    for (const suffix of ["take 3 tablets at 22:00 daily", "take the tablets at 22:00 daily"]) {
      const parsed = parsePublicSig("Take 1 tablet at 08:00 and 2 tablets at 20:00 daily, " + suffix);
      expect(parsed.meta.canonical.clauses).toHaveLength(3);
      if (suffix.startsWith("take 3")) expect(parsed.meta.canonical.clauses[2].dose).toMatchObject({ value: 3, unit: "tab" });
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(rows.map(row => row.schedule?.recurrence?.clocks?.[0]?.slice(0, 5))).toEqual(["08:00", "20:00", "22:00"]);
        expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2, suffix.startsWith("take 3") ? 3 : undefined]);
      }
      expect(parsed.meta.canonical.course!.instruction).toContain(suffix);
    }
  });
});


describe("reviewed fronted guard opposing scopes", () => {
  it('retains otherwise source ownership while sharing only the fronted predicate', () => {
    const source =
      "Only if SBP > 160, swallow 1 tab BID, otherwise hold then call clinic";
    const rightSource = "2 tablets at 20:00 daily";
    const joinedSource = source + " and " + rightSource;
    const { parsed, sign, plan, states } = observeSelectedRegimen(joinedSource);
    const parsedBefore = structuredClone(parsed);
    const donorState = states[0];
    const rightStart = source.length + " and ".length;
    const recipientIndex = plan.segments.findIndex(segment =>
      segment.start <= rightStart && rightStart < segment.end && segment.end === joinedSource.length);
    expect(recipientIndex).toBeGreaterThan(0);
    const clinical = donorState.primaryClause.clinicalAdjuncts!;
    const predicate = structuredClone(clinical.condition);
    const evidence = clinical.evidence!.find(item => item.clinicalKind === "condition")!;
    const originalSpans = structuredClone(evidence.spans);
    const predicateText = "Only if SBP > 160";

    expect(predicate).toMatchObject({
      kind: "measurement", name: "sbp", operation: "gt", value: 160
    });
    expect(originalSpans[0]).toMatchObject({
      start: 0, end: predicateText.length, text: predicateText
    });
    expect(originalSpans.every(span => span.start >= 0 && span.end <= predicateText.length &&
      joinedSource.slice(span.start, span.end) === span.text)).toBe(true);

    // OTHERWISE owns its connector and governed tail; it is not predicate evidence.
    const otherwiseStart = source.indexOf("otherwise");
    const alternatives = selectedUtteranceSourceMembers(sign)!.flatMap(member =>
      member.synsem.valence.instructionConditionAntecedents ?? []).filter(condition =>
      condition.alternative && condition.sourceStart === otherwiseStart);
    expect(alternatives.length).toBeGreaterThan(0);
    expect(alternatives.every(condition =>
      joinedSource.slice(condition.sourceStart, condition.sourceEnd) === "otherwise")).toBe(true);
    const tailStart = Math.min(...alternatives.map(condition => condition.targetStart));
    const tailEnd = Math.max(...alternatives.map(condition => condition.targetEnd));
    expect(joinedSource.slice(tailStart, tailEnd)).toBe("hold then call clinic");
    expect(tailEnd).toBe(source.length);
    expect(parsed.meta.canonical.course!.instruction).toBe(joinedSource);

    const recipient = states[recipientIndex].primaryClause;
    expect(recipient.clinicalAdjuncts?.condition).toEqual(predicate);
    expect(recipient.clinicalAdjuncts?.localRanges).toBeUndefined();
    expect(recipient.dose).toMatchObject({ value: 2, unit: "tab" });
    expect(recipient.schedule?.timeOfDay).toEqual(["20:00:00"]);
    const inherited = recipient.clinicalAdjuncts!.evidence!.find(item =>
      item.clinicalKind === "condition" && item.rule === evidence.rule
    )!;
    expect(inherited.spans.map(span => span.text))
      .toEqual(originalSpans.map(span => span.text));
    // Selected projection already uses full-source coordinates.
    expect(inherited.spans).toEqual(originalSpans);

    // Rebase one actual projected clause once; aliased evidence must shift only once.
    const rebased = structuredClone(recipient);
    const offset = plan.segments[recipientIndex].start;
    shiftCanonicalSigClauses([rebased], offset, new WeakSet<object>());
    const shifted = rebased.clinicalAdjuncts!.evidence!.find(item =>
      item.clinicalKind === "condition" && item.rule === evidence.rule
    )!;
    expect(shifted.clinicalKind).toBe("condition");
    expect(shifted.spans).toEqual(originalSpans.map(span => ({ ...span,
      start: span.start + offset, end: span.end + offset })));
    expect(shifted.spans.every(span =>
      joinedSource.slice(span.start - offset, span.end - offset) === span.text)).toBe(true);
    expect(rebased.rawText).toBe(recipient.rawText);
    expect(evidence.spans).toEqual(originalSpans); // donor was not rebased or mutated
    expect(inherited.spans).toEqual(originalSpans);
    expect(parsed).toEqual(parsedBefore);
  });
  it('keeps a middle daughter local condition out of the next daughter', () => {
    const source = "Only if BP > 100, Take 1 tablet at 08:00 daily and " +
      "2 tablets at 20:00 daily only if HR > 60 and 3 tablets at 22:00 daily";
    const { clauses } = observeSelectedRegimen(source);
    const outer = { kind: "measurement", name: "bp", operation: "gt", value: 100, text: "BP > 100" };
    const middle = { kind: "measurement", name: "hr", operation: "gt", value: 60, text: "HR > 60" };
    expect(clauses).toHaveLength(3);
    expect(clauses[0].clinicalAdjuncts?.condition).toEqual(outer);
    expect(clauses[1].clinicalAdjuncts?.condition).toEqual({ kind: "all", conditions: [middle, outer] });
    expect(clauses[2].clinicalAdjuncts?.condition).toEqual(outer);
    const local = "only if HR > 60", start = source.indexOf(local);
    expect(clauses[1].clinicalAdjuncts?.localRanges).toContainEqual({ start, end: start + local.length });
    expect(clauses[2].clinicalAdjuncts?.localRanges).toBeUndefined();
    expect(clauses.map(clause => clause.dose?.value)).toEqual([1, 2, 3]);
    expect(clauses.map(clause => clause.schedule?.timeOfDay))
      .toEqual([["08:00:00"], ["20:00:00"], ["22:00:00"]]);
    for (const [observations, expected] of [
      [{ bp: 101, hr: 50 }, [true, false, true]],
      [{ bp: 101, hr: 70 }, [true, true, true]],
      [{ bp: 99, hr: 70 }, [false, false, false]]
    ] as const) {
      expect(clauses.map(clause =>
        evaluateMedicationCondition(clause.clinicalAdjuncts!.condition!, observations)
      )).toEqual(expected);
    }
  });
  it('carries the original guard through event timing ellipsis', () => {
    const source = "Only if BP > 100, Inject 5 units 15 minutes before breakfast and " +
      "immediately after lunch and 30 minutes after dinner";
    const { clauses } = observeSelectedRegimen(source);
    const predicate = { kind: "measurement", name: "bp", operation: "gt", value: 100, text: "BP > 100" };
    expect(clauses).toHaveLength(3);
    expect(clauses.map(clause => clause.clinicalAdjuncts?.condition))
      .toEqual([predicate, predicate, predicate]);
    expect(clauses.map(clause => clause.dose?.value)).toEqual([5, 5, 5]);
    expect(clauses.map(clause => clause.schedule?.when)).toEqual([["ACM"], ["PCD"], ["PCV"]]);
    expect(clauses.map(clause => clause.schedule?.offset)).toEqual([15, 0, 30]);
    expect(clauses.map(clause => clause.schedule?.offsetMin)).toEqual([undefined, undefined, undefined]);
    expect(clauses.map(clause => clause.schedule?.offsetMax)).toEqual([undefined, undefined, undefined]);
    expect(clauses[1].clinicalAdjuncts?.localRanges).toBeUndefined();
    expect(clauses[2].clinicalAdjuncts?.localRanges).toBeUndefined();
  });
  it('does not use an exclusion span as proof of condition fronting', () => {
    const source = "Except Sunday, Take 1 tablet at 08:00 daily only if BP > 100 and 2 tablets at 20:00 daily";
    const { clauses } = observeSelectedRegimen(source);
    expect(clauses).toHaveLength(2);
    const [left, right] = clauses;
    expect(left.clinicalAdjuncts?.condition)
      .toEqual({ kind: "measurement", name: "bp", operation: "gt", value: 100, text: "BP > 100" });
    expect(left.clinicalAdjuncts?.excludedWeekdays).toEqual([FhirDayOfWeek.Sunday]);
    expect(right.clinicalAdjuncts?.condition).toBeUndefined();
    expect(right.clinicalAdjuncts?.excludedWeekdays).toBeUndefined();
    expect(right.dose).toMatchObject({ value: 2, unit: "tab" });
    expect(right.schedule?.timeOfDay).toEqual(["20:00:00"]);
  });
});


describe("review 89b execution timing: selected guarded administration", () => {
  it.each([
    "Only if SBP > 160 take at bedtime.",
    "Only if SBP > 160, take at bedtime.",
    "Only if SBP > 160: take at bedtime.",
    "Only if SBP > 160, you should take at bedtime."
  ])("retains the selected undosed timing in %s", text => {
    const parsed = parsePublicSig(text);
    for (const input of [parsed.meta.canonical.course, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toBeUndefined();
      expect(members[0].predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 160 });
      expect(members[0].schedule?.recurrence?.anchors).toEqual([EventTiming["Before Sleep"]]);
    }
    expect(parseMedicationGuard(text)?.condition).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 160 });
  });

  it.each([[";", ","], [";", ":"], [".", ","], [".", ":"]])(
    "keeps the %s / %s predicate local to the subsequent administration", (boundary, delimiter) => {
    const parsed = parsePublicSig(`Take 1 tablet every morning${boundary} only if SBP > 160${delimiter} take at bedtime.`);
    for (const input of [parsed.meta.canonical.course, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].predicate).toBeUndefined();
      expect(members[0].schedule?.recurrence?.anchors).toEqual([EventTiming.Morning]);
      expect(members[1].amounts).toBeUndefined();
      expect(members[1].predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 160 });
      expect(members[1].schedule?.recurrence?.anchors).toEqual([EventTiming["Before Sleep"]]);
    }
  });

  it("keeps a fronted guarded timing separate from the next unconditional dose", () => {
    const parsed = parsePublicSig("Only if SBP > 160, take at bedtime; take 1 tablet every morning.");
    for (const input of [parsed.meta.canonical.course, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members[0].amounts).toBeUndefined();
      expect(members[0].predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 160 });
      expect(members[0].schedule?.recurrence?.anchors).toEqual([EventTiming["Before Sleep"]]);
      expect(members[1].predicate).toBeUndefined();
      expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[1].schedule?.recurrence?.anchors).toEqual([EventTiming.Morning]);
    }
  });

  it("preserves the explicit-dose administration and its complete predicate", () => {
    const parsed = parsePublicSig("Only if SBP > 160, take 1 tablet at bedtime.");
    const member = parsed.meta.canonical.course.stages[0].administrations[0];
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(member.predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 160 });
    expect(member.schedule?.recurrence?.anchors).toEqual([EventTiming["Before Sleep"]]);
  });

  it("keeps a timed call-clinic consequent as advice instead of medication timing", () => {
    const parsed = parsePublicSig("Only if SBP > 160, call clinic at bedtime.");
    const member = parsed.meta.canonical.course.stages[0].administrations[0];
    expect(member.amounts).toBeUndefined();
    expect(member.predicate).toBeUndefined();
    expect(member.schedule).toBeUndefined();
    expect(formatSig(parsed.meta.canonical.course, "long", { locale: "en", realizationMode: "normalized" })).toContain("call clinic at bedtime");
  });
});


describe("review 89b followup timing: separated frequency daypart", () => {
  it.each(["1 to 2 times per night", "1 to 2 times a night", "1 to 2 times each night", "once or twice per night", "once or twice a night", "1-2x/night"])(
    "preserves the selected night unit in %s", cadence => {
    const parsed = parsePublicSig(`Take 1 tablet ${cadence}`);
    for (const input of [parsed.meta.canonical.course, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const native = importCanonicalCourse(input), member = native.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, frequencyMax: 2, period: 1, periodUnit: "d", anchors: [EventTiming.Night] });
      expect(member.schedule?.recurrence?.count).toBeUndefined();
      const projection = projectCanonicalCourse(native);
      for (const repeat of [projection.fhir[0].timing?.repeat, projection.fhirNext.step![0].component[0].timing?.repeat]) {
        expect(repeat).toMatchObject({ frequency: 1, frequencyMax: 2, period: 1, periodUnit: FhirPeriodUnit.Day, when: [EventTiming.Night] });
      }
    }
  });
  it.each(["1 to 2 times per day", "once or twice per day"])("keeps %s free of a fabricated daypart", cadence => {
    const parsed = parsePublicSig(`Take 1 tablet ${cadence}`);
    expect(parsed.meta.canonical.course.stages[0].administrations[0].schedule?.recurrence)
      .toMatchObject({ frequency: 1, frequencyMax: 2, period: 1, periodUnit: "d" });
    expect(parsed.fhir[0].timing?.repeat?.when).toBeUndefined();
  });
});


describe("review65 runtime: nearest guarded alternative and detected providers", () => {
  it.each([
    { earlier: true, fronted: false, compound: false },
    { earlier: false, fronted: false, compound: false },
    { earlier: true, fronted: true, compound: false },
    { earlier: true, fronted: false, compound: true }
  ])("keeps an alternative with its own guarded administration: %j", ({ earlier, fronted, compound }) => {
    const condition = `systolic BP > 100${compound ? " and heart rate > 60" : ""}`;
    const source = `${earlier ? "Take 1 tablet in the morning only if systolic BP > 120; " : ""}${fronted
      ? `only if ${condition}, take 2 tablets at bedtime` : `take 2 tablets at bedtime only if ${condition}`}; otherwise take 1 tablet at bedtime`;
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = structuredClone(input), members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(earlier ? 3 : 2);
      const selected = members[earlier ? 1 : 0], alternative = members[earlier ? 2 : 1];
      expect(selected.amounts?.[0].quantity?.value).toBe(2);
      expect(selected.schedule?.recurrence?.anchors).toEqual([EventTiming["Before Sleep"]]);
      expect(alternative.amounts?.[0].quantity?.value).toBe(1);
      expect(alternative.predicate).toEqual({ kind: "not", condition: selected.predicate });
      expect(selected.predicate?.kind).toBe(compound ? "all" : "measurement");
      for (const [bp, hr] of [[90, 70], [110, 70], [130, 70], [110, 50]]) {
        const observations = { "systolic bp": bp, sbp: bp, "heart rate": hr, hr };
        const eligible = bp > 100 && (!compound || hr > 60);
        expect(evaluateMedicationCondition(selected.predicate!, observations)).toBe(eligible);
        expect(evaluateMedicationCondition(alternative.predicate!, observations)).toBe(!eligible);
        if (earlier) expect(evaluateMedicationCondition(members[0].predicate!, observations)).toBe(bp > 120);
      }
      expect(input).toEqual(before);
    }
  });
  it("uses the detected provider for a separate dose-less guarded administration", () => {
    const base = getAdviceLocaleAdapter("en"), features = base.medicationConditions!;
    const locale = "zx";
    registerAdviceLocaleAdapter({ ...base, locale, medicationConditions: { ...features,
      guardLead: /\bguardwhen\b/iu, tokenCue: /^guardwhen$/iu, sourceCue: /\bguardwhen\b/iu,
      boundaries: { ...features.boundaries, frontedLead: /^\s*guardwhen\b/iu } } });
    registerMedicationLocaleDetector({ locale, priority: 1000, test: input => /\bguardwhen\b/iu.test(input) });
    try {
      const source = "Take 1 tablet in the morning; guardwhen systolic BP > 100, take at bedtime";
      for (const options of [undefined, { locale }]) {
        const parsed = parsePublicSig(source, options);
        expect(parsed.meta.canonical.clauses).toHaveLength(2);
        for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
          const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
          expect(members).toHaveLength(2);
          expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
          expect(members[0].predicate).toBeUndefined();
          expect(members[1].amounts).toBeUndefined();
          expect(members[1].schedule?.recurrence?.anchors).toEqual([EventTiming["Before Sleep"]]);
          expect(members[1].predicate).toMatchObject({ kind: "measurement", operation: "gt", value: 100 });
        }
      }
      const stock = parsePublicSig("Take 1 tablet in the morning; only if systolic BP > 100, take at bedtime");
      expect(stock.meta.canonical.course!.stages[0].administrations).toHaveLength(2);
      expect(stock.meta.canonical.course!.stages[0].administrations[1].predicate)
        .toMatchObject({ kind: "measurement", operation: "gt", value: 100 });
    } finally { registerMedicationLocaleDetector({ locale, test: () => false }); }
  });
});


describe("compound advice antecedent ownership", () => {
  const query = { orderedAt: "2026-01-05T09:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC" };
  const due = ["2026-01-05T09:00:00+00:00", "2026-01-06T09:00:00+00:00"];
  const cases = [
    { label: "AND", prefix: "Take 1 tablet daily.", guard: "If rash occurs and if swelling develops", target: "stop use", unit: "tab" },
    { label: "OR", prefix: "Take 1 tablet daily.", guard: "If rash occurs or if swelling develops", target: "stop use", unit: "tab" },
    { label: "semicolon", prefix: "Take 1 tablet daily;", guard: "if rash occurs and if swelling develops", target: "stop use", unit: "tab" },
    { label: "three markers", prefix: "Take 1 tablet daily.", guard: "If rash occurs and if swelling develops and if itching persists", target: "stop use", unit: "tab" },
    { label: "communication", prefix: "Take 1 tablet daily.", guard: "If nausea persists and if vomiting occurs", target: "call doctor", unit: "tab" },
    { label: "topical", prefix: "Apply 1 g daily.", guard: "If irritation occurs and if redness develops", target: "stop use", unit: "g" }
  ];
  it.each(cases.flatMap(fixture => ["native", "r5", "r6"].map(form => ({ ...fixture, form }))))(
    "retains the standing daily course and whole $label antecedent in $form", fixture => {
      const source = `${fixture.prefix} ${fixture.guard}, ${fixture.target}`;
      const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
      const input = fixture.form === "native" ? parsed.meta.canonical.course!
        : JSON.parse(JSON.stringify(fixture.form === "r5" ? parsed.fhir : parsed.fhirNext));
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: fixture.unit });
      expect(members[0].predicate).toBeUndefined();
      let evaluations = 0;
      const options = { ...query, evaluateCondition: () => { evaluations++; return false; } };
      expect(nextDueDoses(input, { ...options, limit: 2 })).toEqual(due);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: fixture.unit, quantityKind: "scheduled" });
      expect(evaluations).toBe(0);
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(text).toContain(`${fixture.guard.toLowerCase()}, ${fixture.target}`);
      expect(text.split(fixture.guard.toLowerCase())).toHaveLength(2);
      const graph = members[0].syntax?.instructionGraph;
      expect(graph?.relations).toHaveLength(1);
      expect(graph?.relations?.[0]).toMatchObject({ kind: AdviceRelation.If, text: `${fixture.guard},` });
      expect(graph?.actions[graph.relations![0].toActionIndex].sourceText).toBe(fixture.target);
      const sign = parseClauseSign(source), scopes = sign?.synsem.cont.scopedAdministrations;
      expect(sign?.synsem.nonlocal?.scopeRequirements ?? []).toEqual([]);
      expect(scopes).toHaveLength(1);
      expect(scopes?.[0].condition).toMatchObject({ relation: AdviceRelation.If,
        text: `${fixture.guard},`, fullText: `${fixture.guard}, ${fixture.target}` });
      const condition = scopes![0].condition;
      expect(source.slice(condition.sourceStart, condition.sourceEnd)).toBe(`${fixture.guard},`);
      expect(source.slice(condition.targetStart, condition.targetEnd)).toBe(fixture.target);
      expect(JSON.stringify(input)).toBe(before);
      expect(JSON.stringify(parsed)).toBe(saved);
    });

  it.each([
    { source: "Take 1 tablet daily. If rash occurs, stop use", advice: ["if rash occurs, stop use"] },
    { source: "Take 1 tablet daily. If rash occurs and swelling develops, stop use", advice: ["if rash occurs and swelling develops, stop use"] },
    { source: "Take 1 tablet daily. If rash occurs, stop use. If nausea occurs, call doctor", advice: ["if rash occurs, stop use", "if nausea occurs, call doctor"] },
    { source: "Take 1 tablet daily. Drink water", advice: ["drink water"] }
  ])("preserves independent or singly marked advice: $source", ({ source, advice }) => {
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(members[0].predicate).toBeUndefined();
      expect(nextDueDoses(input, { ...query, limit: 2, evaluateCondition: () => false })).toEqual(due);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab", quantityKind: "scheduled" });
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      for (const phrase of advice) expect(text.split(phrase)).toHaveLength(2);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("retains disjoint antecedents for the same target as separate scope requirements", () => {
    const source = "Take 1 tablet daily. If rash occurs, stop use unless otherwise instructed";
    const selected = parseClauseSign(source, { locale: "en" });
    const conditions = (selected?.synsem.cont.scopedAdministrations ?? [])
      .map(scope => scope.condition).sort((left, right) => left.sourceStart - right.sourceStart);
    expect(conditions.map(condition => [condition.relation, condition.text])).toEqual([
      [AdviceRelation.If, "If rash occurs,"], [AdviceRelation.Unless, "unless otherwise instructed"]
    ]);
    expect(conditions.map(condition => condition.frames.map(frame => ({
      action: frame.predicate.lemma, source: source.slice(frame.span.start, frame.span.end)
    })))).toEqual([[{ action: "stop", source: "stop use" }], [{ action: "stop", source: "stop use" }]]);
    expect(conditions[0].frames[0]).toBe(conditions[1].frames[0]);
    expect(selected?.synsem.nonlocal?.scopeRequirements ?? []).toEqual([]);
    expect(selected?.synsem.cont.scopedAdministrations?.map(scope => scope.condition.relation).sort())
      .toEqual([AdviceRelation.If, AdviceRelation.Unless].sort());
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.predicate).toBeUndefined();
      const graph = member.syntax?.instructionGraph;
      const stopIndex = graph?.actions.findIndex(action => action.predicate.lemma === "stop") ?? -1;
      expect(stopIndex).toBeGreaterThanOrEqual(0);
      expect(graph?.actions.filter(action => action.predicate.lemma === "stop")).toHaveLength(1);
      expect(graph?.relations).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: AdviceRelation.If, text: "If rash occurs,", toActionIndex: stopIndex }),
        expect.objectContaining({ kind: AdviceRelation.Unless, text: "unless otherwise instructed", toActionIndex: stopIndex })
      ]));
      expect(graph?.sourceText).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([["and", "all"], ["or", "any"]] as const)(
    "keeps an actual clinical %s predicate on the primary administration", (connector, kind) => {
      const source = `Only if SBP > 160 ${connector} heart rate < 90, take 1 tablet daily for 2 days`;
      const parsed = parsePublicSig(source), predicate = { kind, conditions: [
        { kind: "measurement", name: "sbp", operation: "gt", value: 160 },
        { kind: "measurement", name: "heart rate", operation: "lt", value: 90 }
      ] };
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input), members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].predicate).toMatchObject(predicate);
        expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        const evaluateCondition = (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { sbp: 170, "heart rate": 100 });
        expect(nextDueDoses(input, { ...query, limit: 2, evaluateCondition })).toEqual(kind === "all" ? [] : due);
        expect(JSON.stringify(input)).toBe(before);
      }
    });
});


describe("coordinated conditional marker ownership", () => {
  const dose = "take 1 tablet daily for 2 days";
  const query = { orderedAt: "2027-01-01T09:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
  const dues = ["2027-01-01T09:00:00+00:00", "2027-01-02T09:00:00+00:00"];
  const profiles: Array<{ values: Record<string, number>; all: boolean | undefined; any: boolean | undefined }> = [
    { values: { sbp: 170, "heart rate": 80 }, all: true, any: true },
    { values: { sbp: 170, "heart rate": 100 }, all: false, any: true },
    { values: { sbp: 150, "heart rate": 80 }, all: false, any: true },
    { values: { sbp: 150, "heart rate": 100 }, all: false, any: false },
    { values: { sbp: 170 }, all: undefined, any: true },
    { values: { "heart rate": 100 }, all: false, any: undefined }
  ];
  const fronted = ["If", "Only if"].flatMap(lead => ["and", "or"].flatMap(connector => ["", "if "].map(repeated => {
    const guard = `${lead} SBP > 160 ${connector} ${repeated}heart rate < 90`;
    return { source: `${guard}, ${dose}`, guard, connector };
  })));
  const siblings = ["and", "or"].flatMap(connector => {
    const front = `If SBP > 160 ${connector} only if heart rate < 90`;
    const tail = `if SBP > 160 ${connector} if heart rate < 90`;
    return [{ source: `${front}, ${dose}`, guard: front, connector }, { source: `${dose} ${tail}`, guard: tail, connector }];
  });
  it.each([...fronted, ...siblings].flatMap(fixture => ["native", "r5", "r6"].map(form => ({ ...fixture, form }))))(
    "keeps measurement identity and three-valued truth in $form: $source", fixture => {
      const parsed = parsePublicSig(fixture.source), saved = JSON.stringify(parsed);
      const input = fixture.form === "native" ? parsed.meta.canonical.course!
        : JSON.parse(JSON.stringify(fixture.form === "r5" ? parsed.fhir : parsed.fhirNext));
      const before = JSON.stringify(input), members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      const kind = fixture.connector === "and" ? "all" : "any";
      expect(members[0].predicate).toMatchObject({ kind, conditions: [
        { kind: "measurement", name: "sbp", operation: "gt", value: 160 },
        { kind: "measurement", name: "heart rate", operation: "lt", value: 90 }
      ] });
      for (const profile of profiles) {
        const expected = profile[kind];
        expect(evaluateMedicationCondition(members[0].predicate!, profile.values)).toBe(expected);
        expect(nextDueDoses(input, { ...query, evaluateCondition: condition => evaluateMedicationCondition(condition, profile.values) }))
          .toEqual(expected === true ? dues : []);
      }
      if (fixture.form === "native") {
        const guard = parseMedicationGuard(fixture.source)!;
        expect(guard.text).toBe(fixture.guard);
        expect(fixture.source.slice(guard.start, guard.end)).toBe(fixture.guard);
        expect(guard.sign.tokens.map(token => [token.sourceStart, token.sourceEnd])).toEqual(tokenize(fixture.source)
          .filter(token => token.sourceStart >= guard.start && token.sourceEnd <= guard.end)
          .map(token => [token.sourceStart, token.sourceEnd]));
        expect(validateFeatureStructure(guard.sign.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
      }
      expect(parsed.input).toBe(fixture.source);
      expect(parsed.fhirNext.renderedInstruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
      expect(JSON.stringify(parsed)).toBe(saved);
    }
  );

  it("uses registered conditional marker recognition at the coordinated boundary", () => {
    const base = getAdviceLocaleAdapter("en"), features = base.medicationConditions!, locale = "qz";
    registerAdviceLocaleAdapter({ ...base, locale, medicationConditions: { ...features,
      guardLead: /\bguardwhen\b/iu, tokenCue: /^guardwhen$/iu, sourceCue: /\bguardwhen\b/iu,
      boundaries: { ...features.boundaries, frontedLead: /^\s*guardwhen\b/iu } } });
    const source = `guardwhen SBP > 160 and guardwhen heart rate < 90, ${dose}`;
    const options = { locale }, savedOptions = JSON.stringify(options), parsed = parsePublicSig(source, options);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.predicate).toMatchObject({ kind: "all", conditions: [
        { kind: "measurement", name: "sbp", operation: "gt", value: 160 },
        { kind: "measurement", name: "heart rate", operation: "lt", value: 90 }
      ] });
      expect(nextDueDoses(input, { ...query, evaluateCondition: condition => evaluateMedicationCondition(condition, { sbp: 170, "heart rate": 80 }) }))
        .toEqual(dues);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(options)).toBe(savedOptions);
  });

  it("preserves a marker-shaped word inside an authored measurement name", () => {
    const parsed = parsePublicSig(`If SBP > 160 and serum IF level > 5, ${dose}`);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.predicate).toMatchObject({ kind: "all", conditions: [
        { name: "sbp", operation: "gt", value: 160 }, { name: "serum if level", operation: "gt", value: 5 }
      ] });
      expect(nextDueDoses(input, { ...query, evaluateCondition: condition => evaluateMedicationCondition(condition, { sbp: 170, "serum if level": 6 }) }))
        .toEqual(dues);
    }
  });

  it("keeps a coordinated explicit marker outside its negated predicate", () => {
    const source = `Only if SBP > 160 and only if not fasting, ${dose}`, parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.predicate).toMatchObject({ kind: "all", conditions: [
        { kind: "measurement", name: "sbp", operation: "gt", value: 160 },
        { kind: "not", condition: { kind: "state", name: "fasting", expected: true } }
      ] });
      for (const [fasting, expected] of [[true, false], [false, true], [undefined, undefined]] as const) {
        const observations = { sbp: 170, ...(fasting === undefined ? {} : { fasting }) };
        expect(evaluateMedicationCondition(member.predicate!, observations)).toBe(expected);
        expect(nextDueDoses(input, { ...query, evaluateCondition: condition => evaluateMedicationCondition(condition, observations) }))
          .toEqual(expected === true ? dues : []);
      }
    }
  });

  it("keeps each guarded administration's selected meal or bedtime anchor", () => {
    const source = "If systolic BP exceeds 160 mmHg, take 1 tablet PO with food; " +
      "if pulse is below 60 bpm, take 2 tablets PO at bedtime";
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0].quantity)).toMatchObject([
        { value: 1, unit: "tab" }, { value: 2, unit: "tab" }
      ]);
      expect(members.map(member => member.predicate)).toMatchObject([
        { kind: "measurement", name: "sbp", operation: "gt", value: 160, unit: "mmHg" },
        { kind: "measurement", name: "pulse", operation: "lt", value: 60, unit: "bpm" }
      ]);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["C"], ["HS"]]);
      expect(members.map(member => member.route?.coding?.[0].code)).toEqual(["26643006", "26643006"]);
    }
  });

  it("keeps separate guarded administrations independent", () => {
    const source = `If SBP > 160, ${dose}; if heart rate < 90, take 2 tablets daily for 2 days`;
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members[0].predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 160 });
      expect(members[1].predicate).toMatchObject({ kind: "measurement", name: "heart rate", operation: "lt", value: 90 });
      expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual([1, 2]);
      expect(members.map(member => evaluateMedicationCondition(member.predicate!, { sbp: 170, "heart rate": 100 }))).toEqual([true, false]);
      expect(members.map(member => evaluateMedicationCondition(member.predicate!, { sbp: 150, "heart rate": 80 }))).toEqual([false, true]);
    }
  });
});

describe("independent coordinated guard ownership", () => {
  const forms = ["native", "r5", "r6"] as const;
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
  const fixtures = [" and ", "; ", ". "].flatMap(join => [false, true].map(fallback => ({ join, fallback, period: "" })));
  fixtures.push({ join: " and ", fallback: true, period: "." });
  it.each(fixtures.flatMap(fixture => forms.map(form => ({ ...fixture, form }))))(
    "retains independent doses and the nearest alternative in $form: $join / $fallback / $period",
    ({ join, fallback, period, form }) => {
      const source = `Take 1 tablet at 08:00 only if SBP > 160${join}take 2 tablets at 20:00 only if SBP > 180${fallback ? ", otherwise take 1 tablet at 20:00" : ""}${period}`;
      const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
      const input = form === "native" ? parsed.meta.canonical.course! : JSON.parse(JSON.stringify(form === "r5" ? parsed.fhir : parsed.fhirNext));
      const before = JSON.stringify(input), members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(fallback ? 3 : 2);
      expect(members.map(member => member.amounts?.[0].quantity)).toMatchObject((fallback ? [1, 2, 1] : [1, 2]).map(value => ({ value, unit: "tab" })));
      expect(members.map(member => member.schedule?.recurrence?.clocks)).toEqual(fallback ? [["08:00:00"], ["20:00:00"], ["20:00:00"]] : [["08:00:00"], ["20:00:00"]]);
      expect(members[0].predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 160, text: "SBP > 160" });
      expect(members[1].predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 180, text: "SBP > 180" });
      if (fallback) {
        expect(members[0].choice).toBeUndefined();
        expect(members[2].predicate).toEqual({ kind: "not", condition: members[1].predicate });
        expect(members[2].choice?.groupId).toBe(members[1].choice?.groupId);
        expect(members[2].choice?.branchId).not.toBe(members[1].choice?.branchId);
        expect(() => nextDueDoses(input, query)).toThrow(/alternativeChoices/);
      }
      for (const sbp of [150, 170, 190, undefined]) {
        const observations = sbp === undefined ? {} : { sbp };
        const truth: Array<boolean | undefined> = sbp === undefined ? [undefined, undefined] : [sbp > 160, sbp > 180];
        if (fallback) truth.push(sbp === undefined ? undefined : sbp <= 180);
        expect(members.map(member => evaluateMedicationCondition(member.predicate!, observations))).toEqual(truth);
        const choice = fallback ? members[sbp !== undefined && sbp > 180 ? 1 : 2].choice! : undefined;
        const expected = sbp === undefined || !fallback && sbp <= 160 ? []
          : sbp > 160 && (fallback || sbp > 180) ? ["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"]
          : fallback ? ["2027-01-01T20:00:00+00:00", "2027-01-02T20:00:00+00:00"]
          : ["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"];
        expect(nextDueDoses(input, { ...query, ...(choice ? { alternativeChoices: { [choice.groupId]: choice.branchId } } : {}),
          evaluateCondition: condition => evaluateMedicationCondition(condition, observations) })).toEqual(expected);
      }
      if (form === "native") {
        const guards = parseMedicationGuards(source);
        expect(guards).toHaveLength(2);
        expect(guards.map(guard => guard.text.trim())).toEqual(["only if SBP > 160", "only if SBP > 180"]);
        expect(guards[0].alternative).toBeUndefined();
        expect(Boolean(guards[1].alternative)).toBe(fallback);
        for (const guard of guards) {
          expect(source.slice(guard.start, guard.end)).toBe(guard.text);
          expect(guard.sign.tokens.map(token => [token.sourceStart, token.sourceEnd])).toEqual(tokenize(source)
            .filter(token => token.sourceStart >= guard.start && token.sourceEnd <= guard.end).map(token => [token.sourceStart, token.sourceEnd]));
          expect(validateFeatureStructure(guard.sign.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
        }
      }
      expect(parsed.input).toBe(source);
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
      expect(JSON.stringify(parsed)).toBe(saved);
    }
  );
  it.each(["and", "or"])("keeps %s inside one predicate without a second administration", connector => {
    const source = `Take 1 tablet at 08:00 only if SBP > 160 ${connector} only if heart rate < 90`;
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].predicate).toMatchObject({ kind: connector === "and" ? "all" : "any", conditions: [
        { kind: "measurement", name: "sbp", operation: "gt", value: 160 },
        { kind: "measurement", name: "heart rate", operation: "lt", value: 90 }
      ] });
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
    }
  });
});

describe("strict comparative guard vocabulary", () => {
  const fixtures = [
    { words: "more than", operation: "gt", fronted: false }, { words: "more than", operation: "gt", fronted: true },
    { words: "greater than", operation: "gt", fronted: false }, { words: "no more than", operation: "le", fronted: false },
    { words: "not more than", operation: "le", fronted: false }, { words: "at most", operation: "le", fronted: false },
    { words: "more than", operation: "gt", fronted: false, measurement: "systolic BP" },
    { words: "more than", operation: "gt", fronted: false, measurement: "diastolic BP",
      name: "dbp", fullName: "diastolic blood pressure", abbreviated: "diastolic bp" }
  ].map(fixture => ({ measurement: "systolic blood pressure", name: "sbp",
    fullName: "systolic blood pressure", abbreviated: "systolic bp", ...fixture }));
  const query = { orderedAt: "2027-01-01T09:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 3 };
  const dues = ["2027-01-01T09:00:00+00:00", "2027-01-02T09:00:00+00:00"];
  it.each(fixtures.flatMap(fixture => ["native", "r5", "r6"].map(form => ({ ...fixture, form }))))(
    "preserves threshold equality for $words in $form / fronted=$fronted / $measurement", ({ words, operation, fronted, form, measurement, name, fullName, abbreviated }) => {
      const condition = `${measurement} is ${words} 100 mmHg`, dose = "take 1 tablet daily for 2 days";
      const source = fronted ? `If ${condition}, ${dose}` : `${dose} only if ${condition}`;
      const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
      const input = form === "native" ? parsed.meta.canonical.course! : JSON.parse(JSON.stringify(form === "r5" ? parsed.fhir : parsed.fhirNext));
      const before = JSON.stringify(input), members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.predicate).toEqual({ kind: "measurement", name, operation, value: 100, unit: "mmHg", text: condition });
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", courseLength: { value: 2 } });
      expect(member.schedule?.recurrence?.courseLength?.code ?? member.schedule?.recurrence?.courseLength?.unit).toBe("d");
      for (const value of [99, 100, 101, undefined]) {
        const supplied = value === undefined ? [{}] : [{ [name]: value }, { [fullName]: value }, { [abbreviated]: value }];
        const expected = value === undefined ? undefined : operation === "gt" ? value > 100 : value <= 100;
        for (const observations of supplied) {
          expect(evaluateMedicationCondition(member.predicate!, observations)).toBe(expected);
          expect(nextDueDoses(input, { ...query, evaluateCondition: predicate => evaluateMedicationCondition(predicate, observations) })).toEqual(expected ? dues : []);
        }
      }
      if (words === "more than" && !fronted) {
        for (const value of [99, 101]) {
          const aliasValue = value === 99 ? 101 : 99;
          const observations = { [fullName]: aliasValue, [abbreviated]: aliasValue, [name]: value };
          expect(evaluateMedicationCondition(member.predicate!, observations)).toBe(value > 100);
          expect(nextDueDoses(input, { ...query, evaluateCondition: predicate => evaluateMedicationCondition(predicate, observations) }))
            .toEqual(value > 100 ? dues : []);
        }
      }
      if (measurement.endsWith("BP")) expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain(`${name.toUpperCase()} > 100`);
      const guard = parseMedicationGuard(source)!;
      expect(source.slice(guard.start, guard.end).trim()).toBe(fronted ? `If ${condition}` : `only if ${condition}`);
      expect(parsed.input).toBe(source);
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
      expect(JSON.stringify(parsed)).toBe(saved);
    }
  );
});

describe("selected provider circumstantial guard admission", () => {
  const query = { orderedAt: "2027-01-01T09:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 3 };
  const dues = ["2027-01-01T09:00:00+00:00", "2027-01-02T09:00:00+00:00"];
  it.each(["stock", "token-cue", "circumstantial-cue"].flatMap(provider => ["native", "r5", "r6"].map(form => ({ provider, form }))))(
    "attaches withholding from the $provider provider in $form", ({ provider, form }) => {
      const custom = provider !== "stock", locale = custom ? provider === "token-cue" ? "qv" : "qw" : "en";
      const base = getAdviceLocaleAdapter("en"), features = base.medicationConditions!;
      if (custom) registerAdviceLocaleAdapter({ ...base, locale, medicationConditions: { ...features,
        circumstantialGuard: /\bamid\s+days\s+with\s+/iu, sourceCue: /\b(?:amid|only\s+if|unless|if)\b/iu,
        ...(provider === "token-cue" ? { tokenCue: /^(?:amid|only|unless|if)$/iu } : { circumstantialCue: /^amid$/iu })
      } });
      const options = { locale }, savedOptions = JSON.stringify(options);
      const source = `Take 1 tablet daily for 2 days; ${custom ? "amid" : "on"} days with dizziness, skip this dose`;
      const parsed = parsePublicSig(source, options), saved = JSON.stringify(parsed);
      const input = form === "native" ? parsed.meta.canonical.course! : JSON.parse(JSON.stringify(form === "r5" ? parsed.fhir : parsed.fhirNext));
      const before = JSON.stringify(input), members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", courseLength: { value: 2 } });
      expect(members[0].schedule?.recurrence?.courseLength?.code ?? members[0].schedule?.recurrence?.courseLength?.unit).toBe("d");
      expect(members[0].predicate).toEqual({ kind: "not", condition: { kind: "state", name: "dizziness", expected: true, text: "dizziness",
        finding: { system: "http://snomed.info/sct", code: "404640003", display: "Dizziness" } } });
      for (const dizziness of [true, false, undefined]) {
        const observations = dizziness === undefined ? {} : { dizziness }, expected = dizziness === undefined ? undefined : !dizziness;
        expect(evaluateMedicationCondition(members[0].predicate!, observations)).toBe(expected);
        expect(nextDueDoses(input, { ...query, evaluateCondition: condition => evaluateMedicationCondition(condition, observations) })).toEqual(expected ? dues : []);
      }
      const guard = parseMedicationGuard(source, undefined, true, options)!;
      expect(source.slice(guard.start, guard.end)).toBe(guard.text);
      expect(guard.text).toBe(`${custom ? "amid" : "on"} days with dizziness`);
      expect(validateFeatureStructure(guard.sign.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
      expect(parsed.input).toBe(source);
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
      expect(JSON.stringify(parsed)).toBe(saved);
      expect(JSON.stringify(options)).toBe(savedOptions);
    }
  );
  it("keeps ordinary on and clock complements outside clinical guards", () => {
    const source = "Take 1 tablet on Monday at 08:00", parsed = parsePublicSig(source);
    expect(medicationConditionLexicalFeatures("en").tokenCue.test("on")).toBe(false);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].predicate).toBeUndefined();
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence).toMatchObject({ dayOfWeek: ["mon"], clocks: ["08:00:00"] });
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("repeated markers before independent guarded administrations", () => {
  const first = { kind: "measurement", name: "sbp", operation: "gt", value: 160 };
  const heart = { kind: "measurement", name: "heart rate", operation: "lt", value: 90 };
  const second = { kind: "measurement", name: "sbp", operation: "gt", value: 180 };
  const both = { kind: "all", conditions: [first, heart] };
  const fallback = { kind: "not", condition: second };
  const singleGuard = "only if SBP > 160", combinedGuard = singleGuard + " and only if heart rate < 90";
  const later = " and take 2 tablets at 20:00 only if SBP > 180, otherwise take 1 tablet at 20:00";
  const fixtures = [
    { name: "repeated Boolean marker", source: "Take 1 tablet at 08:00 " + combinedGuard,
      amounts: [1], clocks: [["08:00:00"]], predicates: [both], truths: [true], guards: [combinedGuard] },
    { name: "independent administration", source: "Take 1 tablet at 08:00 " + singleGuard + later,
      amounts: [1, 2, 1], clocks: [["08:00:00"], ["20:00:00"], ["20:00:00"]],
      predicates: [first, second, fallback], truths: [true, false, true], guards: [singleGuard, "only if SBP > 180"] },
    { name: "repeated marker and independent administration", source: "Take 1 tablet at 08:00 " + combinedGuard + later,
      amounts: [1, 2, 1], clocks: [["08:00:00"], ["20:00:00"], ["20:00:00"]],
      predicates: [both, second, fallback], truths: [true, false, true], guards: [combinedGuard, "only if SBP > 180"] }
  ];
  it.each(fixtures.flatMap(fixture => ["native", "r5", "r6"].map(form => ({ ...fixture, form }))))(
    "keeps $name in its own typed scope in $form", fixture => {
      const parsed = parsePublicSig(fixture.source), saved = JSON.stringify(parsed);
      const input = fixture.form === "native" ? parsed.meta.canonical.course!
        : JSON.parse(JSON.stringify(fixture.form === "r5" ? parsed.fhir : parsed.fhirNext));
      const before = JSON.stringify(input), native = importCanonicalCourse(input);
      const members = native.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(fixture.amounts.length);
      expect(members.map(member => member.amounts?.[0].quantity)).toMatchObject(fixture.amounts.map(value => ({ value, unit: "tab" })));
      expect(members.map(member => member.schedule?.recurrence?.clocks)).toEqual(fixture.clocks);
      expect(members.map(member => member.predicate)).toMatchObject(fixture.predicates);
      expect(members.map(member => evaluateMedicationCondition(member.predicate!, { sbp: 170, "heart rate": 80 }))).toEqual(fixture.truths);
      expect(members[0].choice).toBeUndefined();
      if (fixture.amounts.length > 1) {
        expect(members[1].choice?.groupId).toBeDefined();
        expect(members[1].choice?.groupId).toBe(members[2].choice?.groupId);
        expect(members[1].choice?.branchId).not.toBe(members[2].choice?.branchId);
      }
      if (fixture.form === "native") {
        const guards = parseMedicationGuards(fixture.source);
        expect(guards.map(guard => guard.text.trim())).toEqual(fixture.guards);
        expect(guards[0].alternative).toBeUndefined();
        if (guards.length > 1) expect(guards[1].alternative).toBeDefined();
        for (const guard of guards) {
          expect(fixture.source.slice(guard.start, guard.end)).toBe(guard.text);
          expect(guard.sign.tokens.map(token => [token.sourceStart, token.sourceEnd])).toEqual(tokenize(fixture.source)
            .filter(token => token.sourceStart >= guard.start && token.sourceEnd <= guard.end).map(token => [token.sourceStart, token.sourceEnd]));
          expect(validateFeatureStructure(guard.sign.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
        }
      }
      expect(native.instruction).toBe(fixture.source);
      expect(parsed.input).toBe(fixture.source);
      expect(parsed.fhirNext.renderedInstruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
      expect(JSON.stringify(parsed)).toBe(saved);
    }
  );
});


describe("guard discovery after a noncomposing marker", () => {
  const conditional = "Only if SBP > 100, take 2 tablets; otherwise take 1 tablet.";
  const condition = { kind: "measurement", name: "sbp", operation: "gt", value: 100, text: "SBP > 100" };
  const fallback = { kind: "not", condition };
  const cases = [
    { name: "PRN before independent guard", source: "Take 1 tablet if pain. " + conditional,
      amounts: [1, 2, 1], predicates: [undefined, condition, fallback], guarded: true, prn: true },
    { name: "independent guard alone", source: conditional,
      amounts: [2, 1], predicates: [condition, fallback], guarded: true, prn: false },
    { name: "PRN alone", source: "Take 1 tablet if pain.",
      amounts: [1], predicates: [undefined], guarded: false, prn: true }
  ];
  it.each(cases.flatMap(fixture => ["native", "r5", "r6"].map(form => ({ ...fixture, form }))))(
    "preserves $name through $form", fixture => {
      const parsed = parsePublicSig(fixture.source), saved = JSON.stringify(parsed);
      const input = fixture.form === "native" ? parsed.meta.canonical.course!
        : JSON.parse(JSON.stringify(fixture.form === "r5" ? parsed.fhir : parsed.fhirNext));
      const before = JSON.stringify(input), members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0].quantity)).toMatchObject(fixture.amounts.map(value => ({ value, unit: "tab" })));
      expect(members.map(member => member.predicate)).toEqual(fixture.predicates);
      if (fixture.prn) {
        expect(members[0].asNeeded).toBe(true);
        expect(members[0].choice).toBeUndefined();
        expect(formatSig(input, "long", { locale: "en" })).toContain("as needed for pain");
      }
      if (fixture.guarded) {
        const index = fixture.prn ? 1 : 0;
        expect(members[index].choice?.groupId).toBeDefined();
        expect(members[index + 1].choice?.groupId).toBe(members[index].choice?.groupId);
        expect(members[index + 1].choice?.branchId).not.toBe(members[index].choice?.branchId);
        for (const [observed, expected] of [[{ sbp: 110 }, [true, false]], [{ sbp: 90 }, [false, true]], [{}, [undefined, undefined]]] as const)
          expect(members.slice(index).map(member => evaluateMedicationCondition(member.predicate!, observed))).toEqual(expected);
      }
      if (fixture.form === "native") {
        const guards = parseMedicationGuards(fixture.source);
        expect(guards.map(guard => guard.text)).toEqual(fixture.guarded ? ["Only if SBP > 100"] : []);
        for (const guard of guards) {
          expect(fixture.source.slice(guard.start, guard.end)).toBe("Only if SBP > 100");
          expect(guard.alternative).toBeDefined();
          expect(guard.sign.tokens.map(token => [token.sourceStart, token.sourceEnd])).toEqual(tokenize(fixture.source)
            .filter(token => token.sourceStart >= guard.start && token.sourceEnd <= guard.end).map(token => [token.sourceStart, token.sourceEnd]));
          expect(validateFeatureStructure(guard.sign.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
        }
      }
      expect(parsed.input).toBe(fixture.source);
      expect(parsed.fhirNext.renderedInstruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
      expect(JSON.stringify(parsed)).toBe(saved);
    }
  );
});


describe("review b109 condition selection and provider connectors", () => {
  it.each([
    "Take 1 tablet at 08:00 and 20:00; if dizzy, hold the morning dose and hold the noon dose",
    "Take 1 tablet at 08:00 and 20:00 daily for 1 day; hold the morning and noon doses if dizzy",
    "Take 1 tablet at 08:00 and 20:00 daily. If dizzy, omit both the morning and noon doses."
  ])("reports an unresolved compound target without discarding its matched member: %s", source => {
    const parsed = parsePublicSig(source);
    expect(parsed.warnings).toContain("Unresolved medication-condition target: confirm which administration the instruction refers to.");
    const members = parsed.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
    expect(members.find(member => member.schedule?.recurrence?.clocks?.includes("08:00:00"))?.predicate)
      .toMatchObject({ kind: "not", condition: { kind: "state", name: "dizzy", expected: true } });
    expect(members.find(member => member.schedule?.recurrence?.clocks?.includes("20:00:00"))?.predicate).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      expect(formatSig(input, "long", { locale: "en" })).toContain("noon");
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.input).toBe(source);
  });

  it.each([
    ["in the morning", "MORN", "morning", false],
    ["before breakfast", "ACM", "morning", false],
    ["in the morning", "MORN", "morning and early morning", true]
  ] as const)("accounts for named selectors against the supplied %s event: %s, %s", (anchor, event, target, unresolved) => {
    const source = "Take 1 tablet " + anchor + "; hold the " + target + " dose if dizzy";
    const parsed = parsePublicSig(source);
    expect(parsed.warnings.includes("Unresolved medication-condition target: confirm which administration the instruction refers to.")).toBe(unresolved);
    const members = parsed.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "dizzy", expected: true } });
    expect(parsed.fhir[0].timing?.repeat?.when).toEqual([event]);
    expect(parsed.fhir[0].timing?.repeat?.timeOfDay).toBeUndefined();
    expect(parsed.input).toBe(source);
  });

  it("keeps registered disjunction classifiers stable within and across parses", () => {
    const base = getAdviceLocaleAdapter("en"), features = base.medicationConditions!, locale = "qj";
    for (const disjunction of [/\bor\b/i, /\bor\b/gi, /\bor\b/iy]) {
      registerAdviceLocaleAdapter({ ...base, locale, medicationConditions: { ...features, disjunction } });
      for (let index = 0; index < 2; index++) {
        const parsed = parsePublicSig("Take 1 tablet only if glucose > 100 or pulse < 60 or temperature > 38", { locale });
        const predicate = parsed.meta.canonical.course!.stages[0].administrations[0].predicate;
        expect(predicate).toMatchObject({ kind: "any", conditions: [
          { kind: "measurement", name: "glucose", operation: "gt", value: 100 },
          { kind: "measurement", name: "pulse", operation: "lt", value: 60 },
          { kind: "measurement", name: "temperature", operation: "gt", value: 38 }
        ] });
        expect(disjunction.lastIndex).toBe(0);
      }
    }
  });
});


describe("review 4237 aggregate guard ownership", () => {
  it("binds the comma-coordinated fronted guard and otherwise to the second dose", () => {
    const source = "Only if systolic BP > 140, take 1 tablet in the morning, and only if systolic BP > 160, take 2 tablets in the evening; otherwise take 1 tablet in the evening";
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(3);
      expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual([1, 2, 1]);
      expect(members[0].predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 140 });
      expect(members[1].predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 160 });
      expect(members[2].predicate).toEqual({ kind: "not", condition: members[1].predicate });
      expect(members.map(member => evaluateMedicationCondition(member.predicate!, { "systolic bp": 150 }))).toEqual([true, false, true]);
      expect(members[0].choice).toBeUndefined();
      expect(members[2].choice?.groupId).toBe(members[1].choice?.groupId);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.input).toBe(source);
  });

  it.each([
    { clocks: "08:00 and 20:00", instruction: "omit the morning and evening doses on Mondays", monday: [], total: 12 },
    { clocks: "08:00, 14:00 and 20:00", instruction: "omit the 08:00 and 20:00 doses on Mondays; omit the 14:00 dose on Fridays", monday: ["2026-11-23T14:00:00+00:00"], total: 18 }
  ])("retains aggregate and independent calendar restrictions: $instruction", ({ clocks, instruction, monday, total }) => {
    const source = `Take 1 tablet at ${clocks} daily for 7 days; ${instruction}`;
    const parsed = parsePublicSig(source);
    const query = { from: "2026-11-23T00:00:00Z", orderedAt: "2026-11-23T00:00:00Z", timeZone: "UTC", limit: 30 };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      for (const member of members) {
        const selected = member.schedule?.recurrence?.clocks ?? [];
        expect(member.excludedWeekdays).toEqual(selected.includes("14:00:00") ? ["fri"] : ["mon"]);
      }
      const due = nextDueDoses(input, query);
      expect(due.filter(instant => instant.startsWith("2026-11-23"))).toEqual(monday);
      expect(due).not.toContain("2026-11-27T14:00:00+00:00");
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" })).toMatchObject({ totalUnits: total, unit: "tab" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.input).toBe(source);
  });
});


describe("modal antecedents retain their conditional action owner", () => {
  it.each(["can not", "might not", "could not", "may not", "can"])("keeps %s swallow in the condition on contacting the pharmacist", modal => {
    const source = `If you ${modal} swallow tablets, contact your pharmacist`;
    const conditionText = `If you ${modal} swallow tablets,`;
    const parsed = parsePublicSig(source), original = structuredClone(parsed);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const graphs = course.stages.flatMap(stage => stage.administrations)
        .flatMap(member => member.syntax?.instructionGraph ? [member.syntax.instructionGraph] : []);
      expect(graphs).toHaveLength(1);
      const graph = graphs[0];
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["contact"]);
      expect(graph.actions[0].polarity).not.toBe(AdvicePolarity.Negate);
      expect(graph.relations?.filter(relation => relation.kind === AdviceRelation.If))
        .toEqual([expect.objectContaining({ text: conditionText, toActionIndex: 0, span: { start: 0, end: conditionText.length } })]);
      const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(preview).toContain(conditionText);
      expect(preview).toContain("contact your pharmacist");
      expect(preview).not.toMatch(/(?:^|[.;])\s*(?:do not|can|might|could|may) swallow/iu);
      expect(course.instruction).toBe(source);
      expect(projectCanonicalCourse(course).fhirNext.renderedInstruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
  });

  it.each(["can not", "might not", "could not", "may not"])("retains the independently licensed %s warning", modal => {
    const source = `If dizzy, you ${modal} drive`;
    const parsed = parsePublicSig(source);
    const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
    expect(graph.actions).toHaveLength(1);
    expect(graph.actions[0]).toMatchObject({ force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
      predicate: { lemma: "drive" }, sourceText: `you ${modal} drive` });
    expect(graph.relations).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: AdviceRelation.If, text: "If dizzy,", toActionIndex: 0 })
    ]));
  });
});

describe("qualifiers within one withholding dose nominal", () => {
  it.each([
    { breakfast: "after", target: "the dose after breakfast", relation: AdviceRelation.After, thaiTime: "หลังอาหารเช้า", matches: true },
    { breakfast: "before", target: "the dose before breakfast", relation: AdviceRelation.Before, thaiTime: "ก่อนอาหารเช้า", matches: true },
    { breakfast: "after", target: "the dose before breakfast", relation: AdviceRelation.Before, thaiTime: "ก่อนอาหารเช้า", matches: false },
    { breakfast: "before", target: "the dose after breakfast", relation: AdviceRelation.After, thaiTime: "หลังอาหารเช้า", matches: false },
    { breakfast: "after", target: "the dose after breakfast or after dinner", matches: false },
    { breakfast: "after", target: "the breakfast dose", matches: true },
    { breakfast: "before", target: "the breakfast dose", matches: true },
    { breakfast: "before", target: "the ACM dose", matches: true },
    { breakfast: "after", target: "the ACM dose", matches: false },
    { breakfast: "after", target: "the PCM dose", matches: true },
    { breakfast: "before", target: "the PCM dose", matches: false }
  ])("keeps $target distinct from the standing dose $breakfast breakfast", ({ breakfast, target, relation, thaiTime, matches }) => {
    const source = `Take 1 tablet ${breakfast} breakfast and 2 tablets after dinner daily. If dizzy, do not take ${target}.`;
    const parsed = parsePublicSig(source);
    const breakfastEvent = breakfast === "before" ? "ACM" : "PCM";
    const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
      timeZone: "UTC", eventClock: { [breakfastEvent]: "08:00", PCV: "20:00" } };
    const dinner = ["2027-01-01T20:00:00+00:00", "2027-01-02T20:00:00+00:00"];
    const all = ["2027-01-01T08:00:00+00:00", dinner[0], "2027-01-02T08:00:00+00:00", dinner[1]];
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual([1, 2]);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([[breakfastEvent], ["PCV"]]);
      expect(members.map(member => member.predicate?.kind)).toEqual([matches ? "not" : undefined, undefined]);
      const warning = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
        .find(action => action.predicate.lemma === "take" && action.polarity === AdvicePolarity.Negate);
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(english).toContain("do not take " + target);
      if (relation) {
        expect(warning?.args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Time, relation, text: "breakfast"
        }));
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toContain("ห้ามรับประทานขนาดยาที่ให้" + thaiTime);
      } else if (!matches) expect(warning?.args.some(arg => arg.role === AdviceArgumentRole.Time)).toBe(false);
      for (const dizzy of [true, false]) {
        const withheld = matches && dizzy;
        const opts = { ...query, limit: withheld ? 2 : 4,
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { dizzy }) };
        expect(nextDueDoses(input, opts)).toEqual(withheld ? dinner : all);
        expect(calculateTotalUnits({ dosage: input, ...opts, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: withheld ? 4 : 6, unit: "tab" });
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    { target: "8 pm evening dose", all: false },
    { target: "evening 8 pm dose", all: false },
    { target: "8 pm dose", all: false },
    { target: "evening dose", all: true },
    { target: "8 pm and evening doses", all: true },
    { target: "evening and 8 pm doses", all: true }
  ])("preserves the named slot in $target", ({ target, all }) => {
    const source = "Take 1 tablet before dinner and at 8 pm daily for 2 days. " +
      "If dizzy, do not take the " + target + ".";
    const parsed = parsePublicSig(source);
    const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z",
      timeZone: "UTC", eventClock: { ACV: "18:00" }, limit: 4 };
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(input);
      const administrations = course.stages.flatMap(stage => stage.administrations);
      const guarded = administrations.filter(administration => administration.predicate);
      expect(guarded.length).toBeGreaterThan(0);
      for (const administration of administrations)
        expect(administration.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      if (!all) {
        expect(guarded.flatMap(administration => administration.schedule?.recurrence?.clocks ?? []))
          .toEqual(["20:00:00"]);
        expect(guarded.flatMap(administration => administration.schedule?.recurrence?.anchors ?? []))
          .toEqual([]);
      }
      expect(nextDueDoses(input, { ...query, evaluateCondition: () => false })).toEqual(all ? [] : [
        "2026-12-01T18:00:00+00:00", "2026-12-02T18:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d",
        evaluateCondition: () => false })).toMatchObject({ totalUnits: all ? 0 : 2, unit: "tab" });
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d",
        evaluateCondition: () => true })).toMatchObject({ totalUnits: 4, unit: "tab" });
      expect(course.instruction).toBe(source);
    }
  });
});

describe("site-qualified medication withholding nouns", () => {
  it.each([
    ["in both eyes", "OU drops", "40638003", 2],
    ["in the left eye", "the left eye drops", "1290031003", 1],
    ["clinic eye", "the clinic eye drops", "1290032005", 1]
  ] as const)("retains the registered site in %s / %s", (site, target, code, targetCount) => {
    const options = { siteCodeMap: { "clinic eye": { text: "right eye",
      coding: { system: "http://snomed.info/sct", code: "1290032005", display: "Right eye" } } } };
    const source = "Instill 1 drop " + site + " daily at 08:00 and 20:00 for 2 days. If itchy, withhold " + target + ".";
    const parsed = parsePublicSig(source, options);
    const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 8 };
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.target?.coding?.[0]?.code).toBe(code);
      expect(member.targetCount ?? 1).toBe(targetCount);
      expect(nextDueDoses(input, { ...query, evaluateCondition: condition => evaluateMedicationCondition(condition, { itchy: true }) })).toEqual([]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d",
        evaluateCondition: condition => evaluateMedicationCondition(condition, { itchy: true }) })).toMatchObject({ totalUnits: 0, unit: "drop" });
      expect(nextDueDoses(input, { ...query, evaluateCondition: condition => evaluateMedicationCondition(condition, { itchy: false }) })).toEqual([
        "2026-12-01T08:00:00+00:00", "2026-12-01T20:00:00+00:00",
        "2026-12-02T08:00:00+00:00", "2026-12-02T20:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d",
        evaluateCondition: condition => evaluateMedicationCondition(condition, { itchy: false }) })).toMatchObject({ totalUnits: 4 * targetCount, unit: "drop" });
    }
  });

  it.each([
    ["If itchy, withhold the right eye drops.", "right eye"],
    ["Withhold the left eye drops if itchy.", "left eye"]
  ] as const)("keeps the other eye's authored doses available: %s", (warning, selectedSite) => {
    const parsed = parsePublicSig("Instill 1 drop OD BID and 1 drop OS BID for 5 days. " + warning);
    const orderedAt = "2027-01-01T00:00:00Z";
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
        expect(Boolean(row.predicate)).toBe(row.target?.text === selectedSite);
      }
      for (const itchy of [true, false]) {
        expect(calculateTotalUnits({ dosage: input, orderedAt, from: orderedAt, timeZone: "UTC",
          durationValue: 5, durationUnit: "d",
          frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } },
          evaluateCondition: condition => evaluateMedicationCondition(condition, { itchy })
        })).toMatchObject({ totalUnits: itchy ? 10 : 20, unit: "drop" });
      }
    }
  });
});

describe("independently qualified withholding dose slots", () => {
  it.each([
    ["left-eye morning dose and the right-eye evening dose", "1290031003", "1290032005"],
    ["right-eye morning dose and the left-eye evening dose", "1290032005", "1290031003"]
  ])("keeps each site attached to its own time in the %s", (target, morningEye, eveningEye) => {
    const source = "Instill 1 drop in both eyes at 08:00 and 20:00 daily for 2 days; if itchy, omit the " + target + ".";
    const parsed = parsePublicSig(source);
    const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z",
      timeZone: "UTC", durationValue: 2, durationUnit: "d" as const, limit: 8 };
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      const slots = members.flatMap(member => (member.schedule?.recurrence?.clocks ?? []).map(clock => ({
        eye: member.target?.coding?.[0].code, clock, guarded: Boolean(member.predicate)
      })));
      expect(slots).toHaveLength(4);
      expect(slots).toEqual(expect.arrayContaining([
        { eye: morningEye, clock: "08:00:00", guarded: true },
        { eye: morningEye, clock: "20:00:00", guarded: false },
        { eye: eveningEye, clock: "08:00:00", guarded: false },
        { eye: eveningEye, clock: "20:00:00", guarded: true }
      ]));
      expect(calculateTotalUnits({ dosage: input, ...query,
        evaluateCondition: condition => evaluateMedicationCondition(condition, { itchy: true }) }))
        .toMatchObject({ totalUnits: 4, unit: "drop" });
      expect(calculateTotalUnits({ dosage: input, ...query,
        evaluateCondition: condition => evaluateMedicationCondition(condition, { itchy: false }) }))
        .toMatchObject({ totalUnits: 8, unit: "drop" });
    }
    expect(parsed.input).toBe(source);
  });
});


describe("unmatched nominal condition target retention", () => {
  const warning = "Unresolved medication-condition target: confirm which administration the instruction refers to.";
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
  const forms = (parsed: ReturnType<typeof parsePublicSig>) => [
    parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))
  ];
  const at = (clock: string) => "2027-01-01T" + clock + ":00+00:00";

  it.each([
    { sourceDose: "10 mg", namedDose: "5 mg", value: 10, targetValue: 5, targetUnit: "mg", unresolved: false },
    { sourceDose: "5 mg", namedDose: "5 mL", value: 5, targetValue: 5, targetUnit: "mL", unresolved: true }
  ])("retains an unmatched $namedDose target without applying it to $sourceDose", ({ sourceDose, namedDose, value, targetValue, targetUnit, unresolved }) => {
    const source = "Take " + sourceDose + " at 08:00 daily; hold the " + namedDose + " dose if INR > 3.";
    const parsed = parsePublicSig(source);
    expect(parsed.warnings.filter(value => value === warning)).toHaveLength(1);
    const clause = parsed.meta.canonical.clauses.find(item => item.clinicalAdjuncts?.conditionTarget)!;
    expect(clause.clinicalAdjuncts?.conditionTarget).toMatchObject({
      dose: { value: targetValue, unit: targetUnit },
      condition: { kind: "not", condition: { kind: "measurement", name: "inr", operation: "gt", value: 3 } }
    });
    expect(clause.clinicalAdjuncts?.condition).toBeUndefined();
    expect(clause.patientInstruction).toContain("hold the " + namedDose + " dose if INR > 3");
    for (const input of forms(parsed)) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].predicate).toBeUndefined();
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value, unit: "mg" });
      const evaluateCondition = (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
        evaluateMedicationCondition(condition, { inr: 4 });
      expect(nextDueDoses(input, { ...query, evaluateCondition })[0]).toBe(at("08:00"));
      const supply = (inr: number) => calculateTotalUnits({
        ...query, dosage: input, durationValue: 1, durationUnit: "d",
        evaluateCondition: condition => evaluateMedicationCondition(condition, { inr })
      });
      // Different masses can be disjoint. Without a concentration, the
      // stated volume might be the prescribed mass. Retain the scheduled
      // time but require review before calculating a withheld amount.
      if (unresolved) {
        expect(members[0].conditionAllocationUnresolved).toBe(true);
        expect(members[0].conditionTarget).toMatchObject({
          dose: { value: targetValue, unit: targetUnit },
          condition: { kind: "not", condition: { kind: "measurement", name: "inr", operation: "gt", value: 3 } }
        });
        expect(() => supply(4)).toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
        expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: "d" }))
          .toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
      } else {
        expect(members[0].conditionAllocationUnresolved).not.toBe(true);
        expect(supply(4)).toMatchObject({ totalUnits: value, unit: "mg" });
      }
      expect(supply(3)).toMatchObject({ totalUnits: value, unit: "mg" });
      const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(preview).toContain(namedDose);
      expect(preview.toLowerCase()).toContain("inr > 3");
    }
  });

  it("retains an unmatched named anatomical target without withholding another site", () => {
    const source = "Instill 1 drop in the left eye at 08:00 daily; if itchy, withhold the right eye drops.";
    const parsed = parsePublicSig(source);
    expect(parsed.warnings.filter(value => value === warning)).toHaveLength(1);
    const target = parsed.meta.canonical.clauses.find(item => item.clinicalAdjuncts?.conditionTarget)?.clinicalAdjuncts?.conditionTarget;
    expect(target?.site?.text).toContain("right eye");
    expect(target?.condition).toMatchObject({ kind: "not", condition: { kind: "state", name: "itchy", expected: true } });
    for (const input of forms(parsed)) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].predicate).toBeUndefined();
      const evaluateCondition = (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
        evaluateMedicationCondition(condition, { itchy: true });
      expect(nextDueDoses(input, { ...query, evaluateCondition })[0]).toBe(at("08:00"));
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: "d", evaluateCondition }))
        .toMatchObject({ totalUnits: 1, unit: "drop" });
    }
  });

  it("does not warn about an unrelated dose after the named dose binds", () => {
    const parsed = parsePublicSig("Take 5 mg at 08:00 and 10 mg at 20:00 daily; hold the 5 mg dose if INR > 3.");
    expect(parsed.warnings).not.toContain(warning);
    for (const input of forms(parsed)) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.find(member => member.amounts?.[0].quantity?.value === 5)?.predicate)
        .toMatchObject({ kind: "not", condition: { kind: "measurement", name: "inr", value: 3 } });
      expect(members.find(member => member.amounts?.[0].quantity?.value === 10)?.predicate).toBeUndefined();
      for (const inr of [2, 4]) {
        const evaluateCondition = (condition: Parameters<typeof evaluateMedicationCondition>[0]) => evaluateMedicationCondition(condition, { inr });
        expect(nextDueDoses(input, { ...query, evaluateCondition }).filter(value => value.startsWith("2027-01-01")))
          .toEqual(inr > 3 ? [at("20:00")] : [at("08:00"), at("20:00")]);
        expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: "d", evaluateCondition }).totalUnits)
          .toBe(inr > 3 ? 10 : 15);
      }
    }
  });

  it("binds an equivalent converted amount without an unresolved warning", () => {
    const parsed = parsePublicSig("Take 10 mg at 08:00 daily; hold the 0.01 g dose if INR > 3.");
    expect(parsed.warnings).not.toContain(warning);
    for (const input of forms(parsed)) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mg" });
      expect(members[0].predicate).toMatchObject({ kind: "not", condition: { name: "inr", value: 3 } });
      const evaluateCondition = (condition: Parameters<typeof evaluateMedicationCondition>[0]) => evaluateMedicationCondition(condition, { inr: 4 });
      expect(nextDueDoses(input, { ...query, evaluateCondition })).toEqual([]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: "d", evaluateCondition }).totalUnits).toBe(0);
    }
  });

  it("reports a missing group member while retaining its correctly bound dose", () => {
    const source = "Take 5 mg at 08:00 and 10 mg at 20:00 daily; if INR > 3, hold the 5 mg dose and hold the 20 mg dose.";
    const parsed = parsePublicSig(source);
    expect(parsed.warnings.filter(value => value === warning)).toHaveLength(1);
    for (const input of forms(parsed)) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.find(member => member.amounts?.[0].quantity?.value === 5)?.predicate)
        .toMatchObject({ kind: "not", condition: { name: "inr", value: 3 } });
      expect(members.find(member => member.amounts?.[0].quantity?.value === 10)?.predicate).toBeUndefined();
      const evaluateCondition = (condition: Parameters<typeof evaluateMedicationCondition>[0]) => evaluateMedicationCondition(condition, { inr: 4 });
      expect(nextDueDoses(input, { ...query, evaluateCondition }).filter(value => value.startsWith("2027-01-01"))).toEqual([at("20:00")]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: "d", evaluateCondition }).totalUnits).toBe(10);
    }
  });
});

describe("coordinated numeric withholding dose slots", () => {
  const standing = "Take 5 mL at 08:00 and 10 mL at 20:00 daily for 2 days. ";
  const query = { orderedAt: "2026-12-04T00:00:00Z", from: "2026-12-04T00:00:00Z",
    timeZone: "UTC", limit: 8, durationValue: 2, durationUnit: "d" as const };
  const expectedDue = ["2026-12-04T08:00:00+00:00", "2026-12-04T20:00:00+00:00",
    "2026-12-05T08:00:00+00:00", "2026-12-05T20:00:00+00:00"];
  const warning = "Unresolved medication-condition target: confirm which administration the instruction refers to.";
  it("shares one authored amount across coordinated named times", () => {
    const parsed = parsePublicSig("Take 5 mL at 08:00 and 20:00 daily for 2 days. " +
      "If dizzy, do not take the 5 mL morning and evening doses.");
    expect(parsed.warnings).not.toContain(warning);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      for (const dizzy of [false, true]) {
        const evaluateCondition = (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { dizzy });
        expect(nextDueDoses(input, { ...query, evaluateCondition })).toEqual(dizzy ? [] : expectedDue);
        expect(calculateTotalUnits({ dosage: input, ...query, evaluateCondition }))
          .toMatchObject({ totalUnits: dizzy ? 0 : 20, unit: "mL" });
      }
    }
  });
  it.each([
    ["the 5-mL morning dose and the 10-mL evening dose", true],
    ["the 5 mL morning dose and the 10 mL evening dose", true],
    ["the 10-mL evening dose and the 5-mL morning dose", true],
    ["the 5-mL evening dose and the 10-mL morning dose", false],
    ["the 5-mL morning dose, and do not take the 10-mL evening dose", true]
  ] as const)("preserves paired amounts and times in %s", (target, matches) => {
    const source = standing + "If dizzy, do not take " + target + ".";
    const parsed = parsePublicSig(source);
    if (matches) expect(parsed.warnings).not.toContain(warning);
    else expect(parsed.warnings.filter(value => value === warning)).toHaveLength(1);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => ({
        quantity: member.amounts?.[0].quantity,
        clocks: member.schedule?.recurrence?.clocks,
        guarded: Boolean(member.predicate)
      }))).toMatchObject([
        { quantity: { value: 5, unit: "mL" }, clocks: ["08:00:00"], guarded: matches },
        { quantity: { value: 10, unit: "mL" }, clocks: ["20:00:00"], guarded: matches }
      ]);
      for (const dizzy of [false, true]) {
        const evaluateCondition = (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { dizzy });
        expect(nextDueDoses(input, { ...query, evaluateCondition }))
          .toEqual(dizzy && matches ? [] : expectedDue);
        expect(calculateTotalUnits({ dosage: input, ...query, evaluateCondition }))
          .toMatchObject({ totalUnits: dizzy && matches ? 0 : 30, unit: "mL" });
      }
    }
    expect(parsed.input).toBe(source);
  });
});


describe("review73ba mixed exclusion and member calendar scope", () => {
  const forms = (source: string) => {
    const parsed = parsePublicSig(source, { datePolicy: { dateOrder: "DMY", referenceDate: "2026-10-01" } });
    return [importCanonicalCourse(parsed), JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))];
  };
  it.each([
    ["5/10 and Sundays", ["2026-10-05"], 2],
    ["Sundays and 5/10", ["2026-10-05"], 2],
    ["5/10 and Sundays and 7/10", ["2026-10-05", "2026-10-07"], 1],
    ["2026-10-05 and Sundays", ["2026-10-05"], 2],
    ["5 October 2026 and Sundays", ["2026-10-05"], 2]
  ] as const)("keeps all licensed mixed exclusion members: %s", (exclusion, dates, total) => {
    const source = `Take 1 tablet daily at 08:00 except ${exclusion}`;
    const query = { orderedAt: "2026-10-01T00:00:00Z", from: "2026-10-04T00:00:00Z", timeZone: "UTC", limit: 5 };
    for (const dosage of forms(source)) {
      const before = structuredClone(dosage);
      const course = importCanonicalCourse(dosage);
      const admin = course.stages[0].administrations[0];
      expect(admin.excludedWeekdays).toContain("sun");
      expect(admin.excludedDates).toEqual([...dates]);
      const due = nextDueDoses(dosage, query).filter(date => date < "2026-10-08");
      expect(due).toHaveLength(total);
      expect(due.some(date => date.startsWith("2026-10-04") || dates.some(excluded => date.startsWith(excluded)))).toBe(false);
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 4, durationUnit: "d" })).toMatchObject({ totalUnits: total, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(dosage).toEqual(before);
    }
  });
  it.each([
    ["Sundays, 5/10 and 7/10/2027", ["sun"], ["2027-10-04", "2027-10-06", "2027-10-08"], 2],
    ["5/10 and 7/10/2027", [], ["2027-10-03", "2027-10-04", "2027-10-06"], 3]
  ] as const)("retains a contiguous exclusion list's explicit year: %s", (exclusion, weekdays, dueDays, total) => {
    const source = "Take 1 tablet daily at 08:00 except " + exclusion;
    const query = { orderedAt: "2027-10-01T00:00:00Z", from: "2027-10-03T00:00:00Z", timeZone: "UTC", limit: 3 };
    for (const dosage of forms(source)) {
      const before = structuredClone(dosage), course = importCanonicalCourse(dosage);
      const admin = course.stages[0].administrations[0];
      expect(admin.excludedWeekdays ?? []).toEqual([...weekdays]);
      expect(admin.excludedDates).toEqual(["2027-10-05", "2027-10-07"]);
      expect(nextDueDoses(dosage, query)).toEqual(dueDays.map(day => day + "T08:00:00+00:00"));
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 5, durationUnit: "d" }))
        .toMatchObject({ totalUnits: total, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(dosage).toEqual(before);
    }
  });
  it.each([
    ["Fridays", "2026-12-04", "2026-12-05"]
  ])("applies the shared %s exclusion to each named site", (exclusion, held, clear) => {
    const source = `Instill 1 drop in both eyes at 08:00 and 20:00; omit the 1 drop doses in the left and right eyes on ${exclusion}`;
    const query = { orderedAt: "2026-12-03T00:00:00Z", from: held + "T00:00:00Z", timeZone: "UTC", limit: 8 };
    for (const dosage of forms(source)) {
      const before = structuredClone(dosage), course = importCanonicalCourse(dosage);
      expect(nextDueDoses(dosage, query).some(date => date.startsWith(held))).toBe(false);
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 1, durationUnit: "d" })).toMatchObject({ totalUnits: 0, unit: "drop" });
      expect(calculateTotalUnits({ ...query, from: clear + "T00:00:00Z", dosage, durationValue: 1, durationUnit: "d" }).totalUnits).toBe(4);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.length).toBeGreaterThan(0);
      for (const admin of members) {
        if (exclusion === "Fridays") expect(admin.excludedWeekdays).toContain("fri");
        else expect(admin.excludedDates).toContain(held);
      }
      expect(course.instruction).toBe(source);
      expect(dosage).toEqual(before);
    }
  });
  it("does not apply the parent restriction to a different medication amount", () => {
    const source = "Instill 1 drop in the left eye and 2 drops in the right eye at 08:00 and 20:00; omit the 1 drop doses in the left and right eyes on Fridays";
    const query = { orderedAt: "2026-12-03T00:00:00Z", from: "2026-12-04T00:00:00Z", timeZone: "UTC", limit: 8 };
    for (const dosage of forms(source)) {
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 1, durationUnit: "d" }).totalUnits).toBe(4);
      expect(calculateTotalUnits({ ...query, dosage, from: "2026-12-05T00:00:00Z", durationValue: 1, durationUnit: "d" }).totalUnits).toBe(6);
    }
  });
  it("combines parent and member date/weekday restrictions at the typed binding owner", () => {
    const source = "Instill 1 drop in the left eye daily except Mondays and December 7, 2026; " +
      "Instill 1 drop in the right eye daily; " +
      "omit the 1 drop doses in the left and right eyes on Fridays and December 4, 2026";
    const parsed = parsePublicSig(source);
    const members = parsed.meta.canonical.course.stages.flatMap(stage => stage.administrations);
    const left = members.find(member => member.target?.text === "left eye");
    const right = members.find(member => member.target?.text === "right eye");
    expect(left).toBeDefined();
    expect(right).toBeDefined();
    expect(left?.excludedWeekdays).toEqual([FhirDayOfWeek.Monday, FhirDayOfWeek.Friday]);
    expect(left?.excludedDates).toEqual(["2026-12-07", "2026-12-04"]);
    expect(right?.excludedWeekdays).toEqual([FhirDayOfWeek.Friday]);
    expect(right?.excludedDates).toEqual(["2026-12-04"]);
  });

});

describe("coordinated anatomical withholding arguments", () => {
  const standing = "Instill 1 drop in the left eye at 08:00 daily for 5 days except January 4, 2026; " +
    "instill 1 drop in the right eye at 08:00 daily for 5 days except January 4, 2026; " +
    "instill 2 drops in the right eye at 20:00 daily for 5 days; ";
  const query = { orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-01T00:00:00Z", timeZone: "UTC", limit: 20 };
  const due = [
    "2026-01-01T08:00:00+00:00", "2026-01-01T08:00:00+00:00", "2026-01-01T20:00:00+00:00",
    "2026-01-02T20:00:00+00:00",
    "2026-01-03T08:00:00+00:00", "2026-01-03T08:00:00+00:00", "2026-01-03T20:00:00+00:00",
    "2026-01-04T20:00:00+00:00",
    "2026-01-05T08:00:00+00:00", "2026-01-05T08:00:00+00:00", "2026-01-05T20:00:00+00:00"
  ];
  it.each([
    "omit the 1 drop doses in the left eye and the right eye on Fridays.",
    "omit the 1 drop doses in the left and right eyes on Fridays.",
    "omit the 1-drop doses in the left and right eyes on Fridays."
  ])("retains the selected eyes and prevents a positive dose from the held nominal: %s", instruction => {
    const source = standing + instruction;
    const parsed = parsePublicSig(source);
    for (const dosage of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const before = JSON.stringify(dosage);
      const course = importCanonicalCourse(dosage);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(3);
      const morning = members.filter(member => member.amounts?.[0]?.quantity?.value === 1);
      const evening = members.find(member => member.amounts?.[0]?.quantity?.value === 2)!;
      expect(morning).toHaveLength(2);
      for (const member of morning) {
        expect(member.excludedWeekdays).toEqual(["fri"]);
        expect(member.excludedDates).toEqual(["2026-01-04"]);
      }
      expect(evening.excludedWeekdays ?? []).toEqual([]);
      expect(evening.excludedDates ?? []).toEqual([]);
      expect(evening.schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
      expect(nextDueDoses(dosage, query)).toEqual(due);
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 5, durationUnit: "d" })).toMatchObject({ totalUnits: 16, unit: "drop" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });


  it.each([
    "omit the 1 drop doses in the left eye and the right eye on Fridays.",
    "omit the 1 drop doses in the left and right eyes on Fridays.",
    "omit the 1-drop doses in the left and right eyes on Fridays."
  ])("keeps a compatible amount at an unrelated site outside the selected eye group: %s", instruction => {
    const source = standing + "instill 1 drop in the left ear at 12:00 daily for 5 days; " + instruction;
    const parsed = parsePublicSig(source);
    const earDates = [1, 2, 3, 4, 5].map(day => "2026-01-0" + day + "T12:00:00+00:00");
    for (const dosage of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(4);
      const ear = members.find(member => member.target?.text === "left ear")!;
      expect(ear).toBeDefined();
      expect(ear.excludedWeekdays ?? []).toEqual([]);
      expect(nextDueDoses(dosage, query)).toEqual([...due, ...earDates].sort());
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 5, durationUnit: "d" })).toMatchObject({ totalUnits: 21, unit: "drop" });
    }
  });

  it("binds an anatomical member group without requiring an authored quantity", () => {
    const source = standing + "omit the doses in the left eye and the right eye on Fridays.";
    const parsed = parsePublicSig(source);
    const allEyeDue = due.filter(date => date !== "2026-01-02T20:00:00+00:00");
    for (const dosage of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(3);
      expect(members.every(member => member.excludedWeekdays?.includes(FhirDayOfWeek.Friday))).toBe(true);
      expect(nextDueDoses(dosage, query)).toEqual(allEyeDue);
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 5, durationUnit: "d" })).toMatchObject({ totalUnits: 14, unit: "drop" });
    }
  });


  it("retains incomplete anatomical selection instead of applying a dose-only hold", () => {
    const source = standing + "omit the 1 drop doses in the left and left eyes on Fridays.";
    const parsed = parsePublicSig(source);
    const retained = parsed.meta.canonical.clauses.map(clause => clause.clinicalAdjuncts?.conditionTarget).filter(Boolean);
    expect(retained.some(target => target?.site?.text === "the left and left eyes")).toBe(true);
    for (const dosage of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(3);
      expect(members.every(member => !member.excludedWeekdays?.includes(FhirDayOfWeek.Friday))).toBe(true);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/left and left eyes/i);
    }
  });
});

describe("separate locatives preserve owned withholding selectors", () => {
  it("fills missing sites without replacing a paired site, amount and clock", () => {
    const source = "Instill 1 drop in both eyes at 08:00 daily for 2 days; " +
      "instill 2 drops in both eyes at 20:00 daily for 2 days; " +
      "omit the 1 drop left-eye morning dose and the 2 drop evening doses in the left eye and the right eye on Fridays.";
    const parsed = parsePublicSig(source);
    const query = { orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-01T00:00:00Z", timeZone: "UTC", limit: 12 };
    const due = [
      "2026-01-01T08:00:00+00:00", "2026-01-01T08:00:00+00:00",
      "2026-01-01T20:00:00+00:00", "2026-01-01T20:00:00+00:00",
      "2026-01-02T08:00:00+00:00"
    ];
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(4);
      const slots = members.map(member => ({
        eye: member.target?.coding?.[0].code,
        amount: member.amounts?.[0]?.quantity?.value,
        clocks: member.schedule?.recurrence?.clocks,
        held: Boolean(member.excludedWeekdays?.includes(FhirDayOfWeek.Friday))
      }));
      expect(slots).toEqual(expect.arrayContaining([
        { eye: "1290031003", amount: 1, clocks: ["08:00:00"], held: true },
        { eye: "1290032005", amount: 1, clocks: ["08:00:00"], held: false },
        { eye: "1290031003", amount: 2, clocks: ["20:00:00"], held: true },
        { eye: "1290032005", amount: 2, clocks: ["20:00:00"], held: true }
      ]));
      expect(nextDueDoses(input, query)).toEqual(due);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 7, unit: "drop" });
    }
  });
});

describe("single locative preserves independent withholding sites", () => {
  it("does not prefilter an independently owned site with a shared single-site target", () => {
    const source = "Instill 1 drop in both eyes at 08:00 daily for 2 days; " +
      "instill 2 drops in both eyes at 20:00 daily for 2 days; " +
      "omit the 1 drop left-eye morning dose and the 2 drop evening dose in the right eye on Fridays.";
    const parsed = parsePublicSig(source);
    const query = { orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-01T00:00:00Z", timeZone: "UTC", limit: 12 };
    const due = [
      "2026-01-01T08:00:00+00:00", "2026-01-01T08:00:00+00:00",
      "2026-01-01T20:00:00+00:00", "2026-01-01T20:00:00+00:00",
      "2026-01-02T08:00:00+00:00", "2026-01-02T20:00:00+00:00"
    ];
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(4);
      expect(members.map(member => ({
        eye: member.target?.coding?.[0].code,
        amount: member.amounts?.[0]?.quantity?.value,
        clocks: member.schedule?.recurrence?.clocks,
        held: Boolean(member.excludedWeekdays?.includes(FhirDayOfWeek.Friday))
      }))).toEqual(expect.arrayContaining([
        { eye: "1290031003", amount: 1, clocks: ["08:00:00"], held: true },
        { eye: "1290032005", amount: 1, clocks: ["08:00:00"], held: false },
        { eye: "1290031003", amount: 2, clocks: ["20:00:00"], held: false },
        { eye: "1290032005", amount: 2, clocks: ["20:00:00"], held: true }
      ]));
      expect(nextDueDoses(input, query)).toEqual(due);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 9, unit: "drop" });
    }
  });
});


describe("review8bf bounded administration inheritance", () => {
  const query = { orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC" };
  const views = (parsed: ReturnType<typeof parsePublicSig>) => [parsed.meta.canonical.course!,
    JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))];
  it.each(["", " maximum 2 drops per dose"])("preserves a delayed counted recipient with its local cap: %s", maximum => {
    const parsed = parsePublicSig("Instill 1 drop right eye at 08:00 daily for 2 days, wait 5 minutes, then 2 drops left eye for 2 doses" + maximum);
    for (const input of views(parsed)) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members[1].delayMinutes).toBe(5);
      expect(members[1].schedule?.recurrence?.count).toBe(2);
      expect(nextDueDoses(input, { ...query, limit: 8 })).toEqual(["2026-01-05T08:00:00+00:00", "2026-01-05T08:05:00+00:00", "2026-01-06T08:00:00+00:00", "2026-01-06T08:05:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 6, unit: "drop" });
      if (maximum) expect(members[1].limits).toEqual([expect.objectContaining({ scope: "administration", amount: expect.objectContaining({ value: 2, unit: "drop" }) })]);
    }
  });
  it.each(["days", "doses"])("retains the one-time NEXT same-time recipient after finite %s", bound => {
    const parsed = parsePublicSig("Take 1 tablet at 08:00 daily for 2 " + bound + ", then take 2 tablets at the same time the next morning");
    for (const input of views(parsed)) {
      expect(nextDueDoses(input, { ...query, limit: 8 })).toEqual(["2026-01-05T08:00:00+00:00", "2026-01-06T08:00:00+00:00", "2026-01-07T09:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 5, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 4, unit: "tab" });
    }
  });
});


describe("review8bf event allowance isolation", () => {
  const query = { orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC" };
  it.each(["", " daily"])("keeps independent allowance fields local while sharing cadence: %s", cadence => {
    const parsed = parsePublicSig("Inject 5 units 15 minutes before breakfast maximum 5 units per dose and immediately after lunch" + cadence + " maximum 10 units per 24 hours");
    const first = parsed.meta.canonical.clauses[0];
    expect(first.schedule?.maxDosePerPeriod).toBeUndefined();
    expect(first.evidence.some(item => item.scheduleFields?.includes("maxDosePerPeriod"))).toBe(false);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members[0].limits).toEqual([expect.objectContaining({ scope: "administration", amount: expect.objectContaining({ value: 5, unit: "U" }) })]);
      expect(members[1].limits).toEqual([expect.objectContaining({ scope: "period", amount: expect.objectContaining({ value: 10, unit: "U" }), period: expect.objectContaining({ value: 24 }) })]);
      if (cadence) expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(nextDueDoses(input, { ...query, limit: 4 })).toEqual(["2026-01-05T07:45:00+00:00", "2026-01-05T12:30:00+00:00", "2026-01-06T07:45:00+00:00", "2026-01-06T12:30:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 30 });
    }
  });
  it("retains one shared original count when only the trailing event owns an allowance", () => {
    const parsed = parsePublicSig("Inject 5 units 15 minutes before breakfast and immediately after lunch for 3 doses maximum 5 units per dose");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      expect(nextDueDoses(input, { ...query, limit: 5 })).toEqual(["2026-01-05T07:45:00+00:00", "2026-01-05T12:30:00+00:00", "2026-01-06T07:45:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 15 });
    }
  });
});


describe("review8bf event and daily frequency precedence", () => {
  const query = { orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC", limit: 2 };
  it.each([
    ["Take 1 tablet daily", "09:00"],
    ["Take 1 tablet daily in the morning", "09:00"],
    ["Take 1 tablet daily with breakfast", "08:00"],
    ["Take 1 tablet daily at 10:30", "10:30"],
    ["Take 1 tablet daily 15 minutes before breakfast", "07:45"]
  ])("retains the existing owner for %s", (source, clock) => {
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      expect(nextDueDoses(input, query)).toEqual([`2026-01-05T${clock}:00+00:00`, `2026-01-06T${clock}:00+00:00`]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 2, unit: "tab" });
    }
  });
  it("keeps configured event clocks ahead of frequency-only clinic rounds", () => {
    const parsed = parsePublicSig("Take 1 tablet daily 15 minutes before breakfast");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      expect(nextDueDoses(input, { ...query, eventClock: { CM: "07:00" }, config: { frequencyDefaults: { byFrequency: { "freq:1/d": ["11:00"] } } } }))
        .toEqual(["2026-01-05T06:45:00+00:00", "2026-01-06T06:45:00+00:00"]);
    }
  });
});


describe("inherited warning relation presence", () => {
  it.each([
    {
      source: "1 drop OD BID for 7 days then 1 drop OD daily; do not touch the dropper tip or wear contact lenses.",
      words: ["dropper tip", "contact lenses"]
    },
    {
      source: "1 tablet twice daily for 7 days then 1 tablet daily; do not crush or chew.",
      words: ["crush", "chew"]
    }
  ])("renders shared warnings once across the taper: $source", fixture => {
    const parsed = parsePublicSig(fixture.source);
    const before = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      expect(course.stages.flatMap(stage => stage.administrations)
        .map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 1]);
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      for (const word of fixture.words) expect(english.split(word).length - 1).toBe(1);
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect((thai.match(/ห้าม/gu) ?? []).length).toBe(2);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(before);
  });
  it("keeps separately authored warning occurrences on their own phases", () => {
    const parsed = parsePublicSig("1 tablet twice daily for 7 days. Do not crush. Then 1 tablet daily. Do not crush.");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      expect(importCanonicalCourse(input).stages).toHaveLength(2);
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(text.split("crush").length - 1).toBe(2);
    }
  });
});

describe("selected withholding site temporal and whole-regimen targets", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const timing = {
    from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", eventClock: { MORN: "08:00", EVE: "20:00" },
    frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } }
  };
  const dates = (days: number, clocks: string[], omittedDays: number[] = []): string[] =>
    Array.from({ length: days }, (_, index) => index + 1).filter(day => !omittedDays.includes(day))
      .flatMap(day => clocks.map(clock => "2027-01-" + ("0" + day).slice(-2) + "T" + clock + ":00+00:00"));

  it.each(["hold right eye", "hold in right eye", "omit right eye", "omit in right eye"])(
    "withholds only the selected anatomical administration: %s", target => {
      const source = "Instill 1 drop OD BID and 1 drop OS BID for 5 days. If eye pain, " + target + ".";
      const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        const right = members.find(member => member.target?.text === "right eye")!;
        const left = members.find(member => member.target?.text === "left eye")!;
        expect(right).toBeDefined();
        expect(left).toBeDefined();
        expect.soft(right.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "eye pain", expected: true } });
        expect.soft(left.predicate).toBeUndefined();
        expect(members.every(member => member.amounts?.[0]?.quantity?.value === 1)).toBe(true);
        for (const eyePain of [true, false]) {
          const query = { ...timing, evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { "eye pain": eyePain }) };
          const single = dates(5, ["08:00", "20:00"]);
          const expected = eyePain ? single : single.flatMap(date => [date, date]);
          expect.soft(nextDueDoses(input, { ...query, limit: 30 })).toEqual(expected);
          expect.soft(calculateTotalUnits({ dosage: input, ...query, durationValue: 5, durationUnit: "d" }))
            .toMatchObject({ totalUnits: eyePain ? 10 : 20, unit: "drop" });
        }
        const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
        expect.soft(actions.some(action => action.predicate.semanticClass === "withhold-administration")).toBe(true);
        expect.soft(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("งดการให้ยา");
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(JSON.stringify(parsed)).toBe(original);
    });

  it.each(["hold right eye", "omit right eye"])("excludes the named eye on Monday: %s", target => {
    const source = "Instill 1 drop OD BID and 1 drop OS BID for 5 days. " + target + " on Monday.";
    const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      const right = members.find(member => member.target?.text === "right eye")!;
      const left = members.find(member => member.target?.text === "left eye")!;
      expect.soft(right.excludedWeekdays).toEqual(["mon"]);
      expect.soft(left.excludedWeekdays ?? []).toEqual([]);
      expect.soft(nextDueDoses(input, { ...timing, limit: 30 }))
        .toEqual([...dates(5, ["08:00", "20:00"]), ...dates(5, ["08:00", "20:00"], [4])].sort());
      expect.soft(calculateTotalUnits({ dosage: input, ...timing, durationValue: 5, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 18, unit: "drop" });
      expect.soft(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("งดการให้ยา");
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    ["08:00 and 20:00", "hold 08:00 and 20:00"],
    ["08:00 and 20:00", "omit 08:00 and 20:00"],
    ["08:00 and 20:00", "hold 08:00, 20:00"],
    ["08:00 and 20:00", "hold 08.00 and 20.00"],
    ["morning and evening", "hold morning and evening"],
    ["morning and evening", "hold morning and evening doses"]
  ])("retains every coordinated temporal target: %s / %s", (slots, target) => {
    const source = "Take 1 tablet " + (slots.startsWith("08:00") ? "at " : "") + slots +
      " daily for 2 days. If pulse < 60, " + target + ".";
    const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect.soft(members.filter(member => member.amounts?.length).every(member => member.predicate?.kind === "not")).toBe(true);
      for (const pulse of [50, 80]) {
        const query = { ...timing, evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { pulse }) };
        const due = nextDueDoses(input, { ...query, limit: 10 });
        expect.soft(due).toHaveLength(pulse === 50 ? 0 : 4);
        if (pulse === 80) expect.soft(due).toEqual(dates(2, ["08:00", "20:00"]));
        expect.soft(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: pulse === 50 ? 0 : 4, unit: "tab" });
      }
      const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      const withholding = actions.find(action => action.predicate.semanticClass === "withhold-administration");
      expect(withholding).toBeDefined();
      expect(withholding?.predicate.i18n?.th).toBe("งดการให้ยา");
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(thai).toContain("เว้นแต่ ชีพจร < 60");
      expect(thai).not.toContain("กลั้น");
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("unless pulse < 60");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("retains an unresolved alternative clock target without withholding either slot", () => {
    const source = "Take 1 tablet at 08:00 and 20:00 daily for 2 days. If pulse < 60, hold 08:00 or 20:00.";
    const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.filter(member => member.amounts?.length).every(member => member.predicate === undefined)).toBe(true);
      for (const pulse of [50, 80]) {
        const query = { ...timing, evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { pulse }) };
        expect(nextDueDoses(input, { ...query, limit: 10 })).toEqual(dates(2, ["08:00", "20:00"]));
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 4, unit: "tab" });
      }
      const times = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
        .flatMap(action => action.args).filter(argument => argument.role === AdviceArgumentRole.Time);
      expect(times).toContainEqual(expect.objectContaining({ text: "08:00 or 20:00" }));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("If pulse < 60, hold at 08:00 or 20:00");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each(["Hold", "Omit", "Skip", "Hold dose", "Hold 08:00 and 20:00"])(
    "applies the whole selected weekday exclusion to the standing medication: %s", target => {
      const source = "Take 1 tablet at 08:00 and 20:00 daily for 7 days. " + target + " on Monday.";
      const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations).filter(member => member.amounts?.length);
        expect.soft(members.every(member => member.excludedWeekdays?.includes("mon"))).toBe(true);
        expect.soft(nextDueDoses(input, { ...timing, limit: 30 })).toEqual(dates(7, ["08:00", "20:00"], [4]));
        expect.soft(calculateTotalUnits({ dosage: input, ...timing, durationValue: 7, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 12, unit: "tab" });
        const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
        const withholding = actions.find(action => action.predicate.semanticClass === "withhold-administration");
        expect(withholding).toBeDefined();
        expect(withholding?.predicate.i18n?.th).toBe("งดการให้ยา");
        const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(thai).toContain("ยกเว้นวันจันทร์");
        expect(thai).not.toContain("กลั้น");
        if (target === "Hold" || target === "Omit" || target === "Skip")
          expect(thai).not.toContain("งดการให้ยา");
        else if (target !== "Hold 08:00 and 20:00") expect(thai).toContain("งดการให้ยา");
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(JSON.stringify(parsed)).toBe(original);
    });

  it("keeps physical decimal quantities and ordinary dose counts distinct from dotted clock slots", () => {
    const target = parseClauseSign("If dizzy, skip 8 doses.")?.synsem.cont.clinicalAdjunct?.conditionTarget;
    expect(target?.dose).toMatchObject({ value: 8, unit: "dose" });
    expect(target?.timeOfDay).toBeUndefined();
    const source = "Take 8.00 tablets at 08:00 and 1 tablet at 20:00 daily for 2 days. If dizzy, hold 8.00 tablets.";
    const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      for (const dizzy of [true, false]) {
        const query = { ...timing, evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { dizzy }) };
        expect(nextDueDoses(input, { ...query, limit: 10 })).toEqual(dates(2, dizzy ? ["20:00"] : ["08:00", "20:00"]));
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: dizzy ? 2 : 18, unit: "tab" });
      }
      expect(importCanonicalCourse(input).instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([false, true])("scopes a whole-medication exclusion across connected daughters only (independent prior: %j)", independent => {
    const prefix = independent ? "Take 3 tablets at 12:00 daily for 7 days. " : "";
    const source = prefix + "Take 1 tablet at 08:00 daily and 2 tablets at 20:00 daily for 7 days. Hold on Monday.";
    const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations).filter(member => member.amounts?.length);
      for (const member of members) {
        const noon = member.amounts?.[0]?.quantity?.value === 3;
        expect.soft(member.excludedWeekdays ?? []).toEqual(noon ? [] : ["mon"]);
      }
      expect.soft(nextDueDoses(input, { ...timing, limit: 30 }))
        .toEqual([...dates(7, ["08:00", "20:00"], [4]), ...(independent ? dates(7, ["12:00"]) : [])].sort());
      expect.soft(calculateTotalUnits({ dosage: input, ...timing, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: independent ? 39 : 18, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    "Inhale 2 puffs BID. Hold your breath for 10 seconds.",
    "Swish 15 mL BID. Hold in mouth for 10 seconds.",
    "Inhale 2 puffs BID. Hold breath for 10 seconds on Monday."
  ])("keeps an authored physical retention action: %s", source => {
    const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      const holds = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
        .filter(action => action.predicate.lemma === "hold");
      expect(holds.length).toBeGreaterThan(0);
      expect(holds.every(action => action.predicate.semanticClass === "retain")).toBe(true);
      expect(members.every(member => !member.predicate && !member.excludedWeekdays?.length)).toBe(true);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).not.toContain("งดการให้ยา");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([false, true])("preserves the custom action's declared effect and wording (withholding: %j)", withholding => {
    const source = "Instill 1 drop OD BID and 1 drop OS BID for 5 days. If eye pain, hold right eye.";
    const stock = getMedicationInstructionAction("hold")!;
    const parsed = parsePublicSig(source, { instructionActionMap: {
      hold: { ...stock, code: "clinic-hold", semanticClass: "clinic-retain", display: "Clinic hold",
        i18n: { en: "Clinic hold", th: "คำสั่งคลินิก" },
        argumentParserConfig: { ...stock.argumentParserConfig, medicationConditionEffect: withholding ? "withhold" : undefined } }
    } });
    const original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      const custom = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
        .find(action => action.predicate.lemma === "clinic-hold");
      expect(custom?.predicate.semanticClass).toBe("clinic-retain");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("คำสั่งคลินิก");
      const query = { ...timing, evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
        evaluateMedicationCondition(condition, { "eye pain": true }) };
      expect.soft(calculateTotalUnits({ dosage: input, ...query, durationValue: 5, durationUnit: "d" }))
        .toMatchObject({ totalUnits: withholding ? 10 : 20, unit: "drop" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("isolated anatomical HOLD has no selected medication target", () => {
  it.each(["Hold right eye", "Hold both eyes"])("preserves ambiguous authored advice: %s", source => {
    const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    const query = { orderedAt: "2026-12-04T00:00:00Z", from: "2026-12-04T00:00:00Z", timeZone: "UTC", limit: 2 };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.every(member => !member.amounts?.length && !member.schedule &&
        !member.predicate && !member.excludedWeekdays?.length)).toBe(true);
      expect(members.flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
        .some(action => action.predicate.semanticClass === "withhold-administration")).toBe(false);
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(course.instruction).toBe(source);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).not.toContain("งดการให้ยา");
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

describe("local allowance compound modifier preservation", () => {
  it.each([
    { name: "selected Course beside local event anchors",
      source: "Inject 5 units 15 minutes before breakfast maximum 5 units per dose and immediately after lunch daily for 3 days maximum 10 units per 24 hours",
      clock: false, units: 30 },
    { name: "selected Clock and Course",
      source: "Inject 5 units maximum 5 units per dose and 10 units daily at 08:00 for 3 days maximum 10 units per 24 hours",
      clock: true, units: 45 }
  ])("retains every non-limit field in $name", fixture => {
    const parsed = parsePublicSig(fixture.source);
    const original = structuredClone(parsed), first = parsed.meta.canonical.clauses[0];
    expect(first.schedule?.maxDosePerPeriod).toBeUndefined();
    expect(first.evidence.some(item => item.scheduleFields?.includes("maxDosePerPeriod"))).toBe(false);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.amounts[0].quantity.value)).toEqual([5, fixture.clock ? 10 : 5]);
      expect(members[0].limits).toEqual([expect.objectContaining({
        scope: "administration", amount: expect.objectContaining({ value: 5, unit: "U" })
      })]);
      expect(members[1].limits).toEqual([expect.objectContaining({
        scope: "period", amount: expect.objectContaining({ value: 10, unit: "U" }),
        period: expect.objectContaining({ value: 24, unit: "h" })
      })]);
      for (const member of members) {
        expect(member.schedule?.recurrence).toMatchObject({
          frequency: 1, period: 1, periodUnit: "d", courseLength: { value: 3 }
        });
        const length = member.schedule?.recurrence?.courseLength;
        expect(length?.code ?? length?.unit).toBe("d");
        if (fixture.clock) expect(member.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
      }
      if (!fixture.clock) {
        expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["PCD"]]);
        expect(members.map(member => member.schedule?.recurrence?.offset)).toEqual([15, 0]);
      }
      const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
        timeZone: "UTC", eventClock: { CM: "08:00", CD: "12:00" }, limit: 12 };
      const due = nextDueDoses(input, query);
      if (fixture.clock) {
        expect(due).toEqual(expect.arrayContaining([
          "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00", "2027-01-03T08:00:00+00:00"
        ]));
        expect(due.every(value => value.endsWith("T08:00:00+00:00"))).toBe(true);
      } else expect(due).toEqual([
        "2027-01-01T07:45:00+00:00", "2027-01-01T12:00:00+00:00",
        "2027-01-02T07:45:00+00:00", "2027-01-02T12:00:00+00:00",
        "2027-01-03T07:45:00+00:00", "2027-01-03T12:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: fixture.units, unit: "[iU]" });
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
  });
});
