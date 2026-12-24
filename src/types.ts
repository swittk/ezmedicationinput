import type { SigTranslationConfig } from "./i18n";
import type { CanonicalBoundary } from "./canonical/course";

export interface FhirCoding {
  id?: string;
  system?: string;
  _system?: FhirPrimitiveElement;
  /** Terminology edition used to define this code. */
  version?: string;
  _version?: FhirPrimitiveElement;
  code?: string;
  _code?: FhirPrimitiveElement;
  display?: string;
  userSelected?: boolean;
  _userSelected?: FhirPrimitiveElement;
  extension?: FhirExtension[];
  _display?: FhirPrimitiveElement;
  i18n?: Record<string, string>;
}

export interface FhirR6Coding extends Omit<FhirCoding,
  "extension" | "_system" | "_version" | "_code" | "_display" | "_userSelected">, FhirR6Element {
  _system?: FhirR6PrimitiveElement;
  _version?: FhirR6PrimitiveElement;
  _code?: FhirR6PrimitiveElement;
  _display?: FhirR6PrimitiveElement;
  _userSelected?: FhirR6PrimitiveElement;
}

export interface FhirCodeableConcept {
  id?: string;
  coding?: FhirCoding[];
  text?: string;
  extension?: FhirExtension[];
  _text?: FhirPrimitiveElement;
}

export interface FhirR6CodeableConcept extends Omit<FhirCodeableConcept,
  "extension" | "coding" | "_text">, FhirR6Element {
  coding?: FhirR6Coding[];
  _text?: FhirR6PrimitiveElement;
}

/** Valid wire choices outside medication semantics are retained as opaque data.
 * Declared interpreted choices below keep their destination-specific types. */
type FhirOpaqueExtensionValues = Partial<Record<
  "valueBase64Binary" | "valueId" | "valueInteger64" | "valueOid" | "valueUuid" |
  "valueAddress" | "valueAnnotation" | "valueAttachment" |
  "valueHumanName" | "valueMoney" |
  "valueRatioRange" | "valueSampledData" | "valueSignature" | "valueContactDetail" |
  "valueDataRequirement" | "valueParameterDefinition" | "valueRelatedArtifact" |
  "valueTriggerDefinition" | "valueUsageContext" | "valueAvailability" |
  "valueExtendedContactDetail" | "valueDosage" | "valueMeta", unknown>>;

export interface FhirExtension extends FhirOpaqueExtensionValues {
  id?: string;
  url: string;
  extension?: FhirExtension[];
  valueCode?: string;
  _valueCode?: FhirPrimitiveElement;
  valueString?: string;
  _valueString?: FhirPrimitiveElement;
  valueMarkdown?: string;
  _valueMarkdown?: FhirPrimitiveElement;
  valueDate?: string;
  _valueDate?: FhirPrimitiveElement;
  valueBoolean?: boolean;
  _valueBoolean?: FhirPrimitiveElement;
  valueInteger?: number;
  _valueInteger?: FhirPrimitiveElement;
  valueDecimal?: number;
  _valueDecimal?: FhirPrimitiveElement;
  valueQuantity?: FhirQuantity;
  valueAge?: FhirQuantity;
  valueCount?: FhirQuantity;
  valueDistance?: FhirQuantity;
  valueDuration?: FhirQuantity;
  valueCoding?: FhirCoding;
  valueCodeableConcept?: FhirCodeableConcept;
  valueUri?: string;
  _valueUri?: FhirPrimitiveElement;
  valueUrl?: string;
  _valueUrl?: FhirPrimitiveElement;
  valueCanonical?: string;
  _valueCanonical?: FhirPrimitiveElement;
  valueDateTime?: string;
  _valueDateTime?: FhirPrimitiveElement;
  valueInstant?: string;
  _valueInstant?: FhirPrimitiveElement;
  valueTime?: string;
  _valueTime?: FhirPrimitiveElement;
  valuePositiveInt?: number;
  _valuePositiveInt?: FhirPrimitiveElement;
  valueUnsignedInt?: number;
  _valueUnsignedInt?: FhirPrimitiveElement;
  _valueBase64Binary?: FhirPrimitiveElement;
  _valueId?: FhirPrimitiveElement;
  _valueInteger64?: FhirPrimitiveElement;
  _valueOid?: FhirPrimitiveElement;
  _valueUuid?: FhirPrimitiveElement;
  valueRange?: FhirRange;
  valueRatio?: FhirRatio;
  valuePeriod?: FhirPeriod;
  valueExpression?: FhirExpression;
  valueReference?: NonNullable<FhirCodeableReference["reference"]>;
  valueCodeableReference?: FhirCodeableReference;
  valueTiming?: FhirTiming;
  valueIdentifier?: FhirReference["identifier"];
  /** Retained ContactPoint content is opaque to medication semantics. */
  valueContactPoint?: Record<string, unknown>;
}

/** R6 Extension values retain their native datatype contracts. */
export interface FhirR6Extension extends Omit<FhirExtension, "extension" | "valueQuantity" | "valueAge" | "valueCount" | "valueDistance" | "valueDuration" | "valueRatio" | "valueTiming" | "valueReference" | "valueCodeableReference" |
  "valueCoding" | "valueCodeableConcept" | "valueRange" | "valueExpression" | "valuePeriod" | "valueIdentifier" |
  "_valueCode" | "_valueString" | "_valueMarkdown" | "_valueDecimal" | "_valueDate" | "_valueTime" | "_valueInteger" | "_valueBoolean" |
  "_valueUri" | "_valueUrl" | "_valueCanonical" | "_valueDateTime" | "_valueInstant" | "_valuePositiveInt" | "_valueUnsignedInt" |
  "_valueBase64Binary" | "_valueId" | "_valueInteger64" | "_valueOid" | "_valueUuid"> {
  _valueBoolean?: FhirR6PrimitiveElement;
  _valueCode?: FhirR6PrimitiveElement;
  _valueString?: FhirR6PrimitiveElement;
  _valueMarkdown?: FhirR6PrimitiveElement;
  _valueDecimal?: FhirR6PrimitiveElement;
  _valueDate?: FhirR6PrimitiveElement;
  _valueTime?: FhirR6PrimitiveElement;
  _valueInteger?: FhirR6PrimitiveElement;
  _valueUri?: FhirR6PrimitiveElement;
  _valueUrl?: FhirR6PrimitiveElement;
  _valueCanonical?: FhirR6PrimitiveElement;
  _valueDateTime?: FhirR6PrimitiveElement;
  _valueInstant?: FhirR6PrimitiveElement;
  _valuePositiveInt?: FhirR6PrimitiveElement;
  _valueUnsignedInt?: FhirR6PrimitiveElement;
  _valueBase64Binary?: FhirR6PrimitiveElement;
  _valueId?: FhirR6PrimitiveElement;
  _valueInteger64?: FhirR6PrimitiveElement;
  _valueOid?: FhirR6PrimitiveElement;
  _valueUuid?: FhirR6PrimitiveElement;
  extension?: FhirR6Extension[];
  valueQuantity?: FhirR6Quantity;
  valueAge?: FhirR6Quantity;
  valueCount?: FhirR6Quantity;
  valueDistance?: FhirR6Quantity;
  valueDuration?: FhirR6Quantity;
  valueCoding?: FhirR6Coding;
  valueCodeableConcept?: FhirR6CodeableConcept;
  valueRange?: FhirR6Range;
  valueExpression?: FhirR6Expression;
  valueRatio?: FhirR6Ratio;
  valuePeriod?: FhirR6Period;
  valueTiming?: FhirR6Timing;
  valueReference?: FhirR6Reference;
  valueIdentifier?: FhirR6Reference["identifier"];
  valueCodeableReference?: FhirR6CodeableReference;
  /** R6-only content retained without interpreting virtual service metadata. */
  valueVirtualServiceDetail?: unknown;
  /** Retained ContactPoint content is opaque to medication semantics. */
  valueContactPoint?: Record<string, unknown>;
}

export interface FhirR6Element extends Omit<FhirElement, "extension"> {
  extension?: FhirR6Extension[];
}
export interface FhirR6BackboneElement extends FhirR6Element {
  modifierExtension?: FhirR6Extension[];
}

export interface FhirElement {
  id?: string;
  extension?: FhirExtension[];
}

export interface FhirBackboneElement extends FhirElement {
  modifierExtension?: FhirExtension[];
}

/** FHIR primitive metadata can carry both Element.id and extensions. */
export type FhirPrimitiveElement = FhirElement;
/** R6 primitive companions carry the same R6 Extension choices as their owner. */
export type FhirR6PrimitiveElement = FhirR6Element;

export interface FhirQuantity extends FhirElement {
  value?: number;
  /** FHIR R5 Quantity comparator. 'ad' was added in R5. */
  comparator?: "<" | "<=" | ">=" | ">" | "ad";
  _comparator?: FhirPrimitiveElement;
  unit?: string;
  system?: string;
  code?: string;
  /** Primitive Element metadata is valid on every FHIR Quantity specialization. */
  _value?: FhirPrimitiveElement;
  _unit?: FhirPrimitiveElement;
  _system?: FhirPrimitiveElement;
  _code?: FhirPrimitiveElement;
}

export type DoseUnitKind =
  | "metric"
  | "biologic_unit"
  | "counted_presentation"
  | "device_actuation"
  | "infusion_rate"
  | "product_specific_amount"
  | "length_of_product"
  | "body_area_proxy"
  | "qualitative_amount";

export type DoseUnitApproximationConfidence =
  | "exact"
  | "approximate"
  | "product_specific";

export interface DoseUnitApproximation {
  value: number;
  unit: string;
  confidence: DoseUnitApproximationConfidence;
  basis: string;
  source?: string;
}

export interface DoseUnitTerminologyEntry {
  unit: string;
  kind: DoseUnitKind;
  aliases?: string[];
  /**
   * Defaults to true. Use false for terminology entries such as infusion-rate
   * units that should be exposed to consumers but must not be accepted as a
   * doseQuantity unit until rateQuantity parsing is implemented.
   */
  parseAsDose?: boolean;
  approximateQuantity?: DoseUnitApproximation;
}

export interface DoseUnitSemantics {
  unit: string;
  kind: DoseUnitKind;
  parseAsDose?: boolean;
  approximateQuantity?: DoseUnitApproximation;
}

export interface EstimatedQuantity extends FhirQuantity {
  confidence?: DoseUnitApproximationConfidence;
  basis?: string;
  source?: string;
}

/** FHIR SimpleQuantity: Quantity with the comparator constrained to absent. */
export type FhirSimpleQuantity = Omit<FhirQuantity, "comparator" | "_comparator"> & {
  comparator?: never;
  _comparator?: never;
};

/** FHIR R6 also supports the approximate (~) comparator in general Quantity. */
export type FhirR6Quantity = Omit<FhirQuantity,
  "extension" | "comparator" | "_comparator" | "_value" | "_unit" | "_system" | "_code"> & FhirR6Element & {
  comparator?: FhirQuantity["comparator"] | "~";
  _comparator?: FhirR6PrimitiveElement;
  _value?: FhirR6PrimitiveElement;
  _unit?: FhirR6PrimitiveElement;
  _system?: FhirR6PrimitiveElement;
  _code?: FhirR6PrimitiveElement;
};
export type FhirR6SimpleQuantity = Omit<FhirR6Quantity, "comparator" | "_comparator"> & {
  comparator?: never;
  _comparator?: never;
};

export interface FhirRange extends FhirElement {
  low?: FhirSimpleQuantity;
  high?: FhirSimpleQuantity;
}

export interface FhirR6Range extends FhirR6Element {
  low?: FhirR6SimpleQuantity;
  high?: FhirR6SimpleQuantity;
}

export interface FhirRatio extends FhirElement {
  numerator?: FhirQuantity;
  denominator?: FhirSimpleQuantity;
}

/** R6 Ratio uses native R6 annotations; only its numerator permits a comparator. */
export interface FhirR6Ratio extends FhirR6Element {
  numerator?: FhirR6Quantity;
  denominator?: FhirR6SimpleQuantity;
}

/**
 * Follows https://build.fhir.org/valueset-event-timing.html
 * Real-world event relating to the schedule.
 */
export enum EventTiming {
  "Before Sleep" = "HS",
  Wake = "WAKE",
  Meal = "C",
  Breakfast = "CM",
  Lunch = "CD",
  Dinner = "CV",
  "Before Meal" = "AC",
  "Before Breakfast" = "ACM",
  "Before Lunch" = "ACD",
  "Before Dinner" = "ACV",
  "After Meal" = "PC",
  "After Breakfast" = "PCM",
  "After Lunch" = "PCD",
  "After Dinner" = "PCV",
  Morning = "MORN",
  "Early Morning" = "MORN.early",
  "Late Morning" = "MORN.late",
  Noon = "NOON",
  Afternoon = "AFT",
  "Early Afternoon" = "AFT.early",
  "Late Afternoon" = "AFT.late",
  Evening = "EVE",
  "Early Evening" = "EVE.early",
  "Late Evening" = "EVE.late",
  Night = "NIGHT",
  "After Sleep" = "PHS",
  Immediate = "IMD"
}

/**
 * SNOMED CT route codes aligned with the official "route of administration values" value set.
 * Keeping the enumeration exhaustive ensures downstream consumers can rely on strong typing.
 */
