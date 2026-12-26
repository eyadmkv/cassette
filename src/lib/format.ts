export const formatTime = (ms: number): string => {
  if (!Number.isFinite(ms) || ms <= 0) return "0:00";
  const total = Math.floor(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
};

/** Album release dates are year-, month- or day-precise, so show what exists. */
export const formatRelease = (
  date?: string,
  precision?: "year" | "month" | "day",
): string | undefined => {
  if (!date) return undefined;
  const parts = date.split("-");
  if (precision === "year" || parts.length === 1) return parts[0];
  if (precision === "month" || parts.length === 2) {
    const month = Number(parts[1]);
    if (!Number.isInteger(month) || month < 1 || month > 12) return parts[0];
    return `${MONTHS[month - 1]} ${parts[0]}`;
  }
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return parts[0];
  return parsed.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
};

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export const plural = (count: number, one: string, many = `${one}s`): string =>
  `${count} ${count === 1 ? one : many}`;
