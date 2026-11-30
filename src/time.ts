const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

function daysBetween(ts: number, now: number) {
  const a = new Date(ts * 1000);
  const b = new Date(now);
  const startA = new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime();
  const startB = new Date(b.getFullYear(), b.getMonth(), b.getDate()).getTime();
  return Math.round((startB - startA) / 86400000);
}

function unit(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** Chip label: Now, 12 Minutes, 5 Hours, Yesterday, Sunday, 3 Weeks, 5 Months */
export function shortAge(ts: number | null, now = Date.now()): string {
  if (!ts) return "";
  const diff = now / 1000 - ts;
  if (diff < 90) return "Now";
  const mins = Math.floor(diff / 60);
  if (mins < 60) return unit(mins, "Minute");
  const hours = Math.floor(mins / 60);
  if (hours < 12) return unit(hours, "Hour");
  const days = daysBetween(ts, now);
  if (days <= 0) return unit(hours, "Hour");
  if (days === 1) return "Yesterday";
  if (days < 7) return WEEKDAYS[new Date(ts * 1000).getDay()];
  const weeks = Math.floor(days / 7);
  if (weeks <= 8) return unit(weeks, "Week");
  const months = Math.floor(days / 30);
  if (months < 12) return unit(months, "Month");
  return unit(Math.floor(days / 365), "Year");
}

/** Sentence label: "2 hours ago", "yesterday", "last Sunday", "8 weeks ago" */
export function longAge(ts: number | null, now = Date.now()): string {
  if (!ts) return "";
  const diff = now / 1000 - ts;
  if (diff < 90) return "just now";
  const mins = Math.floor(diff / 60);
  if (mins < 60) return `${mins} ${mins === 1 ? "minute" : "minutes"} ago`;
  const hours = Math.floor(mins / 60);
  const days = daysBetween(ts, now);
  if (days <= 0) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  if (days === 1) return "yesterday";
  if (days < 7) return `last ${WEEKDAYS[new Date(ts * 1000).getDay()]}`;
  const weeks = Math.floor(days / 7);
  if (weeks === 1) return "last week";
  if (weeks <= 8) return `${weeks} weeks ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} ${months === 1 ? "month" : "months"} ago`;
  const years = Math.floor(days / 365);
  return `${years} ${years === 1 ? "year" : "years"} ago`;
}
