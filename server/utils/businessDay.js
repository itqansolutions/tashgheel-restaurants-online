// The branch's calendar day, resolved from the branch's own timezone.
//
// The old code took the local date string and re-read it as UTC midnight
// (`new Date(todayStr + 'T00:00:00Z')`), which is wrong by the UTC offset: in Cairo
// (UTC+2) "today" started at 02:00 local, so every sale rung between midnight and
// 02:00 was reported under the previous day. Here the local wall clock is turned
// into the instant that day really starts.

const DEFAULT_TIMEZONE = 'Africa/Cairo';

function branchTimeZone(branch) {
    const tz = branch && branch.settings && branch.settings.timezone;
    return (typeof tz === 'string' && tz.trim()) ? tz.trim() : DEFAULT_TIMEZONE;
}

// 'YYYY-MM-DD' for that instant, read on the branch's clock.
function localDateKey(date, timeZone) {
    const d = date instanceof Date ? date : new Date(date);
    if (isNaN(d.getTime())) return '';
    try {
        return d.toLocaleDateString('en-CA', { timeZone: timeZone || DEFAULT_TIMEZONE });
    } catch (e) {
        return d.toLocaleDateString('en-CA', { timeZone: DEFAULT_TIMEZONE });
    }
}

// The instant local 00:00 of `dateKey` happens, as a UTC Date.
function localDayStart(dateKey, timeZone) {
    const tz = timeZone || DEFAULT_TIMEZONE;
    const [year, month, day] = String(dateKey).split('-').map(Number);
    const wall = Date.UTC(year, month - 1, day, 0, 0, 0, 0);
    let instant = wall;
    for (let attempt = 0; attempt < 4; attempt++) {
        const parts = new Intl.DateTimeFormat('en-US', {
            timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
        }).formatToParts(new Date(instant));
        const get = key => Number(parts.find(p => p.type === key).value);
        const rendered = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
        const delta = wall - rendered;
        instant += delta;
        if (!delta) break;
    }
    return new Date(instant);
}

// Local midnight of the day `date` falls on, on the branch's clock.
function localDayStartFor(date, timeZone) {
    return localDayStart(localDateKey(date, timeZone), timeZone);
}

module.exports = { DEFAULT_TIMEZONE, branchTimeZone, localDateKey, localDayStart, localDayStartFor };
