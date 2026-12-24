import sourceWords from "../../locale-realization.json";
const onTreatmentDays = (first: number, last: number) => first === last ? `ในวันที่ ${first}` : `ในวันที่ ${first}–${last}`;
/** Thai course wording. Keep locale realization separate from shared
 * interval/count/condition semantics; this is a facet of SigLocalization. */
import type { CourseLanguage } from "../../localization";
import { joinLocalizedList } from "../../utils/text";

export const THAI_DAY_NAMES: Record<string, string> = {
  mon: "วันจันทร์",
  tue: "วันอังคาร",
  wed: "วันพุธ",
  thu: "วันพฤหัสบดี",
  fri: "วันศุกร์",
  sat: "วันเสาร์",
  sun: "วันอาทิตย์",
};

const UNITS: Readonly<Record<string, string>> = {
  s: "วินาที",
  min: "นาที",
  h: "ชั่วโมง",
  d: "วัน",
  wk: "สัปดาห์",
  mo: "เดือน",
  a: "ปี",
};
// Thai words need no separator. Match the complete, longest unit first
// because the word for second ends in the word for minute.
const TIME_UNITS = Object.keys(UNITS).sort((a, b) => UNITS[b].length - UNITS[a].length);
export function hasConflictingThaiTimeUnit(label: string, unit: string): boolean {
  for (let i = 0; i < label.length; i++) {
    const key = TIME_UNITS.find(code => label.startsWith(UNITS[code], i));
    if (!key) continue;
    if (key !== unit) return true;
    i += UNITS[key].length - 1;
  }
  return false;
}