export enum SNOMEDCTRouteCodes {
  "Topical route" = "6064005",
  "Otic route" = "10547007",
  "Intra-articular route" = "12130007",
  "Per vagina" = "16857009",
  "Oral route" = "26643006",
  "Subcutaneous route" = "34206005",
  "Per rectum" = "37161004",
  "Intraluminal route" = "37737002",
  "Sublingual route" = "37839007",
  "Intraperitoneal route" = "38239002",
  "Transdermal route" = "45890007",
  "Nasal route" = "46713006",
  "Intravenous route" = "47625008",
  "Buccal route" = "54471007",
  "Ophthalmic route" = "54485002",
  "Intra-arterial route" = "58100008",
  "Intramedullary route" = "60213007",
  "Intrauterine route" = "62226000",
  "Intrathecal route" = "72607000",
  "Intramuscular route" = "78421000",
  "Urethral route" = "90028008",
  "Gastrostomy route" = "127490009",
  "Jejunostomy route" = "127491008",
  "Nasogastric route" = "127492001",
  "Dental use" = "372449004",
  "Endocervical use" = "372450004",
  "Endosinusial use" = "372451000",
  "Endotracheopulmonary use" = "372452007",
  "Extra-amniotic use" = "372453002",
  "Gastroenteral use" = "372454008",
  "Gingival use" = "372457001",
  "Intraamniotic use" = "372458006",
  "Intrabursal use" = "372459003",
  "Intracardiac use" = "372460008",
  "Intracavernous use" = "372461007",
  "Intracervical route (qualifier value)" = "372462000",
  "Intracoronary use" = "372463005",
  "Intradermal use" = "372464004",
  "Intradiscal use" = "372465003",
  "Intralesional use" = "372466002",
  "Intralymphatic use" = "372467006",
  "Intraocular use" = "372468001",
  "Intrapleural use" = "372469009",
  "Intrasternal use" = "372470005",
  "Intravesical use" = "372471009",
  "Ocular route (qualifier value)" = "372472002",
  "Oromucosal use" = "372473007",
  "Periarticular use" = "372474001",
  "Perineural use" = "372475000",
  "Subconjunctival use" = "372476004",
  "Transmucosal route (qualifier value)" = "404815008",
  "Intratracheal route (qualifier value)" = "404818005",
  "Intrabiliary route (qualifier value)" = "404819002",
  "Epidural route (qualifier value)" = "404820008",
  "Suborbital route (qualifier value)" = "416174007",
  "Caudal route (qualifier value)" = "417070009",
  "Intraosseous route (qualifier value)" = "417255000",
  "Intrathoracic route (qualifier value)" = "417950001",
  "Enteral route (qualifier value)" = "417985001",
  "Intraductal route (qualifier value)" = "417989007",
  "Intratympanic route (qualifier value)" = "418091004",
  "Intravenous central route (qualifier value)" = "418114005",
  "Intramyometrial route (qualifier value)" = "418133000",
  "Gastro-intestinal stoma route (qualifier value)" = "418136008",
  "Colostomy route (qualifier value)" = "418162004",
  "Periurethral route (qualifier value)" = "418204005",
  "Intracoronal route (qualifier value)" = "418287000",
  "Retrobulbar route (qualifier value)" = "418321004",
  "Intracartilaginous route (qualifier value)" = "418331006",
  "Intravitreal route (qualifier value)" = "418401004",
  "Intraspinal route (qualifier value)" = "418418000",
  "Orogastric route (qualifier value)" = "418441008",
  "Transurethral route (qualifier value)" = "418511008",
  "Intratendinous route (qualifier value)" = "418586008",
  "Intracorneal route (qualifier value)" = "418608002",
  "Oropharyngeal route (qualifier value)" = "418664002",
  "Peribulbar route (qualifier value)" = "418722009",
  "Nasojejunal route (qualifier value)" = "418730005",
  "Fistula route (qualifier value)" = "418743005",
  "Surgical drain route (qualifier value)" = "418813001",
  "Intracameral route (qualifier value)" = "418821007",
  "Paracervical route (qualifier value)" = "418851001",
  "Intrasynovial route (qualifier value)" = "418877009",
  "Intraduodenal route (qualifier value)" = "418887008",
  "Intracisternal route (qualifier value)" = "418892005",
  "Intratesticular route (qualifier value)" = "418947002",
  "Intracranial route (qualifier value)" = "418987007",
  "Tumour cavity route" = "419021003",
  "Paravertebral route (qualifier value)" = "419165009",
  "Intrasinal route (qualifier value)" = "419231003",
  "Transcervical route (qualifier value)" = "419243002",
  "Subtendinous route (qualifier value)" = "419320008",
  "Intraabdominal route (qualifier value)" = "419396008",
  "Subgingival route (qualifier value)" = "419601003",
  "Intraovarian route (qualifier value)" = "419631009",
  "Ureteral route (qualifier value)" = "419684008",
  "Peritendinous route (qualifier value)" = "419762003",
  "Intrabronchial route (qualifier value)" = "419778001",
  "Intraprostatic route (qualifier value)" = "419810008",
  "Submucosal route (qualifier value)" = "419874009",
  "Surgical cavity route (qualifier value)" = "419894000",
  "Ileostomy route (qualifier value)" = "419954003",
  "Intravenous peripheral route (qualifier value)" = "419993007",
  "Periosteal route (qualifier value)" = "420047004",
  "Esophagostomy route" = "420163009",
  "Urostomy route (qualifier value)" = "420168000",
  "Laryngeal route (qualifier value)" = "420185003",
  "Intrapulmonary route (qualifier value)" = "420201002",
  "Mucous fistula route (qualifier value)" = "420204005",
  "Nasoduodenal route (qualifier value)" = "420218003",
  "Body cavity route" = "420254004",
  "A route that begins within a non-pathologic hollow cavity, such as that of the abdominal cavity or uterus." = "420254004",
  "Intraventricular route - cardiac (qualifier value)" = "420287000",
  "Intracerebroventricular route (qualifier value)" = "420719007",
  "Percutaneous route (qualifier value)" = "428191002",
  "Interstitial route (qualifier value)" = "429817007",
  "Intraesophageal route (qualifier value)" = "445752009",
  "Intragingival route (qualifier value)" = "445754005",
  "Intravascular route (qualifier value)" = "445755006",
  "Intradural route (qualifier value)" = "445756007",
  "Intragastric route (qualifier value)" = "445768003",
  "Intrapericardial route (qualifier value)" = "445771006",
  "Intralingual route (qualifier value)" = "445913005",
  "Intrahepatic route (qualifier value)" = "445941009",
  "Conjunctival route (qualifier value)" = "446105004",
  "Intraepicardial route (qualifier value)" = "446407004",
  "Transendocardial route (qualifier value)" = "446435000",
  "Transplacental route (qualifier value)" = "446442000",
  "Intracerebral route (qualifier value)" = "446540005",
  "Intraileal route (qualifier value)" = "447026006",
  "Periodontal route (qualifier value)" = "447052000",
  "Peridural route (qualifier value)" = "447080003",
  "Lower respiratory tract route (qualifier value)" = "447081004",
  "Intramammary route (qualifier value)" = "447121004",
  "Intratumor route (qualifier value)" = "447122006",
  "Transtympanic route (qualifier value)" = "447227007",
  "Transtracheal route (qualifier value)" = "447229005",
  "Respiratory tract route (qualifier value)" = "447694001",
  "Digestive tract route (qualifier value)" = "447964005",
  "Intraepidermal route (qualifier value)" = "448077001",
  "Intrajejunal route (qualifier value)" = "448491004",
  "Intracolonic route (qualifier value)" = "448492006",
  "Cutaneous route (qualifier value)" = "448598008",
  "Arteriovenous fistula route (qualifier value)" = "697971008",
  "Intraneural route (qualifier value)" = "711360002",
  "Intramural route (qualifier value)" = "711378007",
  "Extracorporeal route (qualifier value)" = "714743009",
  "Infiltration route (qualifier value)" = "718329006",
  "Epilesional route (qualifier value)" = "764723001",
  "Extracorporeal hemodialysis route (qualifier value)" = "766790006",
  "Intradialytic route" = "876824003",
  "Intracatheter instillation route (qualifier value)" = "1078280005",
  "Suprachoroidal route" = "1254769004",
  "Intracorporus cavernosum route (qualifier value)" = "1259221004",
  "Sublesional route (qualifier value)" = "1611000175109",
  "Intestinal route (qualifier value)" = "58731000052100",
  "Intraglandular route (qualifier value)" = "58751000052109",
  "Intracholangiopancreatic route" = "58761000052107",
  "Intraportal route" = "58771000052103",
  "Peritumoral route (qualifier value)" = "58811000052103",
  "Posterior juxtascleral route (qualifier value)" = "58821000052106",
  "Subretinal route (qualifier value)" = "58831000052108",
  "Sublabial use" = "66621000052103"
}

export enum FhirPeriodUnit {
  Second = "s",
  Minute = "min",
  Hour = "h",
  Day = "d",
  Week = "wk",
  Month = "mo",
  Year = "a"
}

export enum FhirDayOfWeek {
  Monday = "mon",
  Tuesday = "tue",
  Wednesday = "wed",
  Thursday = "thu",
  Friday = "fri",
  Saturday = "sat",
  Sunday = "sun"
}

export interface FhirPeriod extends FhirElement {
  start?: string;
  _start?: FhirPrimitiveElement;
  end?: string;
  _end?: FhirPrimitiveElement;
}

/** Native R6 Period metadata uses native R6 Extension values. */
export interface FhirR6Period extends Omit<FhirPeriod, "extension" | "_start" | "_end">, FhirR6Element {
  _start?: FhirR6PrimitiveElement;
  _end?: FhirR6PrimitiveElement;
}

export interface FhirTimingRepeat extends FhirElement {
  count?: number;
  /** Primitive metadata may represent an unspecified lower count without inventing a value. */
  _count?: FhirPrimitiveElement;
  countMax?: number;
  _countMax?: FhirPrimitiveElement;
  boundsDuration?: FhirQuantity;
  boundsPeriod?: FhirPeriod;
  boundsRange?: FhirRange;
  frequency?: number;
  _frequency?: FhirPrimitiveElement;
  frequencyMax?: number;
  _frequencyMax?: FhirPrimitiveElement;
  /** Duration of each administration occurrence. */
  duration?: number;
  /** Primitive annotation for a stated or unspecified lower duration. */
  _duration?: FhirPrimitiveElement;
  durationMax?: number;
  _durationMax?: FhirPrimitiveElement;
  durationUnit?: FhirPeriodUnit;
  _durationUnit?: FhirPrimitiveElement;
  period?: number;
  /** Primitive annotation for a stated or unspecified lower period. */
  _period?: FhirPrimitiveElement;
  periodMax?: number;
  _periodMax?: FhirPrimitiveElement;
  periodUnit?: FhirPeriodUnit;
  _periodUnit?: FhirPrimitiveElement;
  dayOfWeek?: Array<`${FhirDayOfWeek}` | null>;
  /** Primitive metadata corresponding positionally to dayOfWeek. */
  _dayOfWeek?: Array<FhirPrimitiveElement | null>;
  timeOfDay?: Array<string | null>;
  /** Primitive metadata corresponding positionally to timeOfDay. */
  _timeOfDay?: Array<FhirPrimitiveElement | null>;
  when?: Array<`${EventTiming}` | null>;
  /** Primitive metadata corresponding positionally to when. */
  _when?: Array<FhirPrimitiveElement | null>;
  /** Exact event offset in minutes. */
  offset?: number;
  _offset?: FhirPrimitiveElement;
}

/** R6 Snapshot 1 adds period-local interlacing windows to Timing.repeat.
 * These are not R5 Timing fields and must remain confined to the R6 wire type. */
export interface FhirR6TimingRepeat extends Omit<FhirTimingRepeat, "boundsDuration" | "boundsRange" | "boundsPeriod" | "extension" |
  "durationUnit" | "periodUnit" |
  "_count" | "_countMax" | "_frequency" | "_frequencyMax" | "_duration" | "_durationMax" | "_durationUnit" |
  "_period" | "_periodMax" | "_periodUnit" | "_dayOfWeek" | "_timeOfDay" | "_when" | "_offset">, FhirR6Element {
  /** Bounded wire codes accept JSON literals as well as the exported enum. */
  durationUnit?: `${FhirPeriodUnit}`;
  periodUnit?: `${FhirPeriodUnit}`;
  _count?: FhirR6PrimitiveElement;
  _countMax?: FhirR6PrimitiveElement;
  _durationMax?: FhirR6PrimitiveElement;
  _durationUnit?: FhirR6PrimitiveElement;
  _periodMax?: FhirR6PrimitiveElement;
  _periodUnit?: FhirR6PrimitiveElement;
  _offset?: FhirR6PrimitiveElement;
  _frequency?: FhirR6PrimitiveElement;
  _frequencyMax?: FhirR6PrimitiveElement;
  _duration?: FhirR6PrimitiveElement;
  _period?: FhirR6PrimitiveElement;
  _dayOfWeek?: Array<FhirR6PrimitiveElement | null>;
  _timeOfDay?: Array<FhirR6PrimitiveElement | null>;
  _when?: Array<FhirR6PrimitiveElement | null>;
  /** R6 Quantity permits the native approximate "~" comparator. */
  boundsDuration?: FhirR6Quantity;
  boundsRange?: FhirR6Range;
  boundsPeriod?: FhirR6Period;
  startOffset?: FhirR6SimpleQuantity;
  endOffset?: FhirR6SimpleQuantity;
}

export interface FhirR6Timing extends Omit<FhirTiming, "repeat" | "code" | "extension" | "modifierExtension" | "_event">, FhirR6BackboneElement {
  _event?: Array<FhirR6PrimitiveElement | null>;
  repeat?: FhirR6TimingRepeat;
  code?: FhirR6CodeableConcept;
}

export interface FhirTiming extends FhirBackboneElement {
  event?: Array<string | null>;
  /** Primitive metadata corresponding positionally to event, including value-only slots. */
  _event?: Array<FhirPrimitiveElement | null>;
  repeat?: FhirTimingRepeat;
  code?: FhirCodeableConcept;
}

/** FHIR Expression: enough structure to preserve external R6 dose/rate expressions. */
export interface FhirExpression extends FhirElement {
  description?: string;
  _description?: FhirPrimitiveElement;
  name?: string;
  _name?: FhirPrimitiveElement;
  /** FHIR R5/R6 Expression.language is optional (0..1). */
  language?: string;
  _language?: FhirPrimitiveElement;
  expression?: string;
  _expression?: FhirPrimitiveElement;
  reference?: string;
  _reference?: FhirPrimitiveElement;
}

export interface FhirR6Expression extends Omit<FhirExpression,
  "extension" | "_description" | "_name" | "_language" | "_expression" | "_reference">, FhirR6Element {
  _description?: FhirR6PrimitiveElement;
  _name?: FhirR6PrimitiveElement;
  _language?: FhirR6PrimitiveElement;
  _expression?: FhirR6PrimitiveElement;
  _reference?: FhirR6PrimitiveElement;
}

export interface FhirDoseAndRate extends FhirBackboneElement {
  type?: FhirCodeableConcept;
  doseRange?: FhirRange;
  doseQuantity?: FhirSimpleQuantity;
  rateRatio?: FhirRatio;
  rateRange?: FhirRange;
  rateQuantity?: FhirSimpleQuantity;
}

/** Current R6 Dosage.doseAndRate is an Element, unlike R5/R6 Dosage
 * itself (a BackboneType). No modifierExtension is valid on this child. */
export type FhirR6DoseAndRate = Omit<EzDoseAndRate,
  "extension" | "modifierExtension" | "type" | "doseQuantity" | "doseRange" | "doseExpression" |
  "rateQuantity" | "rateRange" | "rateRatio" | "rateExpression"> & FhirR6Element & {
  type?: FhirR6CodeableConcept;
  doseRange?: FhirR6Range;
  doseExpression?: FhirR6Expression;
  rateRange?: FhirR6Range;
  rateExpression?: FhirR6Expression;
  /** Both R5 and R6 scalar dose/rate choices constrain Quantity to
   * SimpleQuantity. Qualifiers use the shared quantity-operator extension. */
  doseQuantity?: FhirR6SimpleQuantity;
  rateQuantity?: FhirR6SimpleQuantity;
  rateRatio?: FhirR6Ratio;
};

/** R6 additions to the R5 DoseAndRate child object. */
export interface EzDoseAndRate extends FhirDoseAndRate {
  doseExpression?: FhirExpression;
  rateExpression?: FhirExpression;
}

