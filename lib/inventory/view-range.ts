import { addDays, validDate } from "./gantt";
import { shiftMonth } from "./calendar";

const months = { quarter: 3, half: 6, year: 12 } as const;
export const inventoryPresets = Object.entries(months).map(([key, n]) => ({ key, label: `${n}ヶ月` }));
export function inventoryRange(params: { start?: string; end?: string; period?: string }, today: string) {
  const start =
    validDate(params.start) && params.start >= "2000-01-01" && params.start <= "2100-01-01"
      ? params.start
      : today;
  const period =
    params.period && Object.hasOwn(months, params.period)
      ? (params.period as keyof typeof months)
      : "quarter";
  const customEnd = validDate(params.end) ? params.end : undefined;
  const end = customEnd ?? addDays(shiftMonth(start, months[period]), -1);
  const count = Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1;
  if (count < 1 || count > 366) return null;
  const history = shiftMonth(start, -1);
  const previous = Math.round((Date.parse(start) - Date.parse(history)) / 86400000);
  const dates = Array.from({ length: previous + count }, (_, i) => addDays(history, i));
  return { start, end, period, dates, customEnd };
}