const MEASUREMENT_NAMES: Readonly<Record<string, string>> = {
  bp: "BP", sbp: "SBP", dbp: "DBP", hr: "HR", spo2: "SpO2",
  pulse: "ชีพจร", ชีพจร: "ชีพจร",
};
export const THAI_COURSE: CourseLanguage = {
  cycleScheduleWarning: reason => `ตารางเวลายังไม่ชัดเจน: ไม่สามารถคำนวณวันในรอบ (${reason}) โปรดยืนยันหรือแก้ไขรอบโดยคงขนาดยาที่สั่งไว้`,
  conditionFindingName: (fallback, translations) => translations?.th ?? fallback,
  cycleDayOneDefinition: event => `นับ${event}เป็นวันที่ 1`,
  namedCycleTiming: (cycle, days, startDay, maximum) => {
    const clauses: string[] = [];
    if (startDay !== undefined) clauses.push(`เริ่มวันที่ ${startDay} ของ${cycle}`);
    if (days) clauses.push(`ใช้ในวันที่ ${days} ของ${cycle}`);
    if (maximum !== undefined) clauses.push(`ใช้ไม่เกิน ${maximum} วันต่อ${cycle}`);
    return clauses.join("; ");
  },
  unresolvedCycleTiming: (days, periodDays, cycles, anchor) => {
    const details = [
      ...(days ? ["วันที่ในรอบ " + days] : []),
      ...(periodDays !== undefined ? ["รอบละ " + periodDays + " วัน"] : []),
      ...(cycles !== undefined ? [cycles + " รอบ"] : []),
      ...(anchor ? ["วันเริ่มรอบ " + anchor] : [])
    ];
    return "ยังระบุเวลาในรอบไม่ได้" + (details.length ? " (" + details.join("; ") + ")" : "");
  },
  notPrefix: "ไม่ ",
  allSeparator: " และ ",
  anySeparator: " หรือ ",
  onlyIf: "เฉพาะเมื่อ",
  otherwise: "มิฉะนั้น",
  alternativeIntroducers:["ไม่เช่นนั้น"],
  unless: "เว้นแต่",
  exceptDates: "ยกเว้นวันที่",
  exceptWeekdays: "ยกเว้น",
  allowanceScope:{one:"กำหนดการให้ยารายการเดียวกัน:",pooled:"จำนวนรวมสำหรับกำหนดการให้ยาเหล่านี้:",total:"รวม",maximum:"ไม่เกิน",unit:"ครั้ง",units:"ครั้ง"},
  choicePrefix: "เลือกอย่างใดอย่างหนึ่ง: ",
  stageSeparator: " จากนั้น ",
  sequentialPhase(text, style) {
    return style === "long" && this.stageSeparator === " จากนั้น "
      ? " จากนั้น" + text : this.stageSeparator + text;
  },
  doseLabel: "ขนาดยาต่อครั้ง: ",
  applicationSites: (count) => "รวม " + count + " จุด",
  sharedSelectionFor: "ใช้ตัวเลือกเดียวกันสำหรับ",
  amountRoleNames: { ordered: "ที่สั่ง", calculated: "ที่คำนวณ" },
  amountRoleLabel: (kind, role, sourceRole) => {
    const label = kind === "dose" ? "ขนาดยา" : kind === "rate" ? "อัตราการให้ยา" : "ช่วงอัตราการให้ยา";
    return label + (role === "ordered" ? "ที่สั่ง" : role === "calculated" ? "ที่คำนวณ" : " (" + sourceRole + ")") + ": ";
  },
  occurrenceRuntimePrefix: "โดยให้ยานาน",
  rateLabel: "อัตราการให้ยา: ",
  rateRangeLabel: "ช่วงอัตราการให้ยา: ",
  carrierVolumeLabel: "ปริมาตรสารละลาย: ",
  unspecified: "ไม่ระบุค่า",
  withAuthoredDirections: (current, source) => (current.startsWith("ปัจจุบัน: ") ? current : "ปัจจุบัน: " + current) + "; ข้อความเดิม: " + source,
  treatmentStart: "เริ่มการรักษา",
  cycleStart: "จุดเริ่มต้นของแต่ละรอบ",
  incompleteInterpretation: "ข้อมูลบางส่วนเท่านั้น — ต้องตรวจสอบข้อจำกัดการใช้ยา",
  retainedStructure: "Structured FHIR data is retained",
  maxAdministrationLabel: "สูงสุดต่อครั้ง: ",
  maxLifetimeLabel: "สูงสุดตลอดชีวิต: ",
  maxPeriodLabel: "สูงสุด ",
  occurrenceCap: cap => {
    const u=UNITS[cap.periodUnit];
    const unit=u??cap.periodUnit;
    return `ไม่เกิน ${cap.max} ครั้งต่อ${cap.period===1?unit:" "+cap.period+" "+unit}`;
  },
  limitPeriod: (value, period, style) =>
    style === "short" ? value + " / " + period : value + "ต่อ " + period,
  maxDosageLabel: "สูงสุดตลอดคำสั่งการใช้ยานี้: ",
  courseLimitsLabel: "ตลอดแผนการใช้ยานี้: ",
  stageLimitsLabel: "ในขั้นตอนนี้: ",
  ifLimitExceeded: (action) => "หากเกินขีดจำกัด: " + action,
  eventWindow: (start, end) => `ระหว่าง${start.replace(/^พร้อม/u, "")}ถึง${end.replace(/^พร้อม/u, "")}`,
  weekdayName: (day) => THAI_DAY_NAMES[day] ?? day,
  measurementName: (name) => MEASUREMENT_NAMES[name] ?? name,
  lookupMeasurementName: (name) => MEASUREMENT_NAMES[name],
  joinList: (items) => joinLocalizedList(items,"และ"),
  timeUnit: (unit) => UNITS[unit],
  expression: (kind, detail) => `unevaluated ${kind} expression${detail ? ": " + detail : ""}`,
  upTo: (value) => "ไม่เกิน " + value,
  administrations: (frequency, period) => `ให้ยา ${frequency} ครั้ง${period ? "ต่อช่วง " + period : ""}`,
  dosingPeriod: (period) => `ช่วงเวลาการให้ยา ${period}`,
  periodContext: (period) => ` (รอบละ ${period})`,
  startsWithinPeriod: (offset, context) => `เริ่มให้ยาหลังเริ่มรอบ ${offset}${context}`,
  endsWithinPeriod: (offset, context) => `งดยาในช่วง ${offset}สุดท้ายของแต่ละรอบ${context}`,
  treatmentDayStart: "ต้นวันแรกของการรักษา",
  afterPreviousPhase: "หลังขั้นตอนก่อนหน้า",
  nextDayAfterPreviousPhase: "วันถัดจากวันสุดท้ายของขั้นตอนก่อนหน้า",
  previousPhaseEnd: "สิ้นสุดขั้นตอนก่อนหน้า",
  afterTreatmentStart: (offset) => `${offset}หลังเริ่มการรักษา`,
  relativeEvent: (offset, event, before) => `${offset}${before ? "ก่อน" : "หลัง"}${event ?? "เหตุการณ์"}`,
  relativeTimeLimit: (point, comparator) => ({
    "<": "ก่อนจุดเวลา ", "<=": "ไม่ช้ากว่าจุดเวลา ", ">": "หลังจุดเวลา ", ">=": "ไม่เร็วกว่าจุดเวลา "
  }[comparator]) + point,
  eventCourseBoundary: (event, start) => (start ? "ตั้งแต่" : "จนถึง") + (/^[a-z0-9]/i.test(event) ? " " : "") + event,
  calendarWindow: (start, end) =>
    start && end
      ? `ตั้งแต่${start}จนถึง${end}`
      : start
      ? `ตั้งแต่${start}เป็นต้นไป`
      : end
      ? `จนถึง${end}`
      : "",
  calendarEvents: (events) => "วันที่กำหนด: " + events.join(" และ "),
  dividedParts:count=>"แบ่งเป็น "+count+" ครั้ง",
  unresolvedDividedParts:c=>"แบ่งเป็น "+c.first+(c.kind==="choice"?" หรือ ":"-")+c.second+" ครั้ง",
  reviewTiming: (source, boundary) => boundary === "end"
    ? "ต้องตรวจสอบเวลาสิ้นสุด" + (source ? ": " + source : "")
    : (source ? sourceWords.cadenceReviewLead.th + " " + source : "ต้องตรวจสอบช่วงเวลาการใช้ยา"),
  dayRange: (first, last) => first === last ? `วันที่ ${first}` : `วันที่ ${first}–${last}`,
  fromDay: (first) => `ตั้งแต่วันที่ ${first} เป็นต้นไป`,
  throughDay: (last) => `ถึงวันที่ ${last}`,
  onTreatmentDays,
  noDoseDays: (first, last) => `งดยา${onTreatmentDays(first, last)}.`,
  noDoseWindow: (start, end) => `งดยาตั้งแต่${start}จนถึง${end}.`,
  unresolvedPhaseCount: "ยังไม่ระบุจำนวนครั้งที่ทำซ้ำระยะนี้",
  phaseCount: (count) => `ทำขั้นตอนนี้ทั้งหมด ${count} ครั้ง`,
  repeatCount: (count) => `จำนวน ${count} รอบ`,
  repeatCycle: (interval, exact, count, pause) => {
    if (count === 1) return exact ? `ใช้แผนการใช้ยานี้รวม 1 รอบ (ระยะรอบการใช้ยา: ${interval}).`
      : `รวม 1 รอบ; ระยะรอบการใช้ยา: ${interval}.`;
    const iterations = count === undefined ? "" : ` รวม ${count} รอบ (นับรวมรอบแรก)`;
    return exact
      ? pause ? `จากนั้นเว้นยา ${pause} แล้วทำซ้ำทุก ${interval}${iterations}.`
        : `ทำซ้ำแผนการใช้ยานี้ทุก ${interval}${iterations} (นับระยะเวลาจากจุดเริ่มต้นของแต่ละรอบ).`
      : `ระยะรอบการใช้ยา: ${interval}${iterations}.`;
  },
};