/**
 * The meaning of a condition is independent of its wording.
 * all/any/not are explicit: FHIR R6 condition[] alone is OR, not AND.
 * Free-text predicates remain representable but need a caller evaluator.
 */
export type MedicationCondition =
  | { kind: "measurement"; name: string; operation: "gt" | "ge" | "lt" | "le" | "eq" | "ne"; value: number; unit?: string; text: string }
  | { kind: "state"; name: string; text: string; expected: boolean;
      finding?: { system: string; code: string; version?: string; display?: string };
      /** Selected wording of this complete state; the observation key stays unchanged. */
      wording?: Extract<CanonicalInstructionCondition, { text: string }> }
  | { kind: "text"; text: string }
  | { kind: "not"; condition: MedicationCondition }
  | { kind: "all" | "any"; conditions: MedicationCondition[] };

/** The pinned R6 DosageCondition value[x] choices are accepted at the wire
 * boundary. Uninterpreted complex values are retained as source data; accepting
 * a choice here does not make it executable as a medication predicate. */
interface FhirR6DosageConditionValues {
  valueBase64Binary?: string;
  _valueBase64Binary?: FhirR6PrimitiveElement;
  valueBoolean?: boolean;
  _valueBoolean?: FhirR6PrimitiveElement;
  valueCanonical?: string;
  _valueCanonical?: FhirR6PrimitiveElement;
  valueCode?: string;
  _valueCode?: FhirR6PrimitiveElement;
  valueDate?: string;
  _valueDate?: FhirR6PrimitiveElement;
  valueDateTime?: string;
  _valueDateTime?: FhirR6PrimitiveElement;
  valueDecimal?: number;
  _valueDecimal?: FhirR6PrimitiveElement;
  valueId?: string;
  _valueId?: FhirR6PrimitiveElement;
  valueInstant?: string;
  _valueInstant?: FhirR6PrimitiveElement;
  valueInteger?: number;
  _valueInteger?: FhirR6PrimitiveElement;
  valueInteger64?: string;
  _valueInteger64?: FhirR6PrimitiveElement;
  valueMarkdown?: string;
  _valueMarkdown?: FhirR6PrimitiveElement;
  valueOid?: string;
  _valueOid?: FhirR6PrimitiveElement;
  valuePositiveInt?: number;
  _valuePositiveInt?: FhirR6PrimitiveElement;
  valueString?: string;
  _valueString?: FhirR6PrimitiveElement;
  valueTime?: string;
  _valueTime?: FhirR6PrimitiveElement;
  valueUnsignedInt?: number;
  _valueUnsignedInt?: FhirR6PrimitiveElement;
  valueUri?: string;
  _valueUri?: FhirR6PrimitiveElement;
  valueUrl?: string;
  _valueUrl?: FhirR6PrimitiveElement;
  valueUuid?: string;
  _valueUuid?: FhirR6PrimitiveElement;
  valueAddress?: Record<string, unknown>;
  valueAge?: FhirR6Quantity;
  valueAnnotation?: Record<string, unknown>;
  valueAttachment?: Record<string, unknown>;
  valueCodeableConcept?: FhirR6CodeableConcept;
  valueCodeableReference?: FhirR6CodeableReference;
  valueCoding?: FhirR6Coding;
  valueContactPoint?: Record<string, unknown>;
  valueCount?: FhirR6Quantity;
  valueDistance?: FhirR6Quantity;
  valueDuration?: FhirR6Quantity;
  valueHumanName?: Record<string, unknown>;
  valueIdentifier?: NonNullable<FhirR6Reference["identifier"]>;
  valueMoney?: Record<string, unknown>;
  valuePeriod?: FhirR6Period;
  valueQuantity?: FhirR6Quantity;
  valueRange?: FhirR6Range;
  valueRatio?: FhirR6Ratio;
  valueRatioRange?: Record<string, unknown>;
  valueReference?: FhirR6Reference;
  valueSampledData?: Record<string, unknown>;
  valueSignature?: Record<string, unknown>;
  valueTiming?: FhirR6Timing;
  valueContactDetail?: Record<string, unknown>;
  valueDataRequirement?: Record<string, unknown>;
  valueExpression?: FhirR6Expression;
  valueParameterDefinition?: Record<string, unknown>;
  valueRelatedArtifact?: Record<string, unknown>;
  valueTriggerDefinition?: Record<string, unknown>;
  valueUsageContext?: object;
  valueAvailability?: Record<string, unknown>;
  valueExtendedContactDetail?: Record<string, unknown>;
  valueVirtualServiceDetail?: Record<string, unknown>;
  valueDosage?: FhirR6Dosage;
  valueMeta?: Record<string, unknown>;
}
type DosageConditionValueField = Exclude<keyof FhirR6DosageConditionValues, `_${string}`>;
type DosageConditionValue = {
  [K in DosageConditionValueField]:
    Pick<FhirR6DosageConditionValues, K | Extract<keyof FhirR6DosageConditionValues, `_${K}`>> &
    Partial<Record<Exclude<keyof FhirR6DosageConditionValues, K | `_${K}`>, never>>
}[DosageConditionValueField];
export type FhirR6DosageCondition = FhirR6BackboneElement & {
  code: FhirR6CodeableConcept;
  details?: FhirR6CodeableConcept;
  operation?: "eq" | "ne" | "in" | "nin" | "gt" | "lt" | "ge" | "le" | "sa" | "eb" | "ap";
  _operation?: FhirR6PrimitiveElement;
  text?: string;
  _text?: FhirR6PrimitiveElement;
} & DosageConditionValue;

/** FHIR R6 DosageSafety.doseLimit.value[x] is a required choice. */
export type FhirR6DoseLimit = FhirR6Element & {
  period?: FhirR6Quantity;
  text?: string;
  _text?: FhirR6PrimitiveElement;
} & (
  | { scope: "dosage" | "period" | "administration" | "lifetime"; _scope?: FhirR6PrimitiveElement }
  | { scope?: never; _scope: FhirR6PrimitiveElement }
) & (
  | { valueQuantity: FhirR6Quantity; valueInteger?: never; _valueInteger?: never; valueExpression?: never }
  | { valueInteger: number; _valueInteger?: FhirR6PrimitiveElement; valueQuantity?: never; valueExpression?: never }
  | { _valueInteger: FhirR6PrimitiveElement; valueInteger?: never; valueQuantity?: never; valueExpression?: never }
  | { valueExpression: FhirR6Expression; valueQuantity?: never; valueInteger?: never; _valueInteger?: never }
);

export interface FhirR6DosageSafety extends FhirR6BackboneElement {
  doseLimit?: FhirR6DoseLimit[];
  ifExceeded?: string;
  _ifExceeded?: FhirR6PrimitiveElement;
}

/** R6 Reference carries standard Reference.identifier and Element metadata. */
export interface FhirReference extends FhirElement {
  reference?: string;
  _reference?: FhirPrimitiveElement;
  type?: string;
  _type?: FhirPrimitiveElement;
  identifier?: {
    id?: string;
    extension?: FhirExtension[];
    use?: string;
    _use?: FhirPrimitiveElement;
    type?: FhirCodeableConcept;
    system?: string;
    _system?: FhirPrimitiveElement;
    value?: string;
    _value?: FhirPrimitiveElement;
    period?: FhirPeriod;
    assigner?: FhirReference;
  };
  display?: string;
  _display?: FhirPrimitiveElement;
}

/** Native R6 Reference annotations use native R6 Extension values. */
export interface FhirR6Reference extends Omit<FhirReference, "extension" | "identifier" | "_reference" | "_type" | "_display">, FhirR6Element {
  _reference?: FhirR6PrimitiveElement;
  _type?: FhirR6PrimitiveElement;
  _display?: FhirR6PrimitiveElement;
  identifier?: Omit<NonNullable<FhirReference["identifier"]>, "extension" | "type" | "assigner" | "period" | "_use" | "_system" | "_value"> & FhirR6Element & {
    type?: FhirR6CodeableConcept;
    _use?: FhirR6PrimitiveElement;
    _system?: FhirR6PrimitiveElement;
    _value?: FhirR6PrimitiveElement;
    period?: FhirR6Period;
    assigner?: FhirR6Reference;
  };
}

/** CodeableReference fields with R5-compatible Element metadata. */
export interface FhirCodeableReference extends FhirElement {
  concept?: FhirCodeableConcept;
  reference?: FhirReference;
}

/** Current R6 Element annotations may carry native R6 Quantity choices. */
export interface FhirR6CodeableReference extends Omit<FhirCodeableReference, "extension" | "concept" | "reference">, FhirR6Element {
  concept?: FhirR6CodeableConcept;
  reference?: FhirR6Reference;
}

/** FHIR R6 draft Dosage: no R5 sequence/legacy maxima/PRN alias. */
export interface FhirR6Dosage extends Omit<FhirDosage,
  "sequence" | "_sequence" | "site" | "maxDosePerPeriod" | "maxDosePerAdministration" |
  "maxDosePerLifetime" | "doseAndRate" | "timing" | "extension" | "modifierExtension" | "_text" | "_asNeeded" |
  "route" | "method" | "additionalInstruction" | "asNeededFor" | "_patientInstruction"> {
  _text?: FhirR6PrimitiveElement;
  _patientInstruction?: FhirR6PrimitiveElement;
  _asNeeded?: FhirR6PrimitiveElement;
  extension?: FhirR6Extension[];
  modifierExtension?: FhirR6Extension[];
  timing?: FhirR6Timing;
  condition?: FhirR6DosageCondition[];
  site?: FhirR6CodeableReference;
  route?: FhirR6CodeableConcept;
  method?: FhirR6CodeableConcept;
  additionalInstruction?: FhirR6CodeableConcept[];
  asNeededFor?: FhirR6CodeableConcept[];
  doseAndRate?: FhirR6DoseAndRate[];
  safety?: FhirR6DosageSafety;
}

export interface FhirR6RelativeTime extends FhirR6BackboneElement {
  contextReference?: FhirR6Reference;
  contextDefinition?: string;
  _contextDefinition?: FhirR6PrimitiveElement;
  contextPath?: string;
  _contextPath?: FhirR6PrimitiveElement;
  contextCode?: FhirR6CodeableConcept;
  offsetDuration?: FhirR6Quantity;
  offsetRange?: FhirR6Range;
  text?: string;
  _text?: FhirR6PrimitiveElement;
}

export interface FhirR6DosageStep extends FhirR6Element {
  start?: FhirR6RelativeTime;
  end?: FhirR6RelativeTime;
  count?: number;
  _count?: FhirR6PrimitiveElement;
  component: FhirR6Dosage[];
  safety?: FhirR6DosageSafety;
}

/** Official FHIR R6 Snapshot 1 DosageInstruction course container. */
export interface FhirR6DosageInstruction extends FhirR6BackboneElement {
  renderedInstruction?: string;
  _renderedInstruction?: FhirR6PrimitiveElement;
  /** FHIR Duration: numeric values use UCUM time coding. */
  repeatCycle?: FhirR6Quantity;
  step?: FhirR6DosageStep[];
  safety?: FhirR6DosageSafety;
}

/** Current R6 inputs and outputs share the optional 0..* wire shape. */
export type FhirR6DosageInstructionInput = FhirR6DosageInstruction;

export interface FhirDosage extends FhirBackboneElement {
  /** FHIR R5 ordering: equal sequences are concurrent, increasing sequences are sequential. */
  sequence?: number;
  _sequence?: FhirPrimitiveElement;
  text?: string;
  /** Primitive metadata belongs to the authored narrative, not a new dose. */
  _text?: FhirPrimitiveElement;
  patientInstruction?: string;
  _patientInstruction?: FhirPrimitiveElement;
  timing?: FhirTiming;
  route?: FhirCodeableConcept;
  site?: FhirCodeableConcept;
  method?: FhirCodeableConcept;
  additionalInstruction?: FhirCodeableConcept[];
  /** FHIR R5 spelling. */
  asNeeded?: boolean;
  _asNeeded?: FhirPrimitiveElement;
  asNeededFor?: FhirCodeableConcept[];
  doseAndRate?: FhirDoseAndRate[];
  maxDosePerPeriod?: FhirRatio[];
  maxDosePerAdministration?: FhirSimpleQuantity;
  maxDosePerLifetime?: FhirSimpleQuantity;
}

/**
 * EZMED's primary dose object. Retains the useful FHIR R5 Dosage shape and
 * lifts a small number of actual R6 features into optional typed fields.
 * This is NOT strict FHIR R5 JSON: call toFhirR5Dosages() for wire export.
 */
export interface EzDosage extends Omit<FhirDosage, "doseAndRate"> {
  doseAndRate?: EzDoseAndRate[];
  /** FHIR R6 Dosage.condition, including compound conditions when needed. */
  condition?: FhirR6DosageCondition[];
  /** FHIR R6 Dosage.safety, alongside the R5 maximum fields. */
  safety?: FhirR6DosageSafety;
  /** FHIR R6 Dosage.site.reference, while site remains R5 CodeableConcept. */
  siteReference?: FhirR6Reference;
  /** EZMED-specific dates omitted from a repeating schedule; not an HL7 core field. */
  excludedDates?: string[];
}

/**
 * Small amount of course-level metadata that does not logically belong to an
 * individual dosage. Each step row addresses the usual R5 Dosage.sequence.
 * Step metadata is retained for editable R5 rows; R6 step is an Element.
 */
export interface EzCourseStep extends FhirR6BackboneElement {
  /** R5 global sequence corresponding to this R6 step. */
  sequence: number;
  start?: FhirR6RelativeTime;
  end?: FhirR6RelativeTime;
  count?: number;
  _count?: FhirR6PrimitiveElement;
  safety?: FhirR6DosageSafety;
}

export interface EzCourseMetadata extends FhirR6BackboneElement {
  renderedInstruction?: string;
  _renderedInstruction?: FhirR6PrimitiveElement;
  repeatCycle?: FhirR6Quantity;
  safety?: FhirR6DosageSafety;
  step?: EzCourseStep[];
}

export type RouteCode = SNOMEDCTRouteCodes;
export const RouteCode = SNOMEDCTRouteCodes;

