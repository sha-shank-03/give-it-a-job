// Turns records into sentences that read well and sound right when spoken.

/** "GBP 1,476.20" is hard to listen to. This says "1,476.20 British pounds". */
export function spoken(amount: string, currency: string): string {
  const number = amount.replace(/,/g, "").trim();
  if (!/^-?\d+(\.\d+)?$/.test(number)) return "an unclear amount";
  if (!/^[A-Z]{3}$/.test(currency)) return `${number} (currency unclear)`;
  // Intl takes decimal text as it is, so nothing is rounded through a float.
  return new Intl.NumberFormat("en", { style: "currency", currency, currencyDisplay: "name", trailingZeroDisplay: "stripIfInteger" } as Intl.NumberFormatOptions).format(number as `${number}`);
}

/**
 * Names, invoice numbers and customers' words come from documents that strangers send. They are kept short and plain,
 * so they can't carry hidden characters, links or formatting into the assistant's conversation.
 */
export function plainText(value: unknown, most = 60): string {
  const text = String(value ?? "").normalize("NFC").replace(/[\p{C}\p{Zl}\p{Zp}]/gu, " ").replace(/https?:\/\/\S+/gi, "(link)").replace(/[<>{}[\]`|*#\\]/g, " ").replace(/\s+/g, " ").trim();
  const letters = [...text];
  return letters.length > most ? `${letters.slice(0, most - 3).join("").trimEnd()}...` : text;
}

export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const list = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

const DAY = 86_400_000;
const isDate = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date));
/** Whole days from one date to another, or null if either isn't a date. */
export const daysUntil = (date: string, today: string): number | null => (isDate(date) && isDate(today) ? Math.round((Date.parse(date) - Date.parse(today)) / DAY) : null);
export function dayName(date: string, today: string): string {
  const days = daysUntil(date, today);
  if (days === null) return "an unclear date";
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC", ...(date.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }) }).format(Date.parse(date));
}
