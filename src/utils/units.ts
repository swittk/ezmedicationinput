import { getDoseQuantityUnit, getStandardDoseUnitCoding, stripUcumAnnotations } from "../maps";

export const MASS_UNITS: Record<string, number> = {
    kg: 1000000,
    g: 1000,
    mg: 1,
    mcg: 0.001,
    ug: 0.001,
    microg: 0.001,
    ng: 0.000001
};

const MASS_PER_WEIGHT_UNITS: Record<string, number> = {};
for (const unit in MASS_UNITS) MASS_PER_WEIGHT_UNITS[unit + "/kg"] = MASS_UNITS[unit];

export const VOLUME_UNITS: Record<string, number> = {
    l: 1000,
    dl: 100,
    ml: 1,
    ul: 0.001,
    nl: 0.000001,
    microl: 0.001,
    cm3: 1,
    tsp: 5,
    tbsp: 15,
    // UCUM metric spoons, distinct from U.S. customary spoon codes.
    "[tsp_m]": 5,
    "[tbs_m]": 15,
    "[tsp_us]": 4.92892159375,
    "[tbs_us]": 14.78676478125
};

const VOLUME_PER_WEIGHT_UNITS: Record<string, number> = {};
for (const unit in VOLUME_UNITS) VOLUME_PER_WEIGHT_UNITS[unit + "/kg"] = VOLUME_UNITS[unit];

export function getUnitCategory(unit?: string): "mass" | "volume" | "other" {
    if (!unit) return "other";
    const u = unit.toLowerCase();
    if (MASS_UNITS[u] !== undefined) return "mass";
    if (VOLUME_UNITS[u] !== undefined) return "volume";
    return "other";
}

/** Physical dimension of the originally selected quantity unit (not a dose or role). */
export function clinicalQuantityDimension(unit:string) {
    const c=getUnitCategory(unit);
    return c!=="other" ? c : unit==="[iU]"||unit==="U" ? "biologic-activity" as const : "administration-unit" as const;
}

/** The local unit of an actual administration, before attaching a runtime.
 * A patient-mass-adjusted active unit is not a volume of carrier or strength. */
export const measuredUnitDimensions=["mass","volume","biologic-activity","administration-unit","weight-adjusted-active"] as const;
export function measuredUnitDimension(unit:string) {
    if(unit.endsWith("/kg")){
        const base=clinicalQuantityDimension(unit.slice(0,-3));
        if(base==="mass"||base==="biologic-activity")return "weight-adjusted-active" as const;
    }
    return clinicalQuantityDimension(unit);
}

/** Conversion groups retain the patient-weight denominator as a separate dimension. */
export function getUnitComparisonCategory(unit?: string): ReturnType<typeof getUnitCategory> | "mass-per-weight" | "volume-per-weight" {
    const category = getUnitCategory(unit);
    if (category !== "other" || !unit) return category;
    const normalized = unit.toLowerCase();
    if (MASS_PER_WEIGHT_UNITS[normalized] !== undefined) return "mass-per-weight";
    if (VOLUME_PER_WEIGHT_UNITS[normalized] !== undefined) return "volume-per-weight";
    return category;
}

export function getBaseUnitFactor(unit?: string): number {
    if (!unit) return 1;
    const u = unit.toLowerCase();
    return MASS_UNITS[u] ?? VOLUME_UNITS[u] ?? MASS_PER_WEIGHT_UNITS[u] ?? VOLUME_PER_WEIGHT_UNITS[u] ?? 1;
}

export function convertValue(
    value: number,
    fromUnit: string,
    toUnit: string,
    strength?: { numerator: { value: number, unit: string }, denominator: { value: number, unit: string } }
): number | null {
    const f = fromUnit.toLowerCase();
    const t = toUnit.toLowerCase();
    if (f === t) return value;

    const fCat = getUnitComparisonCategory(f);
    const tCat = getUnitComparisonCategory(t);

    // 1. Same category conversion
    if (fCat === tCat && fCat !== "other") {
        const fFactor = getBaseUnitFactor(f);
        const tFactor = getBaseUnitFactor(t);
        return (value * fFactor) / tFactor;
    }

    // 2. Cross-category conversion using strength. A common patient-weight
    // denominator remains on both sides and cancels from the concentration.
    if (strength && ((fCat === "mass" && tCat === "volume") ||
        (fCat === "volume" && tCat === "mass") ||
        (fCat === "mass-per-weight" && tCat === "volume-per-weight") ||
        (fCat === "volume-per-weight" && tCat === "mass-per-weight"))) {
        const numUnit = strength.numerator.unit.toLowerCase();
        const denUnit = strength.denominator.unit.toLowerCase();
        const numCat = getUnitComparisonCategory(numUnit);
        const denCat = getUnitComparisonCategory(denUnit);

        if (numCat === "mass" && denCat === "volume" || numCat === "volume" && denCat === "mass") {
            const massSide = numCat === "mass" ? strength.numerator : strength.denominator;
            const volSide = numCat === "volume" ? strength.numerator : strength.denominator;

            // Normalize bridge to base units (mg/mL)
            const bridgeDensity = (massSide.value * getBaseUnitFactor(massSide.unit)) / (volSide.value * getBaseUnitFactor(volSide.unit));

            if (fCat === "mass" || fCat === "mass-per-weight") {
                // Mass to Volume: value_mg / density_mg_per_ml
                const valueMg = value * getBaseUnitFactor(fromUnit);
                const valueMl = valueMg / bridgeDensity;
                return valueMl / getBaseUnitFactor(toUnit);
            } else {
                // Volume to Mass: value_ml * density_mg_per_ml
                const valueMl = value * getBaseUnitFactor(fromUnit);
                const valueMg = valueMl * bridgeDensity;
                return valueMg / getBaseUnitFactor(toUnit);
            }
        }
    }

    return null;
}

