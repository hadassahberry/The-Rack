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
    { swatch: 'key-trip', text: '✈ A day of a trip: the weather shown is the destination’s.' },
    { swatch: 'key-worn', text: '✓ An outfit you marked as worn. A day with only plans has no checkmark.' }
];

// "4:01 PM" as the person wants to read it ("16:01" for 24-hour).
function formatClockText(text, timeFormat) {
    const m = /^(\d{1,2}):(\d{2}) (AM|PM)$/.exec(String(text || ''));
    if (!m || timeFormat !== '24') return text;
    const h = (parseInt(m[1], 10) % 12) + (m[3] === 'PM' ? 12 : 0);
    return String(h).padStart(2, '0') + ':' + m[2];
}

// A day's Jewish-calendar data as the Settings let it show: candle-lighting, minor holidays and fasts, the weekly portion.
// Returns a copy; the cached data itself is never changed.
function filterHolidayInfo(info, prefs) {
    if (!info) return info;
    const p = prefs || {};
    const out = { ...info };
    if (p.hebrewCandle === false) out.candleLighting = null;
    else if (out.candleLighting) out.candleLighting = formatClockText(out.candleLighting, p.timeFormat);
    if (p.hebrewMinor === false) out.holidays = (info.holidays || []).filter(h => !['minor', 'fast', 'modern'].includes(h.subcat));
    if (p.hebrewParsha !== true) delete out.parsha;
    return out;
}

if (typeof module !== 'undefined') module.exports = { hebrewDateText, explainHoliday, HOLIDAY_EXPLAINERS, CALENDAR_KEY_ROWS, formatClockText, filterHolidayInfo };
