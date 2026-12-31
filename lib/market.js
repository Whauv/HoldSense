// Market hours and session checks in Indian time (IST).

const IST = "Asia/Kolkata";

function istParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: IST, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return {
    dateKey: `${get("year")}-${get("month")}-${get("day")}`,
    weekday: get("weekday"),
    minutes: parseInt(get("hour"), 10) * 60 + parseInt(get("minute"), 10),
  };
}

export function marketStatus(now = new Date()) {
  const { weekday, minutes } = istParts(now);
  if (weekday === "Sat" || weekday === "Sun") return "closed (weekend)";
  if (minutes >= 9 * 60 + 15 && minutes <= 15 * 60 + 30) return "open";
  return "closed";
}

// Date key (YYYY-MM-DD in IST) of a timestamp in ms.
export function istDateKey(ms) {
  return istParts(new Date(ms)).dateKey;
}
