/** Shared civil clock representation, independent of dates and time zones. */

/** Simple zero-padding helper for numeric components. */
export function pad(value: number, length = 2): string {
  const absolute = Math.abs(value);
  let output = absolute.toString();
  while (output.length < length) {
    output = `0${output}`;
  }
  return value < 0 ? `-${output}` : output;
}

/**
 * Normalizes HH:mm or HH:mm:ss clocks into a consistent HH:mm:ss string.
 */
export function normalizeClock(clock: string): string {
  const parts = clock.split(":");
  if (parts.length < 2 || parts.length > 3) {
    throw new Error(`Invalid clock value: ${clock}`);
  }
  const [hourPart, minutePart, secondPart] = [parts[0], parts[1], parts[2] ?? "00"];
  const hour = Number(hourPart);
  const minute = Number(minutePart);
  const second = Number(secondPart);
  if (
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    Number.isNaN(second) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second >= 60
  ) {
    throw new Error(`Invalid clock value: ${clock}`);
  }
  const point = secondPart.indexOf(".");
  const fraction = point >= 0 ? secondPart.slice(point).replace(/\.?0+$/u, "") : "";
  return `${pad(hour)}:${pad(minute)}:${pad(Math.floor(second))}${fraction}`;
}

export interface ClockParts {
  hour: number;
  minute: number;
  second: number;
  milliseconds: number;
}

/** Decode a clock once for reuse by the existing civil-date constructor. */
export function parseClockParts(clock: string): ClockParts {
  const parts = clock.split(":");
  const secondText = parts[2] ?? "0";
  const point = secondText.indexOf(".");
  // Read digits directly: floating subtraction can turn .123 into .122999.
  // Truncation keeps .9996 within its authored second and calendar date.
  return {
    hour: Number(parts[0] ?? 0),
    minute: Number(parts[1] ?? 0),
    second: Number(point < 0 ? secondText : secondText.slice(0, point)),
    milliseconds: point < 0 ? 0 : Number((secondText.slice(point + 1, point + 4) + "00").slice(0, 3)),
  };
}