export interface MedicationContext {
  dosageForm?: string;
  /**
   * Optional anatomical context used to disambiguate shorthand body-site
   * phrases, e.g. Thai "ระหว่างนิ้ว" can mean fingers by default but toes
   * when the active context is foot/feet/toes.
   */
  bodySiteContext?: string;
  /** "Simple" strength string; might be the only way strength is provided
   * for discrete units this is the amount of medication for unit e.g. "500 mg" (1 tablet), or for mixed tablets might be like "400 mg + 80 mg"
   * for things like creams or fluids or syrupsit might be "2%", 5 g/100g, 100mg/ 100 g, 262 mg/15 mL, 200 mg/2 mL, 1 mg/dL, or "400 mg/5mL + 80 mg/5mL"
   * For combination products, individual ingredient strengths must remain
   * separate; never sum the parts into one strengthQuantity/strengthRatio.
   */
  strength?: string;
  strengthQuantity?: FhirQuantity;
  strengthRatio?: FhirRatio;
  strengthCodeableConcept?: FhirCodeableConcept;
  /**
   * Canonical presentation/package unit for fractional package instructions
   * such as "1/2 bottle". When the parsed dose unit matches this value,
   * containerValue/containerUnit describe the inner amount held by one package.
   */
  packageUnit?: string;
  /**
   * Optional per-unit approximation overrides keyed by normalized dose unit
   * (for example FTU, drop, pump, applicatorful). These are used only for
   * estimated amount reporting; they do not rewrite the parsed dose unit.
   */
  unitApproximationMap?: Record<string, DoseUnitApproximation>;
  containerValue?: number;
  containerUnit?: string;
  defaultUnit?: string;
  mealRelation?:
  | (typeof EventTiming)["Before Meal"]
  | (typeof EventTiming)["After Meal"]
  | (typeof EventTiming)["Meal"];
}

export interface FormatOptions {
  locale?: "en" | "th" | string;
  /**
   * `normalized` favors compact natural wording. `roundtrip` stays human-readable
   * but emits explicit attachment/route cues so parse -> realize -> parse can
   * preserve canonical semantics. Defaults to `normalized`.
   */
  realizationMode?: "normalized" | "roundtrip";
  i18n?: SigTranslationConfig;
  /**
   * Collapses repeated meal relation phrases into a grouped phrase when all
   * meal anchors share the same relation (for example, "after breakfast,
   * lunch and dinner" instead of repeating "after" for each meal).
   */
  groupMealTimingsByRelation?: boolean;
  /**
   * Adds a per-day frequency summary when it can be derived safely from the
   * schedule (for example, "three times daily" or "วันละ 3 ครั้ง").
   */
  includeTimesPerDaySummary?: boolean;
  /** Thai long-text site placement. `natural` uses route-sensitive Thai word order; `trailing` preserves the legacy trailing site phrase. */
  sitePlacement?: "natural" | "trailing";
  /** In normalized long text, name both paired sites while retaining the per-target dose. Defaults to `each`. */
  pairedSiteWording?: "each" | "both";
}

export interface FormatBatchOptions extends FormatOptions {
  /**
   * String inserted between formatted clauses. For ordinary same-stage rows,
   * defaults to a space between complete long sentences, otherwise ", ".
   */
  separator?: string;
}

export interface BodySiteCode {
  code: string;
  display?: string;
  system?: string;
  i18n?: Record<string, string>;
}

export interface BodySiteSpatialRelation {
  relationText: string;
  relationCoding?: FhirCoding;
  /** Annotations on the supplied relation Extension, separate from its Coding. */
  relationSource?: FhirR6Extension;
  targetText?: string;
  targetCoding?: BodySiteCode;
  /** Complete supplied concept when one selected Coding cannot carry all its data. */
  targetConcept?: FhirR6CodeableConcept;
  /** Annotations on the supplied target Extension, separate from its concept. */
  targetSource?: FhirR6Extension;
  sourceText?: string;
  /** Supplied annotated string carriers, kept separate from selected display text. */
  relationTextSource?: FhirR6Extension;
  targetTextSource?: FhirR6Extension;
  sourceTextSource?: FhirR6Extension;
  /** Original wrapper annotations and unrecognized children remain opaque. */
  retainedExtension?: FhirR6Extension;
}

export type BodySiteRestrictionPredicateForm =
  | "state"
  | "existential"
  | "raw";

/**
 * A source-backed predicate that narrows an administration site. It is not a
 * diagnosis or a regimen-wide execution condition.
 */
export interface BodySiteRestrictionPredicate {
  text: string;
  lemma?: string;
  form: BodySiteRestrictionPredicateForm;
  /** Predicate payload after a declarative introducer such as "there is". */
  focusText?: string;
  range?: TextRange;
}

/** A restrictive relative clause attached locally to a body-site sign. */
export interface BodySiteRestriction {
  relation: "where";
  sourceText: string;
  range?: TextRange;
  markerRange?: TextRange;
  predicate: BodySiteRestrictionPredicate;
}

export interface BodySiteDefinition {
  /** This surface can temporarily hold a prepared portion for later application; ordinary patient anatomy cannot. */
  preparationSurface?: true;
  /** A named treatment locus may supply the omitted recipient of an immediately
   * following application after local cleansing; ordinary anatomy alone may not. */
  treatmentLocus?: true;
  /** A complete unqualified nominal refers to the administration's selected site. */
  administrationSiteReference?: true;
  coding?: BodySiteCode;
  text?: string;
  spatialRelation?: BodySiteSpatialRelation;
  routeHint?: RouteCode;
  /** Only applies when a typed locative places medication INSIDE this site;
   * external skin administration retains the product/administration route. */
  internalRouteHint?: RouteCode;
  administrationTargetCount?: number;
  /** Optional surface used when the dose applies independently to each target. */
  perTargetText?: string;
  /** Locale-specific per-target surface, e.g. Thai `รูจมูกข้างละ`. */
  perTargetI18n?: Record<string, string>;
  /** Additional registered forms that explicitly distribute one dose to each target. */
  perTargetAliases?: readonly string[];
  /** Localized qualifier in the explicit-pair form, e.g. `per eye` or `ทั้งสองข้าง`. */
  pairedDoseScopeI18n?: Record<string, string>;
  /** Optional translations for different locales (e.g., { "th": "ตา" }) */
  i18n?: Record<string, string>;
  /**
   * Optional phrases that should resolve to the same coding as this entry.
   * Aliases are normalized with the same logic as map keys so callers can
   * provide punctuation-heavy variants such as "first bicuspid, left".
   */
  aliases?: readonly string[];
}

export interface CodeableConceptDefinition {
  coding?: FhirCoding;
  text?: string;
  aliases?: readonly string[];
  /** Optional translations for different locales (e.g., { "th": "ปวด" }) */
  i18n?: Record<string, string>;
}

export interface SymptomDefinition extends CodeableConceptDefinition {
  /** Complete declared verbal propositions naming this finding, not nouns
   * licensed as a drug, object or site. No anatomical referent is inferred. */
  finiteClauses?: Readonly<Record<string, readonly string[]>>;
  /** Locale-specific surface proposition used after a conditional such as Thai `เมื่อ`. */
  conditionI18n?: Record<string, string>;
}

/** Backward-compatible PRN view of the shared symptom terminology. */
export interface PrnReasonDefinition extends SymptomDefinition {}

export interface AdditionalInstructionDefinition
  extends CodeableConceptDefinition {
  /** Locale-specific suffix appended directly to the administration verb. */
  verbSuffixI18n?: Record<string, string>;
}

export enum AdvicePolarity {
  Affirm = "affirm",
  Negate = "negate"
}

export enum AdviceForce {
  Instruction = "instruction",
  Warning = "warning",
  Caution = "caution",
  Sequence = "sequence"
}

export enum AdviceModality {
  May = "may",
  Can = "can",
  Might = "might",
  Could = "could",
  Should = "should",
  Must = "must",
  Need = "need"
}

export enum AdviceRelation {
  With = "with",
  Without = "without",
  Before = "before",
  After = "after",
  During = "during",
  Between = "between",
  Then = "then",
  Until = "until",
  Within = "within",
  For = "for",
  In = "in",
  Into = "into",
  On = "on",
  To = "to",
  If = "if",
  EvenIf = "even-if",
  Unless = "unless",
  When = "when",
  While = "while"
}

export enum AdviceArgumentRole {
  Route = "route",
  Theme = "theme",
  Object = "object",
  Substance = "substance",
  MealState = "meal_state",
  Activity = "activity",
  Material = "material",
  Site = "site",
  Destination = "destination",
  Result = "result",
  Container = "container",
  Manner = "manner",
  Amount = "amount",
  Duration = "duration",
  Time = "time",
  Condition = "condition",
  Free = "free"
}

/** A constituent of a compound meaning, not an alternative coding of that whole meaning. */
export interface InstructionConceptComponent {
  role: "head" | "qualifier" | "amount";
  text: string;
  coding?: FhirCoding;
  /** Retained wire annotations are source data, never constituent meaning. */
  sourceId?: string;
  sourceExtensions?: FhirExtension[];
}

/** A standard-coded constituent of an instruction predicate, not an equivalent
 * code for the whole imperative or an unvalidated SNOMED expression. */
export interface InstructionActionSemanticComponent {
  role: "activity" | "technique" | "target-state" | "target-site" | "target-object" | "operation" | "orientation" | "mechanism" | "situation";
  coding: FhirCoding;
  /** Retained wire annotations are source data, never constituent meaning. */
  sourceId?: string;
  sourceExtensions?: FhirExtension[];
}

export interface AdviceClockLimit {
  /** A displacement belongs to this clock only, including within a window. */
  quantity?: AdviceArgument["quantity"];
  relation: AdviceRelation.Before | AdviceRelation.After;
  time: string;
  source?: FhirExtension;
}

export interface AdviceArgument {
  /** An occurrence ceiling owned by this instruction, not an independent standing prescription. */
  occurrenceCap?: CanonicalOccurrenceCapExpr;
  /** Explicit domain of a nondiagnostic condition: a prior medication
   * occurrence, or an authored contextual qualification on advice only. */
  conditionDomain?: "medication-occurrence"|"advice-context";
  role: AdviceArgumentRole;
  /** This original Duration supplies the offset of the primary's one selected Activity.
   * It is not an independent instruction to wait or a course duration. */
  activityOffset?: true;
  /** This Manner carries its own Action's PRN, independent of the dose. */
  asNeeded?: true;
  text: string;
  /** Each option is a window. An empty list records alternatives with no usable clocks. */
  clockAlternatives?: Array<AdviceClockLimit & {
    and?: AdviceClockLimit[];
    /** The source asserts another limit without supplying its clock. */
    incomplete?: true;
    windowId?: string;
    windowExtensions?: FhirExtension[];
  }>;
  /** The selected complete source phrase already contains its governor. */
  authoredPhrase?: true;
  /** Selected reference wording, activated only after its medication target binds. */
  medicationReferenceI18n?: Readonly<Record<string, string>>;
  /** Independent typed relation from this action to its argument.
   * Permits material WITH and event BEFORE to coexist on one action. */
  relation?: AdviceRelation;
  /** An authored OR among relation heads sharing this one selected nominal.
   * Order is retained; no member is asserted independently. */
  relationAlternatives?: AdviceRelation[];
  /** Original relation Coding annotations; the current typed relation owns meaning. */
  sourceRelationCoding?: FhirCoding;
  normalized?: string;
  conceptId?: string;
  coding?: FhirCoding;
  codings?: FhirCoding[];
  /** Intrinsic lexical reference to the selected administration site. */
  administrationSiteReference?: true;
  /** Resolved anatomical multiplicity of this Site argument. */
  administrationTargetCount?: number;
  components?: InstructionConceptComponent[];
  i18n?: Record<string, string>;
  /** Original FHIR Element identity of the argument wrapper. */
  sourceId?: string;
  /** Imported field annotations and unknown argument children, retained as FHIR data. */
  sourceExtensions?: FhirExtension[];
  quantity?: {
    /** Original identity of the graph quantity element, distinct from its value. */
    id?: string;
    value?: number;
    range?: CanonicalDoseRange;
    unit?: string;
    /** Authored qualifier follows this amount through graph matching and FHIR. */
    comparator?: FhirR6Quantity["comparator"];
    /** Active primitive metadata follows the current operator through FHIR. */
    comparatorElement?: FhirR6PrimitiveElement;
    /** Original wire operator annotations; the current comparator owns meaning. */
    comparatorExtensions?: FhirR6Extension[];
    /** Primitive child annotations; current typed values own quantity meaning. */
    fieldMetadata?: Partial<Record<"value" | "low" | "high" | "unit",
      Omit<FhirExtension, "url" | "valueDecimal" | "valueString">>>;
  };
  span?: TextRange;
}

export interface AdviceFrame {
  /** Authored action identity within the original course. Inheritance and span
   * rebasing preserve it; proof metadata does not create another occurrence. */
  authoredOccurrenceId?: string;
  force: AdviceForce;
  polarity?: AdvicePolarity;
  /** Shared directive scope may differ from this action's own source wording. */
  polaritySource?: "shared";
  modality?: AdviceModality;
  predicate: {
    lemma: string;
    semanticClass?: string;
    display?: string;
    i18n?: Record<string, string>;
    /** Persisted realization profile so caller-owned actions remain deterministic after parse/FHIR round-trip. */
    realizer?: MedicationInstructionActionRealizer;
    realizerConfig?: MedicationInstructionActionRealizerConfig;
    /** Internal/custom action coding followed by any trustworthy external mappings. */
    codings?: FhirCoding[];
    /** Independently coded constituents, not alternative predicate Codings. */
    semanticComponents?: InstructionActionSemanticComponent[];
  };
  relation?: AdviceRelation;
  /** Original relation Coding annotations; the current typed relation owns meaning. */
  sourceRelationCoding?: FhirCoding;
  args: AdviceArgument[];
  span: TextRange;
  sourceText: string;
  sequenceIndex?: number;
  origin?: "grammar" | "semantic-resolver";
  confidence?: number;
  coding?: FhirCoding;
  /** Original FHIR Element identity of the action wrapper. */
  sourceId?: string;
  /** Imported action child annotations and unrecognized children, retained as non-executable FHIR data. */
  sourceExtensions?: FhirExtension[];
}

export interface TextRange {
  /** Inclusive start index of the matched substring within the original input. */
  start: number;
  /** Exclusive end index of the matched substring within the original input. */
  end: number;
}

export interface SiteCodeLookupRequest {
  /** The lookup names the original anatomical head, not its separately
   * authored spatial relation and landmark. */
  headOfSpatialSite?: true;
  /** Grammar-owned modifiers outside the anatomical lookup head. */
  nominalModifiers?: readonly string[];
  /** Original site text preserved for debugging or auditing. */
  originalText: string;
  /**
   * Sanitized site text used for human-readable output. Connectors and braces
   * are stripped but casing is preserved.
   */
  text: string;
  /** Lower-case variant of the text for case-insensitive lookups. */
  normalized: string;
  /** Canonical key generated by trimming and collapsing whitespace. */
  canonical: string;
  /** Indicates the text was wrapped in `{}` to request interactive lookup. */
  isProbe: boolean;
  /** Full original input string provided to the parser. */
  inputText: string;
  /**
   * Substring captured directly from the original input, preserving spacing and
   * casing. Undefined when a reliable slice cannot be determined.
   */
  sourceText?: string;
  /** Location of {@link sourceText} relative to the original input. */
  range?: TextRange;
  /**
   * Parsed spatial relation when the site phrase is relation + body site
   * (for example, "below ear" or "top of hand"). Terminology callbacks can
   * use this to code either the full site phrase or the relation target.
   */
  spatialRelation?: BodySiteSpatialRelation;
}

export interface SiteCodeResolution extends BodySiteDefinition { }

