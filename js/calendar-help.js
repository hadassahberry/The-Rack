// Small helps for the calendar: the optional Hebrew date, a one-line explanation of a holiday, and the key to the calendar's colors and marks.
// Pure (no page, no network): tests/calendar-help.test.js.

// Hebrew month names as Hebcal (the source of the holiday names) spells them.
const HEBREW_MONTH_SPELLING = { Tishri: 'Tishrei', Heshvan: 'Cheshvan', Shevat: 'Sh’vat', Iyar: 'Iyyar', Tamuz: 'Tamuz' };

// "7 Tevet 5787" for a date (built into the browser; '' if it can't be worked out).
function hebrewDateText(date, { withYear = false } = {}) {
    try {
        const parts = new Intl.DateTimeFormat('en-u-ca-hebrew', { day: 'numeric', month: 'long', year: 'numeric' }).formatToParts(date);
        const get = (t) => (parts.find(p => p.type === t) || {}).value || '';
        const month = get('month');
        if (!get('day') || !month) return '';
        const name = HEBREW_MONTH_SPELLING[month] || month;
        return `${get('day')} ${name}${withYear ? ' ' + get('year') : ''}`;
    } catch (e) { return ''; }
}

// What a holiday is, in a sentence: matched by the start of its name, so "Chanukah: 3 Candles" and "Rosh Hashana I" both work.
const HOLIDAY_EXPLAINERS = [
    ['shabbos', 'The weekly day of rest, from Friday evening to Saturday night.'],
    ['chanukah', 'An eight-day festival of lights remembering the rededication of the Temple. One more candle is lit each night.'],
    ['rosh hashana', 'The Jewish New Year, a two-day holiday of prayer, shofar and festive meals.'],
    ['yom kippur', 'The Day of Atonement: a fast of about 25 hours spent mostly in prayer.'],
    ['sukkot', 'A week-long harvest festival spent eating in a sukkah, a temporary hut.'],
    ['shmini atzeret', 'The day after Sukkot ends, a holiday of its own with prayers for rain.'],
    ['simchat torah', 'Celebrates finishing and restarting the yearly reading of the Torah, with singing and dancing.'],
    ['pesach', 'Passover, remembering the Exodus from Egypt. Matzah replaces bread for the week.'],
    ['shavuot', 'Marks the giving of the Torah. Many stay up to study and eat dairy foods.'],
    ['purim', 'Celebrates the story of Esther: reading the Megillah, costumes, gifts of food and charity.'],
    ['tu bishvat', 'The New Year of the Trees, marked by eating fruit.'],
    ['lag baomer', 'A day of celebration between Pesach and Shavuot, often with bonfires and outings.'],
    ['tisha b', 'A fast day mourning the destruction of the Temples.'],
    ['rosh chodesh', 'The start of a new Hebrew month.'],
    ['chag habanot', 'A women’s holiday near the end of Chanukah, mainly kept in Sephardic communities.'],
    ['christmas', 'The Christian celebration of the birth of Jesus.'],
    ['easter', 'The Christian celebration of the resurrection of Jesus.'],
    ['good friday', 'The Christian remembrance of the crucifixion, two days before Easter.'],
    ['ash wednesday', 'The first day of Lent in many Christian churches.'],
    ['advent', 'The weeks of preparation before Christmas.'],
    ['eid al-fitr', 'The Islamic festival that ends the month of Ramadan.'],
    ['eid al-adha', 'The Islamic “festival of sacrifice”, at the end of the Hajj pilgrimage.'],
    ['ramadan', 'The Islamic holy month of daytime fasting.']
];
function explainHoliday(name) {
    const n = String(name || '').toLowerCase().replace(/[’']/g, '').replace(/\s+/g, ' ').trim();
    const hit = HOLIDAY_EXPLAINERS.find(([key]) => n.startsWith(key.replace(/[’']/g, '')) || n.startsWith('erev ' + key.replace(/[’']/g, '')));
    return hit ? hit[1] : '';
}

// The key to what the calendar's colors and marks mean. swatch: the class that draws the sample.
const CALENDAR_KEY_ROWS = [
    { swatch: 'key-today', text: 'Today: a dark stripe along the top of the day.' },
    { swatch: 'key-selected', text: 'The day you have open: an outline around it.' },
    { swatch: 'key-holiday', text: 'Jewish holiday or Shabbos: a lavender day with its name.' },
    { swatch: 'key-public', text: 'Public holiday (if switched on in Settings): a green day.' },
    { swatch: 'key-note', text: 'Christian and Islamic holidays: colored text on the day, in Settings → Calendars.' },
    { swatch: 'key-weather', text: 'Weather icon and the day’s high, in your chosen unit (°F or °C).' },
    { swatch: 'key-candle', text: '🕯 Candle-lighting time.' },
    { swatch: 'key-trip', text: 'A day of a trip: the weather shown is the destination’s.' },
    { swatch: 'key-worn', text: '✓ An outfit you marked as worn. A day with only plans has no checkmark.' }
];

// What the device's language and region use: true for a 24-hour clock. (hourCycle h23/h24 is 24-hour.)
function deviceUses24Hour(locale) {
    try {
        const o = new Intl.DateTimeFormat(locale || undefined, { hour: 'numeric' }).resolvedOptions();
        return o.hourCycle ? (o.hourCycle === 'h23' || o.hourCycle === 'h24') : o.hour12 === false;
    } catch (e) { return false; }
}

// 'sun' or 'mon' for the device's region: Sunday in the Americas, Japan, Israel and a few more; Monday in most of Europe. A week
// that starts on another day (Saturday) uses the nearest of the two the app offers.
const SUNDAY_WEEK_REGIONS = new Set(['US', 'CA', 'MX', 'BR', 'JP', 'IL', 'IN', 'PH', 'ZA', 'KR', 'TW', 'HK', 'SA', 'AE', 'EG', 'CO', 'VE', 'PE', 'AR', 'CL', 'PR', 'DO', 'GT', 'SV', 'HN', 'NI', 'PA', 'EC', 'BO', 'PY', 'ZW', 'KE', 'NP', 'TH', 'ID']);
function deviceWeekStart(locale) {
    try {
        const loc = new Intl.Locale(locale || (typeof navigator !== 'undefined' ? navigator.language : 'en-US'));
        const info = typeof loc.getWeekInfo === 'function' ? loc.getWeekInfo() : loc.weekInfo;
        if (info && info.firstDay) return info.firstDay === 7 || info.firstDay === 6 ? 'sun' : 'mon';     // 1 = Monday … 7 = Sunday
        return !loc.region || SUNDAY_WEEK_REGIONS.has(loc.region.toUpperCase()) ? 'sun' : 'mon';
    } catch (e) { return 'sun'; }
}

// The saved choice made concrete: 'auto' becomes what the device uses, and a saved choice is kept as it is.
function resolveTimeFormat(choice, locale) { return choice === '12' || choice === '24' ? choice : (deviceUses24Hour(locale) ? '24' : '12'); }
function resolveWeekStart(choice) { return choice === 'sun' || choice === 'mon' ? choice : deviceWeekStart(); }

// "4:01 PM" as the person wants to read it ("16:01" for 24-hour).
function formatClockText(text, timeFormat) {
    const m = /^(\d{1,2}):(\d{2}) (AM|PM)$/.exec(String(text || ''));
    if (!m || resolveTimeFormat(timeFormat) !== '24') return text;
    const h = (parseInt(m[1], 10) % 12) + (m[3] === 'PM' ? 12 : 0);
    return String(h).padStart(2, '0') + ':' + m[2];
}

// The Jewish-calendar settings are five separate switches: the major holidays, candle-lighting, minor holidays and fasts, the
// weekly Torah reading and the Hebrew date. There is no master switch. Older accounts saved ONE master switch
// (hebrewCalendarEnabled) that turned all of them off together, so until a person touches one of the five (which saves
// hebrewSplit) the old master still decides: master off = all five off, exactly as they had it.
// Returns what each one currently is, and whether any Jewish-calendar data is needed at all (dataOn: holidays, candle times or
// the Torah reading; the Hebrew date alone is worked out on the device and needs no data).
function hebrewParts(prefs) {
    const p = prefs || {};
    if (p.hebrewSplit === true) {
        const o = { holidays: p.hebrewHolidays !== false, candle: p.hebrewCandle !== false, minor: p.hebrewMinor !== false, parsha: p.hebrewParsha === true, date: p.showHebrewDate === true };
        return { ...o, dataOn: o.holidays || o.candle || o.minor || o.parsha };
    }
    const master = p.hebrewCalendarEnabled !== false;
    return {
        holidays: master, candle: master && p.hebrewCandle !== false, minor: master && p.hebrewMinor !== false,
        parsha: master && p.hebrewParsha === true, date: master && p.showHebrewDate === true, dataOn: master
    };
}

// What to save when one of the five changes: all five as they will be (so none of them is left to an old master switch), the
// marker that the master is retired, and hebrewCalendarEnabled kept in step (it still tells the rest of the app whether to
// fetch and show the Jewish data).
function hebrewPatch(prefs, changes) {
    const next = { ...hebrewParts(prefs), ...changes };
    return {
        hebrewHolidays: next.holidays, hebrewCandle: next.candle, hebrewMinor: next.minor, hebrewParsha: next.parsha, showHebrewDate: next.date,
        hebrewSplit: true, hebrewCalendarEnabled: next.holidays || next.candle || next.minor || next.parsha
    };
}

// A day's Jewish-calendar data as the Settings let it show: candle-lighting, minor holidays and fasts, the weekly portion.
// Returns a copy; the cached data itself is never changed.
function filterHolidayInfo(info, prefs) {
    if (!info) return info;
    const p = prefs || {};
    const out = { ...info };
    if (p.hebrewCandle === false) out.candleLighting = null;
    else if (out.candleLighting) out.candleLighting = formatClockText(out.candleLighting, p.timeFormat);
    if (p.hebrewMinor === false || p.hebrewHolidays === false) {
        const isMinor = (h) => ['minor', 'fast', 'modern'].includes(h.subcat);
        out.holidays = (info.holidays || []).filter(h => isMinor(h) ? p.hebrewMinor !== false : p.hebrewHolidays !== false);
    }
    if (p.hebrewParsha !== true) delete out.parsha;
    return out;
}

if (typeof module !== 'undefined') module.exports = { deviceUses24Hour, deviceWeekStart, resolveTimeFormat, resolveWeekStart, hebrewDateText, explainHoliday, HOLIDAY_EXPLAINERS, CALENDAR_KEY_ROWS, formatClockText, filterHolidayInfo, hebrewParts, hebrewPatch };
