import {SHORT_DECIMAL} from "../unicode-patterns";
import {LexKind,type LexToken} from "./token-types";
import terms from "../hpsg/lexical-classes.json";
export const ANTE_MERIDIEM_TOKENS=new Set<string>(terms.anteMeridiemTokens);
export const POST_MERIDIEM_TOKENS=new Set<string>(terms.postMeridiemTokens);
export const MERIDIEM_TOKENS=new Set<string>(terms.meridiemTokens);
const normalizedTokenLowerCache=new WeakMap<LexToken,string>();
export function normalizeTokenLower(token: LexToken): string {
  const cached = normalizedTokenLowerCache.get(token);
  if (cached !== undefined) return cached;
  const lower = (token.canonical ?? token.lower).replace(/[{};]/g, "");
  let start = 0, end = lower.length;
  while (lower.charCodeAt(start) === 46) start++;
  while (end > start && lower.charCodeAt(end - 1) === 46) end--;
  const normalized = start === 0 && end === lower.length ? lower : lower.slice(start, end);
  normalizedTokenLowerCache.set(token, normalized);
  return normalized;
}

/** A bare quantity can read as this hour ONLY when an authentic clock
 * unit is selected. Its scalar is not an independent point schedule. */
export function wholeHourOperand(token:LexToken):string|undefined{
 const h=token.value;
 return token.kind===LexKind.Number&&h!==undefined&&Number.isInteger(h)&&h>=0&&h<=23&&
   SHORT_DECIMAL.test(normalizeTokenLower(token))?pad2(h)+":00:00":undefined;
}
export function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

export interface ClockReading<T extends LexToken> {
  value: string;
  tokens: T[];
  secondsSpecified: boolean;
  explicitMeridiem?: true;
}

const clockFields=/^([0-9]{1,2})[:.]([0-9]{2})(?::([0-9]{2}(?:\.[0-9]+)?))?$/;
/** Physical extent for a colon-delimited number at a registered script
 * boundary. Its actual numeric clock reading is resolved only below. */
export function isColonClockSurface(text:string){return text.indexOf(":")>=0&&clockFields.test(text[0]==="@"?text.slice(1):text);}
export function parseClockToken<T extends LexToken>(
  token: T | undefined,
  meridiemToken?: T | undefined
): ClockReading<T> | undefined {
  if (!token) {
    return undefined;
  }
  let lower = normalizeTokenLower(token);
  if (lower.startsWith("@")) {
    lower = lower.slice(1);
  }
  if (token.derived && token.sourceText?.includes("/") && /^[0-9]+(?:\.[0-9]+)?$/.test(lower)) {
    return undefined;
  }
  const meridiem = meridiemToken ? normalizeTokenLower(meridiemToken) : undefined;
  let hour: number;
  let minute = 0, second = "00";
  // Compact meridiem recognition belongs to the registered lexer provider.
  // This reader converts only the provider's canonical clock representation.
  const compactMeridiem = token.canonical
    ? lower.match(/^([0-9]{1,2})(?:[:.]([0-9]{2})(?::([0-9]{2}(?:\.[0-9]+)?))?)?\s*(am|pm)$/) : undefined;
  if (compactMeridiem) {
    hour = parseInt(compactMeridiem[1], 10);
    minute = compactMeridiem[2] === undefined ? 0 : parseInt(compactMeridiem[2], 10);
    second = compactMeridiem[3] ?? "00";
    if (hour < 1 || hour > 12 || minute > 59 ||
        compactMeridiem[3] !== undefined && Number(second) >= 60) {
      return undefined;
    }
    if (POST_MERIDIEM_TOKENS.has(compactMeridiem[4]) && hour !== 12) {
      hour += 12;
    }
    if (ANTE_MERIDIEM_TOKENS.has(compactMeridiem[4]) && hour === 12) {
      hour = 0;
    }
    return {
      value: `${pad2(hour)}:${pad2(minute)}:${second}`,
      tokens: [token],
      secondsSpecified: compactMeridiem[3] !== undefined, explicitMeridiem: true
    };
  }
  const clock = lower.match(clockFields);
  if (clock) {
    hour = parseInt(clock[1], 10);
    minute = parseInt(clock[2], 10);
    if (clock[3] !== undefined) {
      second = clock[3];
      if (Number(second) >= 60) return undefined;
    }
  } else if (/^[0-9]{1,2}$/.test(lower) && meridiem && MERIDIEM_TOKENS.has(meridiem)) {
    hour = parseInt(lower, 10);
  } else {
    return undefined;
  }
  if (!Number.isFinite(hour) || !Number.isFinite(minute) || minute < 0 || minute > 59) {
    return undefined;
  }
  if (meridiem && MERIDIEM_TOKENS.has(meridiem)) {
    if (hour < 1 || hour > 12) {
      return undefined;
    }
    if (POST_MERIDIEM_TOKENS.has(meridiem) && hour !== 12) {
      hour += 12;
    }
    if (ANTE_MERIDIEM_TOKENS.has(meridiem) && hour === 12) {
      hour = 0;
    }
    return {
      value: `${pad2(hour)}:${pad2(minute)}:${second}`,
      tokens: [token, meridiemToken as T], explicitMeridiem: true,
      secondsSpecified: clock?.[3] !== undefined
    };
  }
  if (hour < 0 || hour > 23) {
    return undefined;
  }
  return {
    value: `${pad2(hour)}:${pad2(minute)}:${second}`,
    tokens: [token],
    secondsSpecified: clock?.[3] !== undefined
  };
}

