/** Thai course wording. Keep locale realization separate from shared
 * interval/count/condition semantics; this is a facet of SigLocalization. */
import type { CourseLanguage } from "../../localization";
import { elapsedTimeText, joinLocalizedList } from "../../utils/text";
import { thaiText } from "../../utils/text";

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
// Only stock singular periods lose the numeral. Preserve qualified and custom periods.
const SINGLE_PERIODS = new Map<string, string>();
for (const code of Object.keys(UNITS)) SINGLE_PERIODS.set("1 " + UNITS[code], UNITS[code]);
const MEASUREMENT_NAMES: Readonly<Record<string, string>> = {
  bp: "BP", sbp: "SBP", dbp: "DBP", hr: "HR", spo2: "SpO2",
  "peak flow": "ค่าอัตราการไหลสูงสุดขณะหายใจออก", pef: "PEF",
  weight: "น้ำหนัก", "body weight": "น้ำหนักตัว", "heart rate": "อัตราการเต้นของหัวใจ", inr: "INR",
  pulse: "ชีพจร", ชีพจร: "ชีพจร", temperature: "อุณหภูมิ",
  "blood pressure": "ความดันโลหิต", ความดัน: "ความดัน", ความดันโลหิต: "ความดันโลหิต", glucose: "ระดับน้ำตาล",
  "blood glucose": "ระดับน้ำตาลในเลือด", "blood sugar": "ระดับน้ำตาลในเลือด", bg: "ระดับน้ำตาลในเลือด",
};
// A subject precedes the negator in Thai. Some negative findings already
// contain a negative verb, so their opposites need their own wording.
const ABSENT_STATE: Readonly<Record<string, string>> = {
  "ตื่นอยู่": "ผู้ป่วยไม่ตื่น", "ยังตื่นอยู่": "หลับแล้ว", "หลับอยู่": "ไม่ได้หลับอยู่",
  "ไม่ได้รับประทานอาหาร": "รับประทานอาหาร", "รับประทานอาหารไม่ได้": "รับประทานอาหารได้",
  "สารละลายข้นเกินไป": "สารละลายไม่ข้นเกินไป", "ผิวหนังมีแผล": "ผิวหนังไม่มีแผล",
  "ผิวหนังติดเชื้อ": "ผิวหนังไม่ติดเชื้อ", "น้ำมูกไหล": "ไม่มีน้ำมูกไหล",
  "นอนไม่หลับ": "ไม่มีอาการนอนไม่หลับ", "สมาธิไม่ดี": "ไม่มีปัญหาเรื่องสมาธิ",
  "ปัสสาวะไม่ออก": "ไม่มีอาการปัสสาวะไม่ออก", "กลั้นปัสสาวะไม่อยู่": "ไม่มีอาการกลั้นปัสสาวะไม่อยู่",
  "ประจำเดือนไม่มา": "ประจำเดือนมา", "ได้ยินลดลง": "การได้ยินไม่ลดลง",
  "ตกขาว": "ไม่มีตกขาว", "เลือดออกผิดปกติทางช่องคลอด": "ไม่มีเลือดออกผิดปกติทางช่องคลอด",
};

