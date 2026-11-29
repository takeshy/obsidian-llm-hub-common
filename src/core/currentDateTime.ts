/**
 * The current local date and time as a system prompt section, so chat models
 * can answer "what day is it?" and resolve relative dates ("today",
 * "yesterday") correctly. It is meant for the model, so the wording is always
 * English regardless of the UI language. Build it per request rather than
 * once per conversation, so a chat that crosses midnight stays correct.
 */
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** `2026-11-29 (Sunday) 09:40 (UTC+09:00)` in the device's local time zone. */
export function formatCurrentDateTime(now: Date = new Date()): string {
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  // getTimezoneOffset is minutes *behind* UTC, so its sign is inverted.
  const offsetMinutes = -now.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const absolute = Math.abs(offsetMinutes);
  const offset = `UTC${sign}${pad(Math.floor(absolute / 60))}:${pad(absolute % 60)}`;
  return `${date} (${WEEKDAYS[now.getDay()]}) ${time} (${offset})`;
}

/** The section appended at the very end of a chat system prompt. */
export function buildCurrentDateTimeSystemPrompt(now: Date = new Date()): string {
  return `\n\n## Current date and time\n${formatCurrentDateTime(now)}`;
}