export interface SiteCodeSuggestion {
  coding: BodySiteCode;
  text?: string;
}

export interface SiteCodeSuggestionsResult {
  suggestions: SiteCodeSuggestion[];
}

/**
 * PRN reason lookup context. For located reasons such as "pain at hand",
 * `headCanonical` is the symptom head ("pain"), `locativeSiteCanonical` is the
 * parsed site key when known ("hand"), `locativeSiteCoding` is preferred for
 * coded SNOMED/FHIR output when present, and `locativeSiteSpatialRelation`
 * carries modifiers such as "below ear" that refine the locative site.
 */
export interface PrnReasonLookupRequest {
  /** Phase selected for this indication by its governing PRN constituent. */
  triggerPhase?: "onset";
  originalText: string;
  text: string;
  normalized: string;
  canonical: string;
  headCanonical?: string;
  locativeSiteCanonical?: string;
  locativeSiteCoding?: FhirCoding;
  locativeSiteSpatialRelation?: BodySiteSpatialRelation;
  isProbe: boolean;
  inputText: string;
  sourceText?: string;
  range?: TextRange;
}

export interface PrnReasonSelection {
  canonical?: string;
  text?: string;
  range?: TextRange;
  resolution: PrnReasonDefinition;
}

export interface PrnReasonSuggestion {
  coding?: FhirCoding;
  text?: string;
}

export interface PrnReasonSuggestionsResult {
  suggestions: PrnReasonSuggestion[];
}

export type PrnReasonResolver = (
  request: PrnReasonLookupRequest
) =>
  | PrnReasonDefinition
  | null
  | undefined
  | Promise<PrnReasonDefinition | null | undefined>;

export type PrnReasonSuggestionResolver = (
  request: PrnReasonLookupRequest
) =>
  | PrnReasonSuggestionsResult
  | PrnReasonSuggestion[]
  | PrnReasonSuggestion
  | null
  | undefined
  | Promise<
    | PrnReasonSuggestionsResult
    | PrnReasonSuggestion[]
    | PrnReasonSuggestion
    | null
    | undefined
  >;

/**
 * Allows callers to override the parser's automatic site resolution for a
 * specific match. Matches can be scoped by the normalized phrase, the original
 * sanitized text, or the exact character range that was detected.
 */
export interface SiteCodeSelection {
  /** Canonical key (punctuation stripped, lower-case) that should trigger this selection. */
  canonical?: string;
  /**
   * Human-friendly site text used to match the extracted phrase. It is
   * normalized with the same logic as canonical keys.
   */
  text?: string;
  /** Exact range of the detected phrase within the input string. */
  range?: TextRange;
  /** Desired coded definition to apply when the selection matches. */
  resolution: SiteCodeResolution;
}

/**
 * Site code resolvers can perform deterministic lookups or remote queries with
 * access to the original sig text and extracted site range.
 */
export type SiteCodeResolver = (
  request: SiteCodeLookupRequest
) =>
  | SiteCodeResolution
  | null
  | undefined
  | Promise<SiteCodeResolution | null | undefined>;

/**
 * Suggestion providers receive the same context as resolvers, including the
 * caller's full input and the character range of the detected site phrase.
 */
export type SiteCodeSuggestionResolver = (
  request: SiteCodeLookupRequest
) =>
  | SiteCodeSuggestionsResult
  | SiteCodeSuggestion[]
  | SiteCodeSuggestion
  | null
  | undefined
  | Promise<SiteCodeSuggestionsResult | SiteCodeSuggestion[] | SiteCodeSuggestion | null | undefined>;

export interface SmartMealExpansionScope {
  /**
   * Optional allowlist of routes that may use smart meal expansion. When
   * provided, non-matching routes are excluded unless a dosage form matches
   * `includeDosageForms`.
   */
  includeRoutes?: RouteCode[];
  /**
   * Optional denylist of routes that must not use smart meal expansion.
   * Exclusions take precedence over includes.
   */
  excludeRoutes?: RouteCode[];
  /**
   * Optional allowlist of dosage forms that may use smart meal expansion.
   * Values are matched case-insensitively after dosage-form normalization.
   */
  includeDosageForms?: string[];
  /**
   * Optional denylist of dosage forms that must not use smart meal expansion.
   * Values are matched case-insensitively after dosage-form normalization.
   * Exclusions take precedence over includes.
   */
  excludeDosageForms?: string[];
}

export type MedicationInstructionActionArgumentParser =
  | "default"
  | "container-activity"
  | "theme-destination-amount"
  | "object-amount-material"
  | "amount-material-destination"
  | "amount-duration"
  | "object-duration"
  | "object-time"
  | "mix-substance"
  | "result"
  | "site"
  | "site-relation"
  | "duration"
  | "bare-duration"
  | "preposed-duration"
  | "duration-activity"
  | "activity";

export type MedicationInstructionActionRealizer =
  | "default"
  | "source-faithful"
  | "container-activity"
  | "theme-destination-amount"
  | "mix-substance"
  | "result"
  | "site-relation"
  | "object-amount-material"
  | "amount-material-destination"
  | "prime"
  | "amount-duration"
  | "object-duration"
  | "object-time"
  | "separable-object-relation"
  | "relation-duration"
  | "leave-duration"
  | "duration"
  | "duration-activity"
  | "activity";

export interface MedicationInstructionActionContextualCodingRule {
  whenArgument: {
    role?: AdviceArgumentRole;
    conceptId?: string;
    codingCode?: string;
    normalized?: string;
  };
  coding: FhirCoding;
}

/** Bind independently coded parts to a typed semantic argument rather than
 * to an ambiguous bare verb. Reuses existing contextual coding match semantics. */
export interface MedicationInstructionActionContextualSemanticComponentRule {
  whenArgument: MedicationInstructionActionContextualCodingRule["whenArgument"];
  component: InstructionActionSemanticComponent;
}

export interface MedicationInstructionActionLocaleRealizerConfig {
  /** Finite affirmative wording when no modal supplies the base verb form. */
  finiteUnmodalLabel?: string;
  fallbackObject?: string;
  suppressActivityConcepts?: string[];
  suppressSiteConcepts?: string[];
  implicitMedicationObject?: boolean;
  directSiteObject?: boolean;
  /** Realize the dose as a direct amount instead of adding a locale-default per-dose prefix. */
  directDose?: boolean;
  /** Route-specific phrase overrides keyed by canonical RouteCode value. */
  routePhrases?: Record<string, string>;
  /** Prefix for the duration of each administration occurrence. */
  administrationDurationPrefix?: string;
  /** Locale wording for a selected procedural duration. */
  proceduralDurationPrefix?: string;
}

export interface MedicationInstructionActionRealizerConfig {
  /** Locale-specific realization behavior keyed by BCP-47-ish language tag. */
  locales?: Record<string, MedicationInstructionActionLocaleRealizerConfig>;
}

export interface MedicationInstructionActionDefinition {
  /** Stable semantic action code. */
  code: string;
  semanticClass: string;
  display: string;
  /** Alternate human-readable labels keyed by BCP-47-ish language tag. */
  i18n?: Record<string, string>;
  /** Unambiguous parser-safe labels used only for semantic round-trip realization. */
  roundtripI18n?: Record<string, string>;
  /** Surface forms that should resolve to this action. */
  aliases?: string[];
  /** Localized form of the action when selected as a bare temporal Activity. */
  activityI18n?: Record<string, string>;
  /** Already registered action forms licensed as a subordinate Activity after coordination. */
  activityAliases?: string[];
  /** Activity forms that also license finite directives when a local complement completes them. */
  dualUseActivityAliases?: string[];
  /** Ambiguous aliases licensed only at a directive boundary or after an explicit directive. */
  directiveOnlyAliases?: string[];
  /** An ambiguous alias is licensed only by one of these immediately selected concept codes. */
  objectLicensedAliases?: Record<string, readonly string[]>;
  /** Surface forms licensed only when immediately sequence-scoped (e.g. `then off`). */
  sequenceAliases?: string[];
  /** Locale-specific parser lexemes. Display translation belongs in `i18n`; parsing aliases are explicit. */
  localeAliases?: Record<string, string[]>;
  /** Discontinuous surface forms such as Thai `เอา X ออก` (remove X). */
  separableAliases?: Array<{ lead: string; particle: string }>;
  /** Whether this is a procedural action rather than ordinary administration advice. */
  procedural?: boolean;
  /** Licenses an informational or warning clause without declaring a procedure. */
  adviceClauseHead?: boolean;
  /** Force of an unqualified action; explicit directive grammar takes precedence. */
  defaultForce?: AdviceForce;
  /** Declarative argument grammar family used by the instruction graph. */
  argumentParser?: MedicationInstructionActionArgumentParser;
  /** Declarative realization family used by English/Thai graph generation. */
  realizer?: MedicationInstructionActionRealizer;
  argumentParserConfig?: {
    /** Registered head containing the material governor; its adjacent noun fills WITH. */
    incorporatedMaterialAlias?: string;
    /** A direct object may bear a registered result state before an optional duration. */
    objectResult?: boolean;
    /** A terminal ungoverned duration can measure this action alongside its direct object. */
    directObjectDuration?: boolean;
    /** Declared role of a bare direct nominal, before generic anatomical fallback. */
    directObjectRole?: AdviceArgumentRole.Object;
    /** The communication head selects a recipient nominal, including unknown recipient wording. */
    directObjectCategory?: "recipient"|"operation";
    /** Polarity that licenses this lexical frame as a directive rather than an event predicate. */
    requiredDirectivePolarity?: AdvicePolarity;
    /** Semantic effect of an affirmative conditional action on its medication-dose complement.
     * The selected-dose form requires an explicit medication object or a typed dose-slot target;
     * it never treats a bare avoidance verb, food object, or negation as withholding. */
    medicationConditionEffect?: "withhold" | "withhold-selected-dose";
    /** Registered lexical governors of a local procedural duration. */
    durationArgumentIntroducers?: string[];
    primaryConcepts?: string[];
    secondaryConcepts?: string[];
    implicitMatchedConcept?: string;
    implicitMatchedRole?: AdviceArgumentRole;
    /** The registered predicate already includes its own nominal complement. */
    implicitComplement?: boolean;
  };
  realizerConfig?: MedicationInstructionActionRealizerConfig;
  /** Typed manner concepts tied to this administration method. An edited
   * method drops these from its display copy while keeping source evidence. */
  methodBoundMannerConcepts?: string[];
  /** This verbal form can also modify a governed Substance nominal. */
  materialModifier?: boolean;
  continuationLicenses?: Array<{
    candidateAction: string;
    previousConcepts?: string[];
    previousKinds?: Array<"NUMBER" | "NUMBER_RANGE">;
    nextConcepts?: string[];
  }>;
  continuationAfterRelations?: string[];
  /** Surface introducers that make a parsed duration describe each administration occurrence. */
  administrationDurationIntroducers?: string[];
  /** Optional canonical-unit restrictions on an already licensed occurrence-duration introducer. */
  administrationDurationUnitsByIntroducer?: Record<string, FhirPeriodUnit[]>;
  /** Preferred relation semantic classes used to resolve lexically ambiguous relation surfaces. */
  preferredRelationSemanticClasses?: string[];
  /** Exact coding for FHIR Dosage.method when this action can head administration. */
  administrationMethod?: FhirCoding;
  /** Route candidate licensed by the action surface itself (e.g. take -> oral). */
  verbRouteHint?: RouteCode;
  /** Exact route that overrides the ordinary verb route candidate for the method head. */
  methodRouteOverride?: RouteCode;
  /** Do not project the action's verb route hint from the method head. */
  suppressMethodRouteHint?: boolean;
  /** Marks surfaces that establish topical/application context for site grammar. */
  applicationVerb?: boolean;
  /** A measured amount stays whole across a recipient group unless its
   * authored dose or distributive site supplies an explicit allocation. */
  defaultGroupedDoseAllocation?: "total";
  /** Extra exact codings licensed by a typed semantic argument. */
  contextualCodings?: MedicationInstructionActionContextualCodingRule[];
  /** Add accurate standard-coded constituents only in the matched argument context. */
  contextualSemanticComponents?: MedicationInstructionActionContextualSemanticComponentRule[];
  /** A method-capable procedural action that may serve as the primary administration head. */
  primaryAdministrationHead?: boolean;
  /** Semantically light verb that yields to an immediately following stronger administration head. */
  supportVerb?: boolean;
  /** Positive action whose condition belongs to safety/instruction scope, not PRN administration scope. */
  safetyScopeTarget?: boolean;
  acceptsAmount?: boolean;
  /** Whether an amount argument on this action defines the medication dose. */
  definesDose?: boolean;
  /** Optional primary coding when an institution owns the action terminology. */
  coding?: FhirCoding;
  /** Exact external terminology mappings; never fuzzy/approximate mappings. */
  externalCodings?: FhirCoding[];
  /** Standard-coded parts of the instruction; preserve its local action coding. */
  semanticComponents?: InstructionActionSemanticComponent[];
}

export interface MedicationInstructionActionInput
  extends Partial<MedicationInstructionActionDefinition> {
  semanticClass?: string;
}

export interface MedicationInstructionConceptDefinition {
  /** Wording of an explicitly quantified occurrence of this same noun. */
  quantifiedLabels?: Partial<Record<"all"|"both",Readonly<Record<string,string>>>>;
  /** Discrete registered product form named by this Object; never an authored count. */
  doseFormUnit?: string;
  /** A stated formulation can qualify a physical measure. A liquid is not a discrete solid presentation or a ribbon length. Neither form supplies an amount or Route. */
  measuredProductForm?: true | "liquid";
  /** This Object denotes a procedure or device operation with an optional physical setting. */
  operationalObject?: true;
  /** A clinical fluid may be the selected infusate of a flow administration. */
  infusionMaterial?: true;
  /** A dietary material can be an independent ingestive direction without a measured medication. */
  dietaryMaterial?: true;
  /** An instruction-owned Object retains its own temporal complements. */
  localInstructionObject?: true;
  /** Event code a Time argument selecting this concept denotes. */
  eventTiming?: EventTiming;
  code: string;
  role: AdviceArgumentRole;
  /** The registered activity can itself close an instruction predicate. */
  conditionEvent?: true;
  /** This condition is about a medication occurrence rather than a patient finding. */
  conditionDomain?: AdviceArgument["conditionDomain"];
  /** This situation also names a patient-driven symptom indication. These are
   * its nominal wordings (e.g. "symptoms"), not a clinical diagnosis. */
  indicationNoun?: Readonly<Record<string,string>>;
  /** An authored following duration measures this selected activity. */
  measuredActivity?: true;
  /** A complete unqualified nominal refers to the administration's selected site. */
  administrationSiteReference?: true;
  /** A registered compound noun may entail a second independently typed
   * argument, e.g. a temporal material "before first use" also supplies
   * its explicit first-use event. Not a free-form text rewrite. */
  impliedArgument?: {
    role: AdviceArgumentRole;
    conceptId: string;
    relation: AdviceRelation;
  };
  display: string;
  i18n?: Record<string, string>;
  aliases?: string[];
  /** Existing activity aliases that can head an independent command after coordination. */
  verbalAliases?: string[];
  /** Locale-specific parser lexemes; display translations are not implicitly grammar-active. */
  localeAliases?: Record<string, string[]>;
  coding?: FhirCoding;
  externalCodings?: FhirCoding[];
  /** Separately coded head and modifiers when there is no equivalent code for the whole phrase. */
  components?: InstructionConceptComponent[];
}

