import {isLoosePhraseSeparatorChar} from "./character-classes";
export {isLoosePhraseSeparatorChar,isWhitespaceChar} from "./character-classes";

/** Short lexical keys are pure string facts shared across grammar, site,
 * symptom and suggestion lookups. Avoid normalizing the same token repeatedly
 * in one parse. This bounded string cache never retains a parsed object or
 * changes behavior when custom dictionaries/locale packs are registered. */
const loosePhraseKeys=new Map<string,string>();
const LOOSE_KEY_CACHE_LIMIT=4096;
export function normalizeLoosePhraseKey(value: string, cache = true): string {
  const retain=cache&&value.length<=128;
  if(retain){const cached=loosePhraseKeys.get(value);if(cached!==undefined)return cached;}
  const lowered = value.trim().toLowerCase();
  let normalized = "";
  let pendingSpace = false;

  for (const char of lowered) {
    if (isLoosePhraseSeparatorChar(char)) {
      pendingSpace = normalized.length > 0;
      continue;
    }

    if (pendingSpace) {
      normalized += " ";
      pendingSpace = false;
    }

    normalized += char;
  }

  const result=normalized.trim();
  if(retain){
    if(loosePhraseKeys.size>=LOOSE_KEY_CACHE_LIMIT)loosePhraseKeys.delete(loosePhraseKeys.keys().next().value!);
    loosePhraseKeys.set(value,result);
  }
  return result;
}

/** Single-pass list join with historical comma/conjunction placement.
 * No slice() plus join() array allocation. */
export function joinLocalizedList(parts: readonly string[], conjunction: string): string {
  if (!parts.length) return "";
  if (parts.length === 1) return parts[0];
  let text = parts[0];
  for (let index = 1; index < parts.length - 1; index++) text += ", " + parts[index];
  return text + " " + conjunction + " " + parts[parts.length - 1];
}

export function trimSemanticText(value: string): string {
  return value
    .replace(/^[\s([{]+/u, "")
    .replace(/[\s)\]}.!,;:]+$/u, "")
    .trim();
}