/** Native clause timing wording; shared formatting supplies resolved clock shifts. */
export const THAI_CLAUSE_TIMING = {
  repeatInterval: (count: number, period: string) => (count === 1 ? "" : count + " ครั้ง ") + "ทุก " + period,
  sharedAdministration: (body: string, total?: string) => `ตารางให้ยาที่ใช้ข้อจำกัดร่วมกัน${total ? " และ" + total + "รวมทั้งชุด" : ""}: ${body}`,
  clockWindow: (start: string, end: string, inclusive: boolean) =>
    `เฉพาะช่วงเวลา ${start}–${end}${inclusive ? "" : " (ไม่รวมเวลาสิ้นสุด)"}`,
  unmeasuredClockWindow: (start: string, end: string) => `เวลา ${start} นาฬิกา ถึง ${end} นาฬิกา`,
  offset: (minutes: number) => (minutes < 0 ? "เร็วกว่าเวลาเดิมแต่ละครั้ง " : "ช้ากว่าเวลาเดิมแต่ละครั้ง ") + Math.abs(minutes) + " นาที",
  dayShift: (days: number) => days === 1 ? "ในวันถัดไป" : days === -1 ? "ในวันก่อนหน้า"
    : (days < 0 ? "ก่อนรอบต้นทาง " : "หลังรอบต้นทาง ") + Math.abs(days) + " วัน"
};