export interface MedicationInstructionConceptInput
  extends Partial<MedicationInstructionConceptDefinition> {
  role?: AdviceArgumentRole;
}

export type MedicationDateOrder = "DMY" | "MDY";

export interface MedicationDatePlausibleWindow {
  /** Maximum inferred-year distance into the past. Defaults to 5 years. */
  pastYears?: number;
  /** Maximum inferred-year distance into the future. Defaults to 10 years. */
  futureYears?: number;
}

export interface MedicationDatePolicy {
  /** Enabled calendar resolver ids, in preference order. Defaults by detected locale. */
  calendars?: string[];
  /**
   * Numeric date field order. Defaults to DMY for every locale.
   * MDY is accepted only when explicitly requested by the caller.
   */
  dateOrder?: MedicationDateOrder;
  /** ISO date used to resolve two-digit years. Defaults to the current date. */
  referenceDate?: string;
  /** Plausibility window applied only to inferred two-digit years. */
  plausibleWindow?: MedicationDatePlausibleWindow;
  /** How to handle multiple valid calendar interpretations. Defaults to prefer-first. */
  ambiguity?: "prefer-first" | "reject";
}

export interface MedicationDateResolverContext {
  locale: string;
  referenceDate: string;
}

export interface MedicationDateResolverResult {
  /** Gregorian year used in the normalized ISO date. */
  isoYear: number;
  /** Full year in the resolver's source calendar. */
  calendarYear: number;
  /** Whether a two-digit source year was expanded. */
  inferredYear: boolean;
}

export interface MedicationDateResolver {
  /** Stable resolver/calendar id, e.g. gregory or buddhist. */
  id: string;
  resolveYear(
    sourceYear: number,
    sourceYearDigits: number,
    context: MedicationDateResolverContext
  ): MedicationDateResolverResult | undefined;
  /**
   * Optional reverse mapping used when the source omitted a year and the
   * parser inferred an ISO year from the reference date.
   */
  calendarYearFromIsoYear?(isoYear: number): number | undefined;
}

/** Terminology maps and their nested entries are immutable by contract. To
 * change terms, provide a replacement map; registered providers are replaced
 * through registration. Parsing does not scan catalogs to detect mutations. */
export interface ParseOptions extends FormatOptions {
  /**
   * Optional medication context that assists with default unit inference.
   * May be omitted or explicitly set to null when no contextual clues exist.
   */
  context?: MedicationContext | null;
  /**
   * Advanced date interpretation overrides. Ordinary callers can omit this:
   * locale-relevant calendar resolvers are enabled automatically.
   */
  datePolicy?: MedicationDatePolicy;
  routeMap?: Record<string, RouteCode>;
  unitMap?: Record<string, string>;
  /**
   * Institution/application procedural vocabulary. Map keys are accepted
   * surface forms; definitions may use any coding system and may add aliases.
   * Unknown text still remains opaque rather than being guessed.
   */
  instructionActionMap?: Record<string, MedicationInstructionActionInput>;
  /**
   * Institution/application argument vocabulary for substances, containers,
   * results, activities, etc. Body sites still use the richer siteCodeMap.
   */
  instructionConceptMap?: Record<string, MedicationInstructionConceptInput>;
  freqMap?: Record<
    string,
    {
      timesPerDay?: number;
      intervalHours?: number;
      intervalDays?: number;
      intervalWeeks?: number;
    }
  >;
  whenMap?: Record<string, EventTiming>;
  /**
   * Allows supplying institution-specific event clock anchors so parsed
   * EventTiming arrays can be ordered chronologically for that locale.
   */
  eventClock?: EventClockMap;
  allowDiscouraged?: boolean;
  /**
   * When enabled the parser will assume a single discrete unit (e.g., one
   * tablet/capsule) when no explicit dose is provided and the inferred unit is
   * countable.
   */
  assumeSingleDiscreteDose?: boolean;
  /**
   * Enables inferring with-meal timings. `true` and `"cadence"` preserve the
   * legacy behavior: explicit meal abbreviations (AC/PC/C) and cadence-only
   * instructions may expand into breakfast/lunch/dinner/(bedtime). `"explicit"`
   * expands only explicit generic meal timing and never invents meal anchors
   * from cadence alone. Works with `context.mealRelation` when cadence expansion
   * is enabled.
   */
  smartMealExpansion?: boolean | "explicit" | "cadence";
  /**
   * Optional route/dosage-form policy overrides for smart meal expansion.
   * When omitted, the parser uses its built-in default heuristic.
   * Exclusions take precedence over includes.
   */
  smartMealExpansionScope?: SmartMealExpansionScope;
  /**
   * Enables parsing meal dash shorthand like `1-0-1` / `1-0-0-1` into
   * multiple dosage clauses aligned to breakfast/lunch/dinner/(bedtime).
   * Optional trailing `ac` / `pc` maps meal anchors to before/after meal
   * variants.
   */
  enableMealDashSyntax?: boolean;
  /**
   * Controls which meal pair is assumed for twice-daily meal expansions.
   * Defaults to "breakfast+dinner" to mirror common clinical practice.
   */
  twoPerDayPair?: "breakfast+dinner" | "breakfast+lunch";
  /**
   * Allows disabling recognition of household volume units such as teaspoon
   * and tablespoon when set to false. Defaults to true.
   */
  allowHouseholdVolumeUnits?: boolean;
  /**
   * Allows mapping normalized site phrases (e.g., "left arm") to
   * institution-specific codings. Keys are normalized with the same logic as
   * the default site dictionary (trimmed, lower-cased, collapsing whitespace).
   */
  siteCodeMap?: Record<string, BodySiteDefinition>;
  /**
   * Defaults to true. When true, parsed spatial body-site phrases without a
   * direct pre-coordinated site code may emit SNOMED topographical modifier
   * postcoordination in FHIR Dosage.site.coding while preserving the structured
   * spatial-relation extension.
   */
  bodySitePostcoordination?: boolean;
  /**
   * Explicit selections that override automatic site resolution for matching
   * phrases. Useful when custom dictionaries provide multiple options but a UI
   * workflow needs to pin a particular coding for a given match or range.
   */
  siteCodeSelections?: SiteCodeSelection | SiteCodeSelection[];
  /**
   * Callback(s) that can translate detected site text into a coded body site.
   * Return a promise when using asynchronous terminology services.
   */
  siteCodeResolvers?: SiteCodeResolver | SiteCodeResolver[];
  /**
   * Callback(s) that surface possible coded body sites for interactive flows
   * when the parser cannot confidently resolve a site, or the input explicitly
   * requested a lookup via `{site}` placeholders.
   */
  siteCodeSuggestionResolvers?: SiteCodeSuggestionResolver | SiteCodeSuggestionResolver[];
  /**
   * Optional application/institution symptom vocabulary shared by conditions,
   * PRN indications, HPSG symptom recognition, and suggestion surfaces.
   */
  symptomMap?: Record<string, SymptomDefinition>;
  /**
   * Backward-compatible PRN-specific symptom overrides. When both maps define
   * the same surface, this narrower PRN map takes precedence.
   */
  prnReasonMap?: Record<string, PrnReasonDefinition>;
  /**
   * Explicit selections that override automatic PRN reason resolution.
   */
  prnReasonSelections?: PrnReasonSelection | PrnReasonSelection[];
  /**
   * Callback(s) that can translate PRN reason text into a coded concept.
   */
  prnReasonResolvers?: PrnReasonResolver | PrnReasonResolver[];
  /**
   * Callback(s) that provide PRN reason suggestions when automatic resolution
   * fails or a `{reason}` placeholder explicitly requests lookup.
   */
  prnReasonSuggestionResolvers?:
  | PrnReasonSuggestionResolver
  | PrnReasonSuggestionResolver[];
}

export interface CanonicalDoseRange {
  low?: number;
  high?: number;
}

export interface CanonicalDoseExpr {
  /** Counted dose allocation, distinct from the number of anatomical targets. */
  allocation?: "total" | "per-target";
  /** Explicitly assumed one discrete dose from caller policy, not source
   * evidence. Roundtrip source wording can remain unchanged for this case. */
  defaulted?: boolean;
  /** Unit at the time the one-dose default was inferred. An edited unit
   * must not inherit permission to replay amountless source wording. */
  defaultedUnit?: string;
  /** The imported R5 row still matches its persisted clinical fingerprint.
   * Only source-preserving realization consults this fact; canonical
   * execution ignores it. No source wording is reparsed to infer a dose. */
  sourceDoseVerified?: boolean;
  value?: number;
  range?: CanonicalDoseRange;
  unit?: string;
  /** Resolved Quantity unit identity for clinical scope in the compact display
   * view. The authored unit label and complete native quantity stay unchanged. */
  unitIdentity?: string;
  /** Exact authored comparator; scalar doseQuantity uses the EMA extension in both R5 and R6. */
  comparator?: FhirR6Quantity["comparator"];
  evidence?: CanonicalEvidence[];
}

export interface CanonicalRouteExpr {
  code?: RouteCode;
  text?: string;
  /** Selected Coding label supplements the coded route; whole-concept text remains authoritative. */
  codingDisplay?: string;
  inferred?: boolean;
  evidence?: CanonicalEvidence[];
}

export interface CanonicalSiteExpr {
  text?: string;
  i18n?: Record<string, string>;
  coding?: BodySiteCode;
  spatialRelation?: BodySiteSpatialRelation;
  restrictions?: BodySiteRestriction[];
  administrationTargetCount?: number;
  source?: "abbreviation" | "text" | "selection" | "resolver";
  inferred?: boolean;
  evidence?: CanonicalEvidence[];
  range?: TextRange;
}

export type AdministrationTargetCoordinationKind =
  | "conjunction"
  | "disjunction"
  | "mixed";

/**
 * A grammatical coordination of administration sites. Each target is an
 * independently typed site atom; the relation is retained before the singular
 * FHIR Dosage.site projection chooses whether conjunction fan-out is needed.
 */
export interface CanonicalAdministrationTargetGroup {
  coordination: AdministrationTargetCoordinationKind;
  sourceText: string;
  range?: TextRange;
  targets: CanonicalSiteExpr[];
}

export interface CanonicalMethodExpr {
  text?: string;
  _text?: FhirR6PrimitiveElement;
  coding?: FhirCoding;
  evidence?: CanonicalEvidence[];
}

export interface CanonicalOccurrenceCapExpr {
  max: number;
  period: number;
  periodUnit: FhirPeriodUnit;
}

/** Explicit maximum medication quantity within a recurring period. */
export interface CanonicalDosePeriodMaximumExpr {
  amount: number;
  unit: string;
  /** Exact authored Quantity operator, including EMA-coded approximate R5 limits. */
  amountComparator?: FhirR6Quantity["comparator"];
  period: number;
  periodUnit: FhirPeriodUnit;
  periodComparator?: FhirR6Quantity["comparator"];
}

export interface CanonicalActivityTimingExpr {
  relation: "before" | "after";
  activity: {
    text: string;
    /** Explicit language declared on this independently supplied activity label. */
    sourceLocale?: string;
    i18n?: Record<string, string>;
    coding?: FhirCoding;
  };
  /** Exact offset from the activity in minutes. */
  offset?: number;
  /** Minimum offset from the activity in minutes. */
  offsetMin?: number;
  /** Maximum offset from the activity in minutes. */
  offsetMax?: number;
}

/** Caller-resolved daily administration window. Unlike a WHEN anchor, this
 * bounds recurring opportunities rather than defining one administration.
 * Both endpoints are clinical EventTiming codes, never inferred clock times.
 */
export interface CanonicalEventWindowExpr {
  start: EventTiming;
  end: EventTiming;
}

export interface CanonicalCalendarEventExpr {
  /** Gregorian ISO calendar date used for date-only FHIR Timing.event values and display. */
  isoDate: string;
  /** Original timestamp-valued FHIR Timing.event value, retained losslessly when present. */
  fhirDateTime?: string;
  /** Resolver/calendar that interpreted the source year. */
  calendar: string;
  /** Full source-calendar year after any two-digit expansion. */
  calendarYear: number;
  month: number;
  day: number;
  /** Exact source fragment representing this event or inherited day. */
  sourceText: string;
  /** True when a two-digit source year was expanded using the reference date. */
  inferredYear?: boolean;
}

/** A recognized cycle-day restriction whose calendar eligibility is unresolved.
 * Independent dose/route/clock fields remain useful for clinician editing.
 */
export interface CanonicalCycleDayConstraint {
  days: number[];
  /** Closed numbered positions in the cycle. This is not an active-course
   * duration or a treatment maximum; never enumerate a numeric interval. */
  dayRanges?: {low:number;high:number}[];
  cycleConcept?: FhirR6Coding;
  /** An authored treatment start ordinal, distinct from a day of eligibility. */
  startDay?: number;
  /** Maximum number of treatment days in one cycle. */
  maxTreatmentDays?: number;
  /** Authored event defining day one. */
  dayOneEvent?: FhirR6Coding;
  dayOneSourceText?: string;
  periodDays?: number;
  cycles?: number;
  anchor?: string;
  reason: string;
  sourceText: string;
  /** Edit-sensitive receipt for this selected local modifier, not for the dose. */
  sourceBaseline?: string;
}

/** Preferred wording and coding of one original event noun when its stock
 * display does not identify the selected concept in the active vocabulary.
 * This is not an additional appointment, offset, or executable condition. */
