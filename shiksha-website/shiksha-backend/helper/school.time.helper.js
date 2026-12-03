const DEFAULT_TZ = "Asia/Kolkata";

function localParts(instant, timeZone = DEFAULT_TZ) {
	const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit",
		hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(instant).map((x) => [x.type, x.value]));
	return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

// Two passes, so the offset is correct on both sides of a DST change.
function zonedToUtc(date, hhmm, timeZone = DEFAULT_TZ) {
	const guess = new Date(`${date}T${hhmm}:00Z`);
	const offset = (d) => { const l = localParts(d, timeZone); return new Date(`${l.date}T${l.time}:00Z`) - d; };
	return new Date(guess - offset(new Date(guess - offset(guess))));
}

const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

module.exports = { localParts, zonedToUtc, addDays };
