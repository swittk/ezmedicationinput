import { RouteCode } from "../types";

/** Native route wording, shared by the renderer and exact stock-label checks. */
export interface RouteWording {
  verb: string;
  routePhrase?: string;
  /** Standalone, explicitly coded Route wording distinct from a site or compartment. */
  explicitRoutePhrase?: string;
  omitPhraseWithSite?: true;
  injectionCompartment?: string;
  sitePreposition?: string;
}

/** A route governing no named verb or anatomical target must stand as a
 * Route in its own right; a compartment noun can otherwise become a Site. */
export function routeWordingForNominal(terms: RouteWording, standalone: boolean): RouteWording {
  return standalone && terms.explicitRoutePhrase ? { ...terms, routePhrase: terms.explicitRoutePhrase } : terms;
}

const thai: Partial<Record<RouteCode, RouteWording>> = {
  [RouteCode["Oral route"]]: { verb: "รับประทาน", routePhrase: "ทางปาก" },
  [RouteCode["Sublingual route"]]: { verb: "อมใต้ลิ้น", routePhrase: "ใต้ลิ้น" },
  [RouteCode["Buccal route"]]: { verb: "อมกระพุ้งแก้ม", routePhrase: "ที่กระพุ้งแก้ม" },
  [RouteCode["Respiratory tract route (qualifier value)"]]: {
    verb: "สูด",
    sitePreposition: "ที่"
  },
  [RouteCode["Nasal route"]]: {
    verb: "พ่น",
    routePhrase: "ทางจมูก",
    omitPhraseWithSite: true,
    sitePreposition: "ที่"
  },
  [RouteCode["Topical route"]]: {
    verb: "ทา",
    routePhrase: "บริเวณผิวหนัง",
    omitPhraseWithSite: true,
    sitePreposition: "บริเวณ"
  },
  [RouteCode["Transdermal route"]]: {
    verb: "แปะ",
    routePhrase: "แบบแผ่นแปะผิวหนัง",
    sitePreposition: "บริเวณ"
  },
  [RouteCode["Subcutaneous route"]]: {
    verb: "ฉีด",
    routePhrase: "เข้าใต้ผิวหนัง",
    sitePreposition: "ที่"
  },
  [RouteCode["Intramuscular route"]]: {
    verb: "ฉีด",
    routePhrase: "เข้ากล้ามเนื้อ", explicitRoutePhrase: "ทางกล้ามเนื้อ",
    injectionCompartment: "362876008",
    sitePreposition: "ที่"
  },
  [RouteCode["Intravenous route"]]: {
    verb: "ฉีด",
    routePhrase: "เข้าหลอดเลือดดำ", explicitRoutePhrase: "ทางหลอดเลือดดำ",
    injectionCompartment: "181367001",
    sitePreposition: "ที่"
  },
  [RouteCode["Per rectum"]]: {
    verb: "สอด",
    routePhrase: "ทางทวารหนัก",
    omitPhraseWithSite: true,
    sitePreposition: "ที่"
  },
  [RouteCode["Per vagina"]]: {
    verb: "สอด",
    routePhrase: "ทางช่องคลอด",
    omitPhraseWithSite: true,
    sitePreposition: "ที่"
  },
  [RouteCode["Ophthalmic route"]]: {
    verb: "หยอด",
    routePhrase: "ที่ดวงตา",
    omitPhraseWithSite: true,
    sitePreposition: "ที่"
  },
  [RouteCode["Otic route"]]: {
    verb: "หยอด",
    routePhrase: "ที่หู",
    omitPhraseWithSite: true,
    sitePreposition: "ที่"
  },
  [RouteCode["Intravitreal route (qualifier value)"]]: {
    verb: "ฉีด",
    routePhrase: "เข้าดวงตา",
    sitePreposition: "ที่"
  }
};

const english: Partial<Record<RouteCode, RouteWording>> = {
  [RouteCode["Oral route"]]: { verb: "Take", routePhrase: "orally" },
  [RouteCode["Sublingual route"]]: { verb: "Use", routePhrase: "sublingually" },
  [RouteCode["Buccal route"]]: { verb: "Use", routePhrase: "buccally" },
  [RouteCode["Ophthalmic route"]]: {
    verb: "Instill",
    routePhrase: "in the eye", explicitRoutePhrase: "via ophthalmic route", omitPhraseWithSite: true,
    sitePreposition: "in"
  },
  [RouteCode["Intravitreal route (qualifier value)"]]: {
    verb: "Inject",
    routePhrase: "intravitreally", explicitRoutePhrase: "via intravitreal route",
    sitePreposition: "into"
  },
  [RouteCode["Per rectum"]]: {
    verb: "Use",
    routePhrase: "rectally", omitPhraseWithSite: true,
    sitePreposition: "into"
  },
  [RouteCode["Per vagina"]]: {
    verb: "Insert",
    routePhrase: "vaginally", omitPhraseWithSite: true,
    sitePreposition: "into"
  },
  [RouteCode["Topical route"]]: {
    verb: "Apply",
    routePhrase: "topically", omitPhraseWithSite: true,
    sitePreposition: "to"
  },
  [RouteCode["Transdermal route"]]: {
    verb: "Apply",
    routePhrase: "transdermally",
    sitePreposition: "to"
  },
  [RouteCode["Subcutaneous route"]]: {
    verb: "Inject",
    routePhrase: "subcutaneously",
    sitePreposition: "into"
  },
  [RouteCode["Intramuscular route"]]: {
    verb: "Inject",
    routePhrase: "intramuscularly", injectionCompartment: "362876008",
    sitePreposition: "into"
  },
  [RouteCode["Intravenous route"]]: {
    verb: "Inject",
    routePhrase: "intravenously", injectionCompartment: "181367001",
    sitePreposition: "into"
  },
  [RouteCode["Otic route"]]: {
    verb: "Instill",
    routePhrase: "in the ear", explicitRoutePhrase: "via otic route", omitPhraseWithSite: true,
    sitePreposition: "in"
  },
  [RouteCode["Nasal route"]]: {
    verb: "Use",
    routePhrase: "via nasal route", omitPhraseWithSite: true,
    sitePreposition: "into"
  },
  [RouteCode["Respiratory tract route (qualifier value)"]]: {
    verb: "Use",
    routePhrase: "via inhalation", omitPhraseWithSite: true,
    sitePreposition: "into"
  }
};

export const ROUTE_TERMS = { en:english, th:thai };

/** A complete native verb or phrase adds no qualification to its own
 * route. Compare declared labels only, without invoking any renderer. */
export function isStockRouteWording(route: RouteCode, content: string): boolean {
  for (const key of Object.keys(ROUTE_TERMS) as (keyof typeof ROUTE_TERMS)[]) {
    const terms = ROUTE_TERMS[key][route];
    if (terms && (content === terms.verb || content === terms.routePhrase)) return true;
  }
  return false;
}