export interface CanonicalEventNoun {
  when: EventTiming;
  relation?: "before" | "after" | "with";
  noun: { text:string; coding?:FhirCoding[]; i18n?:Record<string,string> };
}
export interface CanonicalScheduleExpr {
  eventNouns?: CanonicalEventNoun[];
  /** Present on imported schedules when an event names the single explicit clock. */
  clockQualifier?: EventTiming;
  /** Exclusive event-offset daughters, lowered to ordinary native choice members. */
  eventAlternatives?: Array<Pick<CanonicalScheduleExpr, "when" | "timeOfDay" | "offset" | "offsetMin" | "offsetMax" | "count">>;
  /** Required cycle-day eligibility; do not execute the independent cadence until resolved. */
  cycleDayConstraint?: CanonicalCycleDayConstraint;
  /** Typed whole-course interval for a recurring active/rest construction. */
  repeatCycle?: FhirQuantity;
  /** Explicit finite number of whole-course repetitions; absent means unbounded. */
  repeatCount?: number;
  /** Explicit local-clock interval window; not a list of endpoint doses. */
  clockWindow?: { start: string; end: string; endInclusive: boolean };
  /** Weekday occurrence in each month; -1 denotes the last occurrence. */
  weekdayOrdinal?: -1 | 1 | 2 | 3 | 4 | 5;
  /** Source-anaphoric timing (e.g. "at the same times") awaiting a licensed
   * previous regimen daughter. Resolved within HPSG/regimen, never by FHIR. */
  timingReference?: "previous" | "previous-weekday-complement";
  /** Source-relative phase onset; phaseStartReference selects civil-day
   * midnight instead of the default clock-preserving treatment start. */
  treatmentStartOffsetDays?: number;
  /** Local-day origin or preceding-phase completion, never a guessed
   * count-to-treatment-day conversion. */
  phaseStartReference?: "previous-phase-next-day" | "previous-phase-end" | "treatment-day-start";
  /** Elapsed delay from each opportunity in this explicitly retained base schedule. */
  administrationOffsetMinutes?: number;
  timingCode?: string;
  /** Selected source identity. The separate preview string may also come
   * from uncoded text and cannot itself establish the original clock key. */
  sourceTimingCoding?: Pick<FhirCoding,"system"|"code"|"_system">;
  /** Independent authored Timing.code.text, separate from the cadence code. */
  timingText?: string;
  /** Label selected from an explicit nonstandard Coding, never a cadence abbreviation. */
  timingTextIsLiteral?: true;
  count?: number;
  countMax?: number;
  /** Explicit shared administration allowance; a finite total is optional.
   * Independently authored members retain their own cap policies. */
  sharedCount?: {
    groupId: string;
    count?: number;
    countMax?: number;
    /** Clock partitions of one authored administration retain its complete cap policy. */
    sameAdministration?: true;
  };
  duration?: number;
  durationMax?: number;
  /** Preserve an authored duration range even when only one endpoint exists. */
  durationIsRange?: true;
  durationUnit?: FhirPeriodUnit;
  /** Unit of the upper duration endpoint when distinct from durationUnit. */
  durationMaxUnit?: FhirPeriodUnit;
  /** Authored unit labels are independent of the normalized temporal codes. */
  durationUnitLabel?: string;
  durationMaxUnitLabel?: string;
  /** Typed qualifiers for the beginning/end of the prescribed duration.
   * They are independent for FHIR boundsRange, and R5 approximation uses
   * EMA Quantity Operator instead of an unsupported native "~". */
  durationComparator?: FhirR6Quantity["comparator"];
  durationMaxComparator?: FhirR6Quantity["comparator"];
  /** Earliest calendar date/time on which this schedule becomes active. */
  boundsStart?: string;
  /** Latest inclusive calendar date/time on which this schedule remains active. */
  boundsEnd?: string;
  /** Duration of each administration occurrence, distinct from regimen bounds duration. */
  administrationDuration?: number;
  administrationDurationMax?: number;
  administrationDurationUnit?: FhirPeriodUnit;
  /** Qualifier on each administration duration, distinct from course length. */
  administrationDurationComparator?: FhirR6Quantity["comparator"];
  /** Independently authored occurrence endpoints, distinct from scalar duration. */
  administrationDurationRange?: import("./canonical/course").CanonicalRange;
  frequency?: number;
  /** All divided administrations occur on the first day of each whole civil-day interval. */
  frequencyWithinDay?: true;
  frequencyMax?: number;
  period?: number;
  periodMax?: number;
  periodUnit?: FhirPeriodUnit;
  /** Exact event offset in minutes, matching FHIR Timing.repeat.offset. */
  offset?: number;
  /** Minimum event offset in minutes when the source says “at least”. */
  offsetMin?: number;
  /** Maximum event offset in minutes when the source says “at most”. */
  offsetMax?: number;
  dayOfWeek?: FhirDayOfWeek[];
  /** Source-specified calendar days of each month, not medication dose amounts. */
  dayOfMonth?: number[];
  when?: EventTiming[];
  timeOfDay?: string[];
  /** Typed recurring window, distinct from an instantaneous WHEN event. */
  eventWindow?: CanonicalEventWindowExpr;
  /** Explicit calendar occurrences, projected to FHIR Timing.event. */
  calendarEvents?: CanonicalCalendarEventExpr[];
  activityTiming?: CanonicalActivityTimingExpr[];
  occurrenceCap?: CanonicalOccurrenceCapExpr;
  /** Quantity cap, distinct from occurrenceCap's maximum administration count. */
  maxDosePerPeriod?: CanonicalDosePeriodMaximumExpr[];
  /** Quantity ceiling for each administration, independent of a time period. */
  maxDosePerAdministration?: Pick<CanonicalDosePeriodMaximumExpr, "amount" | "unit" | "amountComparator">[];
  evidence?: CanonicalEvidence[];
}

/** Schedule fields explicitly contributed by typed grammar evidence. */
export type CanonicalScheduleSemanticField = Exclude<keyof CanonicalScheduleExpr, "evidence" | "timingTextIsLiteral" | "openEndedStart">;

export interface CanonicalPrnReasonExpr {
  text?: string;
  i18n?: Record<string, string>;
  coding?: FhirCoding;
  spatialRelation?: BodySiteSpatialRelation;
  /** The selected typed complement of this indication, never an administration guard. */
  predicate?: Extract<CanonicalInstructionCondition, { role: AdviceArgumentRole } | { operator: "not" }>;
  /** The selected positive indication supplies nominal wording while this
   * original predicate and these derived reason fields remain current. */
  nominalWording?: {
    predicate: Extract<CanonicalInstructionCondition, { role: AdviceArgumentRole }>;
    text?: string;
    coding?: FhirCoding;
    i18n?: Record<string, string>;
  };
  /** Jointly required findings of one indication. Alternative indications remain separate reasons. */
  conjunction?: Extract<CanonicalInstructionCondition, { operator: "all" | "any" }> & { operator: "all" };
  /** Clinical trigger phase qualifying this PRN reason, e.g. symptom onset. */
  triggerPhase?: "onset";
}

export interface CanonicalPrnExpr {
  enabled: boolean;
  reason?: CanonicalPrnReasonExpr;
  reasons?: CanonicalPrnReasonExpr[];
  evidence?: CanonicalEvidence[];
}

/** A stated gross amount whose count of parts cannot be reduced to a single
 * number. It belongs to the instruction, never to doseAndRate or a schedule. */
export interface CanonicalUnresolvedPartition {
  counts: { kind: "range" | "choice"; first: number; second: number };
  gross: Pick<CanonicalDoseExpr, "value" | "range" | "unit" | "comparator">;
  interval?: { period: number; periodUnit: FhirPeriodUnit };
}

export interface CanonicalAdditionalInstructionExpr {
  unresolvedPartition?: CanonicalUnresolvedPartition;
  /** The selected construction either modifies the administration or owns an
   * independently authored action head. Compilation never infers this from text. */
  attachment?: "administration" | "independent";
  /** An explicit count of parts of this gross amount, with no interval or visit. */
  undatedPartitionCount?: number;
  /** Recognized occurrence maximum whose authored window has no numeric execution policy. */
  unresolvedMaximum?: { count: number; scope: "period" | "administration" };
  /** An authored maximum without a single licensed numeric ceiling or period remains text. */
  textualMaximum?: { scope: "dosage" | "period" | "administration"; valueAsText: "count" | "quantity" };
  text?: string;
  i18n?: Record<string, string>;
  coding?: FhirCoding;
  frames?: AdviceFrame[];
  evidence?: CanonicalEvidence[];
}

/** A procedural condition reuses the existing coded argument at its leaves.
 * Boolean scope is distinct from medication administration eligibility. */
export type CanonicalInstructionCondition =
  | (AdviceArgument & { aspect?: "persists" | "worsens";
      /** The selected predicate's live observation fields, independent of wording. */
      measurement?: Extract<MedicationCondition, { kind: "measurement" }>;
      /** Localized labels for the selected measurement, not the whole predicate. */
      measurementLabels?: Record<string, string> })
  | { operator: "all" | "any"; operands: CanonicalInstructionCondition[];
      /** Complete source selected by the compound predicate mother. */
      text?: string; span?: TextRange; sourceExtensions?: FhirExtension[] }
  | { operator: "not"; operands: [CanonicalInstructionCondition];
      text?: string; span?: TextRange; sourceExtensions?: FhirExtension[] };

export interface CanonicalInstructionRelation {
  /** Retained wire annotations are source data, never relationship semantics. */
  sourceId?: string;
  sourceExtensions?: FhirExtension[];
  /** Retained Coding annotations; the current typed kind owns meaning. */
  sourceKindCoding?: FhirCoding;
  kind: AdviceRelation;
  /** The selected grammar inferred this relation from a punctuation connector. */
  implicit?: boolean;
  fromActionIndex?: number;
  toActionIndex: number;
  /** The other endpoint is the selected canonical administration, which has no action node. */
  administrationTarget?: true;
  /** The selected canonical administration is the source endpoint, with no action node. */
  administrationSource?: true;
  text?: string;
  /** A restrictive condition marker belongs to the relation, not to its symptom. */
  restrictive?: true;
  /** The selected relation is an alternative cue. Its predicate, if resolved,
   * comes from a separate antecedent rather than this cue's text. */
  alternativeCue?: true;
  /** A complete registered predicate selected for this instruction scope. */
  condition?: CanonicalInstructionCondition;
  /** Temporal adjunct of the complete predicate, separate from its action. */
  conditionTiming?: AdviceArgument;
  /** The regimen target binder proved the complete medication nominal on this
   * conditional action. An absent/false value cannot authorize its suppression. */
  targetBindingComplete?: boolean;
  span?: TextRange;
}

export interface CanonicalInstructionCoverage {
  /** Opaque FHIR annotations stay with this coverage record. */
  sourceId?: string;
  sourceExtensions?: FhirExtension[];
  understoodCharacters: number;
  opaqueCharacters: number;
  ratio: number;
  complete: boolean;
}

export interface CanonicalInstructionGraph {
  /** Ordered, language-neutral procedural/administration actions. */
  actions: AdviceFrame[];
  /** Explicit temporal/conditional relationships between actions or source clauses. */
  relations?: CanonicalInstructionRelation[];
  /** Source span of the canonical primary administration head, when known. */
  primaryAdministrationSpan?: TextRange;
  /** Selected typed source owners, independent of later clinical edits.
   * An absent binding has no retained graph owner; source wording and quantity
   * similarity do not supply a missing relationship. */
  primaryOwnership?: {
    /** True marks a measured secondary dose pending review. False records an
     * explicit resolution. An older graph can omit this field altogether. */
    unresolvedFollowUpDose?: boolean;
    /** The selected native Action program is non-dosing, including provider-defined Actions. */
    instructionOnly?: true;
    administrationActionIndex?: number;
    dose?: {
      actionIndex: number;
      argumentIndex: number;
      /** Retained Time argument which qualifies this dose's selected daily clock. */
      clockDaypartArgumentIndex?: number;
      /** Selected preparation role of this bound quantity; it is not an administration action. */
      preparation?: "amount" | "theme";
    };
    /** Opaque annotations retained independently of the active source binding. */
    sourceId?: string;
    sourceExtensions?: FhirExtension[];
  };
  /** Structural source daughters selected by HPSG. Retained independently of
   * locale wording so fresh wire consumers do not reinterpret patient text. */
  connectorSpans?: CanonicalInstructionConnector[];
  /** Source fragments the parser deliberately did not assign semantics to. */
  opaqueSpans?: CanonicalSourceSpan[];
  coverage?: CanonicalInstructionCoverage;
  /** Original FHIR Element identity of the graph wrapper. */
  sourceId?: string;
  /** Unrecognized graph children retained at their original FHIR owner. */
  sourceExtensions?: FhirExtension[];
  /** Whole-source replay was rejected because this graph includes another
   * administration's source. Its actions and original text remain retained. */
  sourceProjectionVerified?: false;
  /** Absolute offset of the first source character when this graph owns a local excerpt. */
  sourceOffset?:number;
  /** Original coordinates and local character offsets for a discontinuous excerpt.
   * Separators in sourceText are display only and have no original coordinate. */
  sourceParts?: (TextRange & {textOffset:number;sourceId?:string;sourceExtensions?:FhirExtension[]})[];
  /** Exact original source represented by this graph. */
  sourceText: string;
  /** Source language when it can be determined without guessing. */
  sourceLocale?: string;
}

/** Authored pieces of a selected constituent. Positions are absolute in the
 * original input. A discontinuous selection has an enclosing range, but its
 * display text is an excerpt (ellipses), not a verbatim contiguous sentence. */
export interface SelectedSourceText extends TextRange {
  text: string;
  fragments?: readonly (TextRange & {text:string})[];
}

export interface CanonicalSourceSpan extends TextRange {
  /** This original unresolved qualifier is governed by the same administration. */
  administrationModifier?: "adjacent"|"comma";
  /** Opaque FHIR annotations stay with this source span. */
  sourceId?: string;
  sourceExtensions?: FhirExtension[];
  text: string;
  tokenIndices?: number[];
  /** Conjunction or disjunction selected by the originating lexical sign. */
  coordination?: Exclude<AdministrationTargetCoordinationKind, "mixed">;
}

/** Endpoints belong to the projected Action array, never to native evidence. */
export interface CanonicalInstructionConnector extends CanonicalSourceSpan {
  /** The primary administration's cadence is conjoined with this Activity
   * argument of that same administration, not another scheduled dose. */
  cadenceActivityArgumentIndex?: number;
  /** A selected Action and its unresolved coordinate in the owning clause's
   * additional instructions. An opaque endpoint never denotes an Action. */
  opaqueEndpoints?: { leftActionIndex: number; rightInstructionIndex: number };
  /** Selected instruction endpoints only. A lexical connective alone does
   * not establish a pair of Actions or an executable dosage choice. */
  actionEndpoints?: {
    leftActionIndex: number;
    rightActionIndex: number;
    explicitRight?: true;
  };
}

/** Lexical grammatical role carried from the originating typed sign.
 * Production names remain diagnostic labels, never semantic dispatch keys. */
export type CanonicalLexicalCategory = "dose" | "method" | "route" | "site" | "prn" | "connector" | "instruction" | "workflow";

export interface CanonicalEvidence {
  rule: string;
  /** Role of the actual lexical sign, independent of the grammar-rule label. */
  lexicalCategory?: CanonicalLexicalCategory;
  /** Clinical role supplied by the typed sign. For conditions, the first span
   * owns the antecedent; later spans may retain ancillary no-dose branches. */
  clinicalKind?: "condition" | "calendar-exclusion" | "treatment-pause" | "course-boundary" | "unresolved";
  spans: CanonicalSourceSpan[];
  /** Exact schedule semantics owned by this evidence, independent of rule names. */
  scheduleFields?: CanonicalScheduleSemanticField[];
  score?: number;
  note?: string;
}

/**
 * Clinical adjuncts are grammatical facts on a typed administration clause.
 * Local surface recognizers produce them; HPSG constructions determine their
 * scope; FHIR only projects the resulting semantics. Raw/source data is kept.
 */
