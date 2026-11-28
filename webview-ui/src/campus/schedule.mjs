// Turn a cron expression or short schedule string into a plain-language line.
// Times are labeled ET (America/New_York) unless the source already names a zone.

const ZONE = "ET";

function hourPhrase(hour, minute) {
  const h = ((Number(hour) % 24) + 24) % 24;
  const m = Number(minute) || 0;
  const suffix = h < 12 ? "am" : "pm";
  const hr = h % 12 === 0 ? 12 : h % 12;
  return m ? `${hr}:${String(m).padStart(2, "0")}${suffix}` : `${hr}${suffix}`;
}

function unitPhrase(n, kind) {
  const count = String(n);
  if (kind === "min") return `every ${count} min`;
  if (kind === "hour") return n === 1 || n === "1" ? "hourly" : `every ${count} hours`;
  if (kind === "day") return n === 1 || n === "1" ? "every day" : `every ${count} days`;
  if (kind === "sec") return `every ${count} sec`;
  return `every ${count} ${kind}`;
}

function dowPhrase(field) {
  if (!field || field === "*") return null;
  if (field === "1-5") return "weekdays";
  if (field === "0,6" || field === "6,0" || field === "0-0,6" || field === "6") {
    if (field === "6") return "Saturdays";
    if (field === "0") return "Sundays";
    return "weekends";
  }
  if (field === "0") return "Sundays";
  if (field === "1") return "Mondays";
  if (field === "2") return "Tuesdays";
  if (field === "3") return "Wednesdays";
  if (field === "4") return "Thursdays";
  if (field === "5") return "Fridays";
  return null;
}

function rangeHours(field) {
  const m = String(field).match(/^(\d{1,2})-(\d{1,2})$/);
  if (!m) return null;
  return `${hourPhrase(m[1], 0)} to ${hourPhrase(m[2], 0)}`;
}

function alreadyPhrased(s) {
  return !s.startsWith('@') && /every |daily |hourly |weekly |weekday|weekend|\bam\b|\bpm\b/i.test(s) && !/[*\/]/.test(s);
}

function hasZone(s) {
  return /\b(ET|PT|CT|MT|UTC|GMT|EST|EDT|America\/New_York)\b/i.test(s);
}

/**
 * @param {string} raw
 * @param {string} [zone]
 * @returns {string}
 */
export function formatSchedule(raw, zone = ZONE) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (!trimmed) return "";

  if (alreadyPhrased(trimmed)) {
    return hasZone(trimmed) ? trimmed : `${trimmed}${/\bET\b/.test(trimmed) ? "" : ` ${zone}`}`.trim();
  }

  const every = trimmed.match(/^@every\s+(\d+)\s*(s|m|h|d|sec|secs|seconds?|min|mins|minutes?|hours?|days?)$/i);
  if (every) {
    const n = Number(every[1]);
    const u = every[2].toLowerCase();
    const kind = u.startsWith("s") && !u.startsWith("sec") ? "sec" : u.startsWith("m") ? "min" : u.startsWith("h") ? "hour" : "day";
    return `${unitPhrase(n, kind)} ${zone}`;
  }
  if (/^@hourly$/i.test(trimmed)) return `hourly ${zone}`;
  if (/^@daily$/i.test(trimmed)) return `every day ${zone}`;
  if (/^@weekly$/i.test(trimmed)) return `weekly ${zone}`;

  const stripped = trimmed.replace(/^CRON_TZ=\S+\s+/i, "");
  const parts = stripped.split(" ");
  if (parts.length >= 5) {
    const [min, hour, , , dow] = parts;
    const days = dowPhrase(dow);
    let interval = "";
    let window = "";

    const minStar = min.startsWith("*/") ? Number(min.slice(2)) : null;
    const hourStar = hour.startsWith("*/") ? Number(hour.slice(2)) : null;
    const hoursWindow = rangeHours(hour);

    if (minStar && hoursWindow) {
      interval = unitPhrase(minStar, "min");
      window = hoursWindow;
    } else if (minStar && hour === "*") {
      interval = unitPhrase(minStar, "min");
    } else if (minStar && /^\d+$/.test(hour)) {
      interval = unitPhrase(minStar, "min");
      window = `at ${hourPhrase(hour, 0)}`;
    } else if (hourStar && (min === "0" || min === "00")) {
      interval = unitPhrase(hourStar, "hour");
    } else if (min === "*" && hour === "*") {
      interval = "every minute";
    } else if ((min === "0" || min === "00") && hour === "*") {
      interval = "hourly";
    } else if ((min === "0" || min === "00") && hoursWindow) {
      interval = "hourly";
      window = hoursWindow;
    } else if (/^\d+$/.test(min) && /^\d+$/.test(hour)) {
      interval = `at ${hourPhrase(hour, min)}`;
    } else if (/^\d+$/.test(min) && hoursWindow) {
      interval = Number(min) === 0 ? "hourly" : `at :${String(min).padStart(2, "0")} past the hour`;
      window = hoursWindow;
    }

    if (interval || window || days) {
      // "every 15 min, 8am to 11pm ET" — only comma-join the interval and the window
      const head = [interval, window].filter(Boolean).join(", ");
      return [head, days, zone].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    }
  }

  return trimmed.length > 80 ? trimmed.slice(0, 79) + "…" : trimmed;
}

/**
 * @param {{ name: string, schedule: string, enabled: boolean, nextLabel?: string }} routine
 * @returns {string}
 */
export function routineLine(routine) {
  const bits = [routine.name, routine.schedule, routine.enabled ? "Active" : "Paused"];
  if (routine.nextLabel) bits.push(routine.nextLabel);
  return bits.filter(Boolean).join(" · ");
}