export const THAI_COURSE: CourseLanguage = {
  cycleScheduleWarning: reason => `ตารางเวลายังไม่ชัดเจน: ไม่สามารถคำนวณวันในรอบ (${reason}) โปรดยืนยันหรือแก้ไขรอบโดยคงขนาดยาที่สั่งไว้`,
  dailyPositionConflict: kind => ({
    clocks: "ตารางเวลายังไม่ชัดเจน (frequency-clock-count-conflict) มีเวลารับยาที่ต่างกันมากกว่าจำนวนครั้งต่อวันที่กำหนด โปรดยืนยันเวลาหรือจำนวนครั้งต่อวันก่อนคำนวณ",
    mixed: "ตารางเวลายังไม่ชัดเจน (frequency-clock-count-conflict) มีเวลารับยาและเหตุการณ์อิสระมากกว่าจำนวนครั้งต่อวันที่กำหนด โปรดยืนยันเวลาและเหตุการณ์ก่อนคำนวณ",
    events: "ตารางเวลายังไม่ชัดเจน (frequency-clock-count-conflict) มีเหตุการณ์ในแต่ละวันมากกว่าจำนวนครั้งที่กำหนด โปรดยืนยันเหตุการณ์หรือจำนวนครั้งต่อวันก่อนคำนวณ",
  })[kind],
  conditionClause(administration, lead, body) {
    const condition = lead === THAI_COURSE.onlyIf || lead === THAI_COURSE.unless
      ? thaiText`${lead}${body}` : lead + " " + body;
    return (administration ? administration + " " : "") + condition;
  },
  conditionFindingName: (fallback, translations) => translations?.th ?? fallback,
  cycleDayOneDefinition: event => thaiText`นับ${event}เป็นวันที่ 1`,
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
  negateConditionFinding(name, words) {
    if (words.conditionFindingName !== THAI_COURSE.conditionFindingName ||
        words.notPrefix !== THAI_COURSE.notPrefix || !/^[ก-๛]/u.test(name)) return undefined;
    if (ABSENT_STATE[name]) return ABSENT_STATE[name];
    if (name.startsWith("แพทย์สั่ง")) return name.replace("แพทย์สั่ง", "แพทย์ไม่ได้สั่ง");
    if (/^(?:ตาแห้ง|ตาแดง|ตามัว|ช่องคลอดแห้ง|ผิวแห้ง|ปากแห้ง|น้ำหนักลด|หูอื้อ|เสียงแหบ|อุจจาระดำ|ประจำเดือนออกมาก)$/u.test(name))
      return name.replace(/^(ตา|ช่องคลอด|ผิว|ปาก|น้ำหนัก|หู|เสียง|อุจจาระ|ประจำเดือน)/u, "$1ไม่");
    if (/^(?:น้ำตาไหล|บ้านหมุน|ประสาทหลอน|เหนื่อยหรือหายใจลำบาก|เมารถหรือเมาเรือ|หายใจมีเสียงหวีด)$/u.test(name))
      return "ไม่มีอาการ" + name;
    if (/^(?:อดอาหาร|ให้นมบุตร|รับประทาน)/u.test(name)) return "ไม่ได้" + name;
    return "ไม่" + name;
  },
  notPrefix: "ไม่ ",
  allSeparator: " และ ",
  anySeparator: " หรือ ",
  onlyIf: "เฉพาะเมื่อ",
  unless: "เว้นแต่",
  onlyAtTime: "เฉพาะ",
  exceptAtTime: "ยกเว้น",
  exceptDates: "ยกเว้นวันที่",
  exceptWeekdays: "ยกเว้น",
  choicePrefix: "เลือกอย่างใดอย่างหนึ่ง: ",
  // A bare conjunction can extend the preceding condition. Keep the
  // clause boundary and conjunction together inside the same phase.
  nextDaySequence: { transition: " จากนั้นวันถัดไป ", memberSeparator: "; และ " },
  stageSeparator: " จากนั้น ",
  sequentialPhase(text, style) {
    return style === "long" && this.stageSeparator === " จากนั้น "
      ? thaiText` จากนั้น${text}` : this.stageSeparator + text;
  },
  doseLabel: "ขนาดยาต่อครั้ง: ",
  applicationSites: (count) => "รวม " + count + " จุด",
  sharedSelectionFor: "ใช้ตัวเลือกเดียวกันสำหรับ",
  amountRoleNames: { ordered: "ที่สั่ง", calculated: "ที่คำนวณ" },
  amountRoleLabel: (kind, role, sourceRole) => {
    const label = kind === "dose" ? "ขนาดยา" : kind === "rate" ? "อัตราการให้ยา" : "ช่วงอัตราการให้ยา";
    return label + (role === "ordered" ? "ที่สั่ง" : role === "calculated" ? "ที่คำนวณ" : " (" + sourceRole + ")") + ": ";
  },
  rateLabel: "อัตราการให้ยา: ",
  rateRangeLabel: "ช่วงอัตราการให้ยา: ",
  carrierVolumeLabel: "ปริมาตรสารละลาย: ",
  unspecified: "ไม่ระบุค่า",
  withAuthoredDirections: (current, source) => (current.startsWith("ปัจจุบัน: ") ? current : "ปัจจุบัน: " + current) +
    (current.endsWith(".") ? " ข้อความเดิม: " : "; ข้อความเดิม: ") + source,
  treatmentStart: "เริ่มการรักษา",
  cycleStart: "จุดเริ่มต้นของแต่ละรอบ",
  incompleteInterpretation: "ข้อมูลบางส่วนเท่านั้น — ต้องตรวจสอบข้อจำกัดการใช้ยา",
  retainedStructure: "Structured FHIR data is retained",
  maxAdministrationLabel: "สูงสุดต่อครั้ง: ",
  maxLifetimeLabel: "สูงสุดตลอดชีวิต: ",
  maxPeriodLabel: "สูงสุด ",
  limitPeriod: (value, period, style) =>
    style === "short" ? value + " / " + period : thaiText`${value}ต่อ${SINGLE_PERIODS.get(period) ?? period}`,
  maxDosageLabel: "สูงสุดตลอดคำสั่งการใช้ยานี้: ",
  courseLimitsLabel: "ตลอดแผนการใช้ยานี้: ",
  stageLimitsLabel: "ในขั้นตอนนี้: ",
  ifLimitExceeded: (action) => "หากเกินขีดจำกัด: " + action,
  eventWindow: (start, end) => thaiText`ระหว่าง${start.replace(/^(?:พร้อม|หลัง(?=ตื่นนอน))/u, "")}ถึง${end.replace(/^(?:พร้อม|หลัง(?=ตื่นนอน))/u, "")}`,
  weekdayName: (day) => THAI_DAY_NAMES[day] ?? day,
  measurementName: (name) => MEASUREMENT_NAMES[name] ?? name,
  lookupMeasurementName: (name) => MEASUREMENT_NAMES[name],
  joinList: (items) => joinLocalizedList(items,"และ"),
  timeUnitLabels: UNITS,
  timeUnit: (unit) => UNITS[unit],
  expression: (kind, detail) => (kind === "dose" ? "ยังคำนวณขนาดยาไม่ได้" : "ยังคำนวณค่าไม่ได้ (" + kind + ")") + (detail ? ": " + detail : ""),
  upTo: (value) => "ไม่เกิน " + value,
  administrations: (frequency, period) => `ให้ยา ${frequency} ครั้ง${period ? "ต่อ" + (SINGLE_PERIODS.get(period) ?? "ช่วง " + period) : ""}`,
  dosingPeriod: (period) => `ช่วงเวลาการให้ยา ${period}`,
  periodContext: (period) => ` (รอบละ ${period})`,
  startsWithinPeriod: (offset, context) => `เริ่มให้ยาหลังเริ่มรอบ ${offset}${context}`,
  endsWithinPeriod: (offset, context) => thaiText`งดยาในช่วง ${offset}สุดท้ายของแต่ละรอบ${context}`,
  treatmentDayStart: "ต้นวันแรกของการรักษา",
  afterPreviousPhase: "หลังขั้นตอนก่อนหน้า",
  nextDayAfterPreviousPhase: "วันถัดจากวันสุดท้ายของขั้นตอนก่อนหน้า",
  previousPhaseEnd: "สิ้นสุดขั้นตอนก่อนหน้า",
  afterTreatmentStart: (offset) => thaiText`${offset}หลังเริ่มการรักษา`,
  relativeEvent: (offset, event, before) => thaiText`${offset}${before ? "ก่อน" : "หลัง"}${event ?? "เหตุการณ์"}`,
  relativeTimeLimit: (point, comparator) => ({
    "<": "ก่อนจุดเวลา ", "<=": "ไม่ช้ากว่าจุดเวลา ", ">": "หลังจุดเวลา ", ">=": "ไม่เร็วกว่าจุดเวลา "
  }[comparator]) + point,
  from: (point) => thaiText`ตั้งแต่${point}`,
  calendarWindow: (start, end) => {
    const from = start && (/^(?:ตั้งแต่|เมื่อถึง)/u.test(start) ? start : thaiText`ตั้งแต่${start}`);
    const until = end && (end.startsWith("จนถึง") ? end : thaiText`จนถึง${end}`);
    return from && until ? from + " " + until : from ? thaiText`${from}เป็นต้นไป` : until || "";
  },
  calendarEvents: (events) => "วันที่กำหนด: " + events.join(" และ "),
  reviewTiming: (source, boundary) => boundary === "end"
    ? "ต้องตรวจสอบเวลาสิ้นสุด" + (source ? ": " + source : "")
    : (source ? "ต้องตรวจสอบช่วงเวลา: " + source : "ต้องตรวจสอบช่วงเวลาการใช้ยา"),
  dayRange: (first, last, context) => first === last
    ? first === 2 && context === "next-day" ? "ในวันถัดไป (เฉพาะวันที่ 2)" : "เฉพาะวันที่ " + first
    : `วันที่ ${first}–${last}`,
  fromDay: (first) => `ตั้งแต่วันที่ ${first} เป็นต้นไป`,
  throughDay: (last) => `ถึงวันที่ ${last}`,
  noDoseDays: (first, last) => first === last ? "งดยาในวันที่ " + first + "." : `งดยาในวันที่ ${first}–${last}.`,
  noDoseWindow: (start, end) => thaiText`งดยาตั้งแต่${start} จนถึง${end}.`,
  unresolvedPhaseCount: "ยังไม่ระบุจำนวนครั้งที่ทำซ้ำระยะนี้",
  phaseCount: (count) => `ทำขั้นตอนนี้ทั้งหมด ${count} ครั้ง`,
  repeatCount: (count) => `จำนวน ${count} รอบ`,
  repeatCycle: (interval, exact, count, pause) => {
    if (count === 1) return exact ? `ใช้แผนการใช้ยานี้รวม 1 รอบ (ระยะรอบการใช้ยา: ${interval}).`
      : `รวม 1 รอบ; ระยะรอบการใช้ยา: ${interval}.`;
    const iterations = count === undefined ? "" : ` รวม ${count} รอบ (นับรวมรอบแรก)`;
    return exact
      ? (pause ? `จากนั้นเว้นยา ${pause} แล้วทำซ้ำ` : "ทำซ้ำแผนการใช้ยานี้") +
        `ทุก ${interval}${iterations} (นับระยะเวลาจากจุดเริ่มต้นของแต่ละรอบ).`
      : `ระยะรอบการใช้ยา: ${interval}${iterations}.`;
  },
};