export interface CanonicalClinicalAdjuncts {
  /** Authored event boundaries selected by the administration grammar. */
  courseStart?: CanonicalBoundary;
  courseEnd?: CanonicalBoundary;
  /** Finite medication-free interval selected by a typed withholding head. */
  treatmentPause?: { durationDays: number; range: TextRange };
  condition?: MedicationCondition;
  /** Source-typed calendar membership, distinct from unrelated clinical guards. */
  calendarDayCondition?: MedicationCondition;
  /** Typed nominal reference of a conditional administration instruction.
   * Resolved across related regimen daughters before any FHIR lowering. */
  conditionTarget?: {
    /** Selected withholding action owning this nominal reference during binding. */
    sourceActionRanges?: TextRange[];
    /** The action owns a local Duration; retain bounded advice rather than an
     * executable predicate with no temporal extent. */
    durationBounded?: true;
    /** A complete interval on the withholding target, evaluated against
     * actual dose times when the standing schedule lacks explicit clocks. */
    clockWindow?: CanonicalScheduleExpr["clockWindow"];
    /** A single directional limit on the actual selected dose time.
     * An authored quantity narrows the comparison to the exact offset. */
    clockLimit?: AdviceClockLimit;
    /** A withholding interval with an incomplete clock. Its authored
     * endpoints stay on the Action, never an inferred daily position. */
    incompleteClockWindow?: true;
    /** Parse-only source coverage: recognized target facts do not cover an
     * additional authored nominal remainder. Never serialized as wire state. */
    hasUnconsumedSource?: true;
    /** A selective condition has no authored share of a common metric total. */
    allocationUnresolved?: true;
    /** A recognized guard retained on an unresolved nominal reference, never
     * executed against an unrelated administration. */
    condition?: MedicationCondition;
    /** Quantified prohibition binds only to the same existing administration dose. */
    dose?: CanonicalDoseExpr;
    /** A named administration site narrows this target independently of its dose. */
    site?: CanonicalSiteExpr;
    when?: EventTiming[];
    /** Selected relative event displacement in minutes; a bare slot omits it. */
    offset?: number;
    offsetMin?: number;
    offsetMax?: number;
    /** Explicit existing clock slots selected by the nominal dose object. */
    timeOfDay?: string[];
    /** Lexical daypart membership over already stated clocks; creates no times. */
    clockRanges?: { startHour: number; endHour: number }[];
    quantifier?: "all" | "both";
    /** Coordinated targets retain each independently qualified dose and slot. */
    members?: NonNullable<CanonicalClinicalAdjuncts["conditionTarget"]>[];
    /** Calendar restrictions owned by this target, pending regimen binding. */
    excludedDates?: string[];
    excludedWeekdays?: FhirDayOfWeek[];
  };
  excludedDates?: string[];
  excludedWeekdays?: FhirDayOfWeek[];
  /** Local source spans for lint ownership, not inherited donor spans. */
  localRanges?: TextRange[];
  evidence?: CanonicalEvidence[];
}

/** A complete administration technique selected by the clinical grammar. */
export type CanonicalAdministrationTechnique = "occlusive-dressing" | "swish-spit" | "swish-swallow";

export interface CanonicalSigClause {
  /** Display projection only: the exact selected operand already rendered as
   * a separate structured rate, never the underlying per-visit quantity. */
  renderedRateArgument?: AdviceArgument;
  /** Current dose/timing proof for replaying retained source, including dose-less clauses. */
  sourceProjectionVerified?: boolean;
  /** Presentation-only: the imported row's original default wording belongs
   * to its structured administration, not merely a free-text FHIR note. */
  sourceWordingAgreed?: true;
  /** Retained wire-source evidence that this primary's structured schedule owned clocks. */
  sourceHasStructuredClocks?: boolean;
  /** Retained wire-source evidence that this primary's structured schedule owned event anchors. */
  sourceHasStructuredEvents?: boolean;
  /** Original structured primary site ownership; graph-only sites remain independent facts. */
  sourceHasStructuredSite?: boolean;
  kind: "administration";
  /** Source-backed phase operation; resolved by the typed regimen graph. */
  regimenAdjustment?: "replace" | "add" | "replace-target";
  rawText: string;
  span?: TextRange;
  raw: CanonicalSourceSpan & SelectedSourceText;
  dose?: CanonicalDoseExpr;
  route?: CanonicalRouteExpr;
  site?: CanonicalSiteExpr;
  administrationTargetGroup?: CanonicalAdministrationTargetGroup;
  method?: CanonicalMethodExpr;
  /** Selected compound technique; interchange maps this fact to terminology only. */
  administrationTechnique?: CanonicalAdministrationTechnique;
  /** Only the executable schedule. Undefined when scheduling is unresolved. */
  schedule?: CanonicalScheduleExpr;
  /**
   * Recognized but NON-EXECUTABLE schedule features retained for review/UI.
   * An unresolved medication can still have trustworthy dose, route, site,
   * clocks and bounds. Never schedule or calculate supply from this field;
   * execution requires a resolved schedule and the dosage safety checks.
   */
  provisionalSchedule?: CanonicalScheduleExpr;
  prn?: CanonicalPrnExpr;
  clinicalAdjuncts?: CanonicalClinicalAdjuncts;
  /** Closed HPSG condition ownership, projected into instruction-graph relations. */
  instructionScopes?: Array<{
    kind: AdviceRelation; span: TextRange; target: TextRange;
    /** The separate consequent linker is covered by span but is not predicate wording. */
    conditionTextEnd?: number;
    condition?: CanonicalInstructionCondition; conditionTiming?: AdviceArgument; restrictive?: true; alternativeCue?: true;
    /** Complete selected medication targets, copied from the governing HPSG condition. */
    boundWithholdingTargets?: TextRange[];
  }>;
  patientInstruction?: string;
  /** Explicit wording supplied on the FHIR patientInstruction primitive. */
  patientInstructionI18n?: Record<string, string>;
  instructionGraph?: CanonicalInstructionGraph;
  additionalInstructions?: CanonicalAdditionalInstructionExpr[];
  leftovers: CanonicalSourceSpan[];
  evidence: CanonicalEvidence[];
  confidence: number;
  warnings?: string[];
}

export interface ParseResult {
  fhir: FhirDosage;
  shortText: string;
  longText: string;
  warnings: string[];
  meta: {
    consumedTokens: string[];
    leftoverText?: string;
    normalized: ParseNormalizedMeta;
    canonical: {
      clauses: CanonicalSigClause[];
      /** Native clinical meaning, independent of either public FHIR projection. */
      administration?: import("./canonical/course").CanonicalAdministration;
      course?: import("./canonical/course").CanonicalCourse;
    };
    siteLookups?: Array<{
      request: SiteCodeLookupRequest;
      suggestions: SiteCodeSuggestion[];
    }>;
    prnReasonLookups?: Array<{
      request: PrnReasonLookupRequest;
      suggestions: PrnReasonSuggestion[];
    }>;
  };
}

export interface ParseNormalizedMeta {
  route?: RouteCode;
  unit?: string;
  unitKind?: DoseUnitKind;
  unitSemantics?: DoseUnitSemantics;
  site?: BodySiteDetail;
  method?: { text?: string; coding?: FhirCoding };
  patientInstruction?: string;
  instructionGraph?: CanonicalInstructionGraph;
  prnReason?: ConceptSiteDetail;
  prnReasons?: ConceptSiteDetail[];
  additionalInstructions?: Array<{ text?: string; coding?: FhirCoding }>;
}

export interface BodySiteDetail {
  text?: string;
  coding?: BodySiteCode;
  spatialRelation?: BodySiteSpatialRelation;
  /** Typed site-local predicates retained for editable normalized suggestions. */
  restrictions?: BodySiteRestriction[];
  administrationTargetCount?: number;
}

export interface ConceptSiteDetail {
  text?: string;
  coding?: FhirCoding;
  spatialRelation?: BodySiteSpatialRelation;
}

export interface ParseBatchSegmentMeta {
  /** Exact authored fragments when this selection is not contiguous. */
  fragments?: SelectedSourceText["fragments"];
  index: number;
  text: string;
  range: TextRange;
}

export interface ParseBatchResult {
  input: string;
  count: number;
  /** Per-clause parser diagnostics and intermediate R5-compatible dosage shapes. */
  items: ParseResult[];
  /** Primary output: COMPLETE flat R5-like dosage array with additive R6 fields. */
  fhir: EzDosage[];
  /** Strict R6 snapshot projection of the same prescription. */
  fhirNext: FhirR6DosageInstruction;
  /** Optional R6 step/course metadata not owned by a single dose. */
  course?: EzCourseMetadata;
  shortText: string;
  longText: string;
  warnings: string[];
  meta: {
    consumedTokens: string[];
    leftoverText?: string;
    normalized: ParseNormalizedMeta;
    canonical: {
      clauses: CanonicalSigClause[];
      /** Native clinical meaning, independent of either public FHIR projection. */
      administration?: import("./canonical/course").CanonicalAdministration;
      course?: import("./canonical/course").CanonicalCourse;
    };
    siteLookups?: Array<{
      request: SiteCodeLookupRequest;
      suggestions: SiteCodeSuggestion[];
    }>;
    prnReasonLookups?: Array<{
      request: PrnReasonLookupRequest;
      suggestions: PrnReasonSuggestion[];
    }>;
    segments: ParseBatchSegmentMeta[];
  };
}

export interface LintIssue {
  /** Human-readable description of why the segment could not be parsed. */
  message: string;
  /** Original substring that triggered the issue. */
  text: string;
  /** Tokens contributing to the unparsed segment. */
  tokens: string[];
  /** Location of {@link text} relative to the caller's original input. */
  range?: TextRange;
}

export interface LintResult {
  /** Standard parse output including FHIR representation and metadata. */
  result: ParseResult;
  /** Segments of the input that could not be interpreted. */
  issues: LintIssue[];
}

export interface LintBatchResult {
  input: string;
  count: number;
  items: LintResult[];
  /**
   * Top-level compatibility fields mirroring the first parsed item so existing
   * consumers of `lintSig` can migrate incrementally.
   */
  result: ParseResult;
  issues: LintIssue[];
  meta: {
    segments: ParseBatchSegmentMeta[];
  };
}

/**
 * Maps EventTiming codes (or other institution-specific timing strings) to
 * 24-hour clock representations such as "08:00".
 */
export type EventClockMap = Record<string, string>;

/**
 * Meal timing offsets (in minutes) applied to broader AC/PC EventTiming codes.
 */
export type MealOffsetMap = Record<string, number>;

/**
 * Frequency fallback definitions used when no explicit EventTiming or interval
 * exists. Keys can be timing codes (e.g., "BID") or custom frequency tokens
 * such as "freq:2/d".
 */
export interface FrequencyFallbackTimes {
  byCode?: Record<string, string[]>;
  byFrequency?: Record<string, string[]>;
}

/**
 * Shared configuration required to generate next-due dose timestamps.
 */
export interface NextDueDoseConfig {
  timeZone?: string;
  eventClock?: EventClockMap;
  mealOffsets?: MealOffsetMap;
  frequencyDefaults?: FrequencyFallbackTimes;
}

/**
 * Options bag for next-due dose generation.
 */
export type MedicationConditionEvaluator = (condition: MedicationCondition, at: string) => boolean | undefined;

export interface NextDueDoseOptions {
  from: Date | string;
  /** Explicit course-local selection for exactly-one alternative groups.
   * Keys are getDosageAlternativeChoice(...).groupId; values are branchId.
   * Omit only for ordinary courses without mutually exclusive alternatives.
   * Parsing and editing never require a selection; execution and supply do.
   */
  alternativeChoices?: Readonly<Record<string, string>>;
  /** Evaluate structured conditions at each candidate occurrence. Omission
   * returns candidate opportunities assuming the conditions hold; these are
   * not patient-specific confirmed administrations. A supplied evaluator must
   * return true to admit an occurrence; false/undefined withhold it. */
  evaluateCondition?: MedicationConditionEvaluator;
  orderedAt?: Date | string;
  limit?: number;
  priorCount?: number;
  /** Actual prior administration timestamps used for per-period occurrence caps. */
  priorDoseTimes?: Array<Date | string>;
  timeZone?: string;
  eventClock?: EventClockMap;
  mealOffsets?: MealOffsetMap;
  frequencyDefaults?: FrequencyFallbackTimes;
  config?: NextDueDoseConfig;
}

/** Authored selectors that contributed to this occurrence. An anchor can
 * resolve to a specific meal when the schedule names a generic meal. */
export type DueDoseOrigin =
  | { readonly kind: "anchor"; readonly code: string; readonly event?: string }
  | { readonly kind: "clock" | "configured-clock"; readonly clock: string }
  | { readonly kind: "date"; readonly value: string };

/** Zero-based positions within the normalized input course, when known.
 * Source member and authored track identities are retained independently. */
export interface DueDoseSource {
  readonly stageIndex?: number;
  readonly administrationIndex?: number;
  readonly sourceMember?: number;
  readonly trackIndex?: number;
}

type ReadonlyClinicalFacts<T> = { readonly [Key in keyof T]: ReadonlyClinicalFacts<T[Key]> };

/** One accepted scheduled opportunity. Its authored quantities may be
 * ranged, rates, or otherwise dependent on clinical information. */
export interface DueDose {
  readonly time: string;
  readonly administration: ReadonlyClinicalFacts<import("./canonical/course").CanonicalAdministration>;
  readonly source?: DueDoseSource;
  readonly origins?: readonly DueDoseOrigin[];
  readonly asNeeded: boolean;
  /** Whether a clinical condition was absent, assumed, or admitted by the evaluator. */
  readonly condition: "none" | "assumed" | "evaluated";
}

/** Due times calculated with each ordered medication-instruction phase respected. */
export interface RegimenDueTimes {
  dosageIndex: number;
  sequence: number;
  phaseStart: string;
  timestamps: string[];
}

export interface TotalUnitsResult {
  totalUnits: number;
  /** Unit of totalUnits, when known. */
  unit?: string;
  /** PRN and unresolved clinical observations yield the maximum planned supply, not actual consumption. */
  quantityKind?: "scheduled" | "maximum";
  /** Human-readable basis/assumptions suitable for displaying alongside a calculated quantity. */
  explanation?: string;
  totalContainers?: number;
  totalContainerQuantity?: FhirQuantity;
  totalApproximateQuantity?: EstimatedQuantity;
  totalApproximateIngredientQuantity?: EstimatedQuantity;
}

export interface TotalUnitsOptions extends NextDueDoseOptions {
  dosage: FhirDosage | readonly EzDosage[] | FhirR6DosageInstructionInput | ParseBatchResult;
  /** Required to resolve per-kg administered doses into an actual quantity. */
  patientWeightKg?: number;
  durationValue: number;
  durationUnit: FhirPeriodUnit;
  roundToMultiple?: number;
  context?: MedicationContext;
}