type QuantityUnit = { system?: string; code?: string; unit?: string };

/** Normalize equivalent count-unit labels before dimensional conversion. */
export function normalizeQuantityCapUnit(unit: string): string {
    const text = unit.trim().toLowerCase();
    switch (text) {
        case "tab": case "tabs": case "tablet": case "tablets": return "tab";
        case "cap": case "caps": case "capsule": case "capsules": return "cap";
        case "drop": case "drops": return "drop";
        case "nebule": case "nebules": case "respule": case "respules": return "nebule";
        default: return text;
    }
}

/** Coded identity ignores non-dimensional UCUM annotations, retaining annotation-only counts. */
export function quantityUnitIdentityCode(quantity: QuantityUnit): string | undefined {
    const code = quantity.code;
    return code && quantity.system === "http://unitsofmeasure.org"
        ? stripUcumAnnotations(code, true) || code : code;
}

/** Exact coding compares quantities without assigning an opaque code a dimension. */
export function sameCodedQuantityUnit(left: QuantityUnit | undefined, right: QuantityUnit | undefined): boolean {
    if (!left?.system || !left.code || left.system !== right?.system || !right.code) return false;
    if (left.system !== "http://unitsofmeasure.org") return left.code === right.code;
    if (left.code === right.code && left.code !== "1" && !left.code.includes("{")) return true;
    const leftCode = stripUcumAnnotations(left.code, true), rightCode = stripUcumAnnotations(right.code, true);
    // Unity counts can carry a medication presentation. Its registered label
    // distinguishes tablets from drops without changing either wire quantity.
    if ((!leftCode || leftCode === "1") && (!rightCode || rightCode === "1")) {
        const leftUnit = getQuantityComparisonUnit(left), rightUnit = getQuantityComparisonUnit(right);
        // An identical annotation-only code retains its identity without a label;
        // bare unity still cannot equate an unknown presentation with a known one.
        if (leftUnit || rightUnit) return leftUnit && rightUnit
            ? leftUnit === rightUnit : !leftCode && left.code === right.code;
    }
    return (leftCode || left.code) === (rightCode || right.code);
}

/** The calculation unit shared by numeric comparison and compatible-unit indexing. */
export function getQuantityComparisonUnit(quantity: QuantityUnit | undefined): string {
    const unit = getDoseQuantityUnit(quantity, false);
    const supported = quantity?.system === "http://unitsofmeasure.org" && quantity.code || unit.includes("/")
        ? getStandardDoseUnitCoding(unit) ??
            // Resolve the alternate UCUM litre symbol on a lookup miss without
            // changing registered codes, SI prefix case or the source quantity.
            (quantity?.system === "http://unitsofmeasure.org" && quantity.code && unit.includes("l")
                ? getStandardDoseUnitCoding(unit.replace(/l(?=\/|$)/g, "L")) : undefined)
        : undefined;
    if (quantity?.system === "http://unitsofmeasure.org" && quantity.code) {
        // Explicit UCUM codes retain their identity. Lexical aliases such as U
        // are licensed for authored unit labels, not for coded quantities.
        const code = stripUcumAnnotations(quantity.code, true);
        // Annotation-only or unity UCUM counts may use a registered presentation label.
        // A substantive UCUM expression still owns its case-sensitive identity.
        const presentation = (!code || code === "1") && supported && supported.system !== quantity.system;
        // UCUM permits both l and L for litre; SI prefix case stays significant.
        if (!presentation && (supported?.system !== quantity.system || supported.code !== code &&
            supported.code !== code.replace(/l(?=\/|$)/g, "L"))) return "";
    }
    // Registered dimensional units already carry their conversion factor.
    // Canonical coding only reconciles the remaining composite identities.
    return normalizeQuantityCapUnit(unit.includes("/") && supported?.system === "http://unitsofmeasure.org" &&
        getUnitComparisonCategory(unit) === "other" ? supported.code : unit);
}

/** Compare quantity identities before resolving their supported dimensional or
 * plain-label units. Missing labels never make distinct coded quantities equal. */
export function convertQuantityValue(
    value: number,
    from: QuantityUnit | undefined,
    to: QuantityUnit | undefined,
    strength?: Parameters<typeof convertValue>[3]
): number | null {
    if (sameCodedQuantityUnit(from, to)) return value;
    const fromUnit = getQuantityComparisonUnit(from);
    const toUnit = getQuantityComparisonUnit(to);
    if (!fromUnit && !toUnit && from && to && !from.code && !from.system && !to.code && !to.system) return value;
    if (!fromUnit || !toUnit) return null;
    return convertValue(value, fromUnit, toUnit, strength);
}

/** Dimensional multiplication/division can perturb an equal converted value.
 * Same-scale and exact coded identities retain exact numeric comparison. */
export function sameConvertedQuantityValue(
    value: number | null, expected: number,
    from: QuantityUnit | undefined, to: QuantityUnit | undefined,
    strength?: Parameters<typeof convertQuantityValue>[3]
): boolean {
    if (value === null) return false;
    if (value === expected) return true;
    if (!from || !to || !(Math.abs(value - expected) <=
        2 * Number.EPSILON * Math.max(Math.abs(value), Math.abs(expected)))) return false;
    const scale = convertQuantityValue(1, from, to, strength);
    return scale !== null && scale !== 1;
}