/** Native clause timing wording; shared formatting supplies resolved clock shifts. */
export const THAI_CLAUSE_TIMING = {
  sharedAdministration: (body: string, total?: string) => total ? thaiText`${total}รวมทั้งชุด: ${body}` : body,
  clockWindow: (start: string, end: string, inclusive: boolean) =>
    `เฉพาะช่วงเวลา ${start}–${end}${inclusive ? "" : " (ไม่รวมเวลาสิ้นสุด)"}`,
  offset: (minutes: number) => (minutes < 0 ? "เร็วกว่าเวลาเดิมแต่ละครั้ง " : "ช้ากว่าเวลาเดิมแต่ละครั้ง ") +
    elapsedTimeText(minutes, THAI_COURSE.timeUnit),
  delayAfterDose: (minutes: number) => "หลังจากครั้งก่อนหน้า " + elapsedTimeText(minutes, THAI_COURSE.timeUnit),
  dayShift: (days: number) => days === 1 ? "ในวันถัดไป" : days === -1 ? "ในวันก่อนหน้า"
    : (days < 0 ? "ก่อนรอบต้นทาง " : "หลังรอบต้นทาง ") + Math.abs(days) + " วัน",
  provisional: "เวลายังไม่ยืนยัน กรุณาตรวจสอบก่อนใช้"
};
