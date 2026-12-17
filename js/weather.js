// Daily forecast (up to 16 days out) keyed by ISO date, plus small helpers
// to render a short description/icon for a WMO weather code.
const WEATHER_CODES = {
    0: { icon: '☀️', label: 'clear and sunny' },
    1: { icon: '🌤️', label: 'mostly clear' },
    2: { icon: '⛅', label: 'partly cloudy' },
    3: { icon: '☁️', label: 'overcast and mild' },
    45: { icon: '🌫️', label: 'foggy' },
    48: { icon: '🌫️', label: 'foggy' },
    51: { icon: '🌦️', label: 'light drizzle' },
    53: { icon: '🌦️', label: 'drizzly' },
    55: { icon: '🌦️', label: 'steady drizzle' },
    61: { icon: '🌧️', label: 'light rain' },
    63: { icon: '🌧️', label: 'rainy' },
    65: { icon: '🌧️', label: 'heavy rain' },
    71: { icon: '❄️', label: 'light snow' },
    73: { icon: '❄️', label: 'snowy' },
    75: { icon: '❄️', label: 'heavy snow' },
    80: { icon: '🌦️', label: 'rain showers' },
    81: { icon: '🌦️', label: 'rain showers' },
    82: { icon: '🌧️', label: 'heavy showers' },
    56: { icon: '🌧️', label: 'freezing drizzle' },
    57: { icon: '🌧️', label: 'freezing drizzle' },
    66: { icon: '🌧️', label: 'freezing rain' },
    67: { icon: '🌧️', label: 'freezing rain' },
    77: { icon: '❄️', label: 'snow grains' },
    85: { icon: '❄️', label: 'snow showers' },
    86: { icon: '❄️', label: 'heavy snow showers' },
    95: { icon: '⛈️', label: 'stormy' },
    96: { icon: '⛈️', label: 'stormy with hail' },
    99: { icon: '⛈️', label: 'stormy with hail' }
};

// A day's weather code is the worst thing forecast at any hour: a little snow before dawn makes the whole day "snow", even
// when the afternoon high is 53°F. The icon sits next to the high, so a snow code with a high above this (°F, about 5°C)
// is shown as the rain it will be by then. Colder days keep snow.
const SNOW_MAX_HIGH_F = 41;
const SNOW_AS_RAIN = { 71: 61, 73: 63, 75: 65, 77: 51, 85: 80, 86: 82 };
function effectiveWeatherCode(code, highF) {
    if (SNOW_AS_RAIN[code] !== undefined && typeof highF === 'number' && highF > SNOW_MAX_HIGH_F) return SNOW_AS_RAIN[code];
    return code;
}

function weatherInfo(code, highF) {
    return WEATHER_CODES[effectiveWeatherCode(code, highF)] || { icon: '🌡️', label: 'unknown conditions' };
}

// ---- Temperature units ----
// Forecasts are stored in °F and converted when shown. "Automatic" picks °F in
// the few countries that use it and °C everywhere else, based on the location;
// the Settings page can override it.
const FAHRENHEIT_COUNTRIES = new Set([
    'US', 'PR', 'GU', 'VI', 'AS', 'MP', 'UM',   // United States and its territories
    'BS', 'BZ', 'KY', 'PW', 'LR', 'MH', 'FM'    // Bahamas, Belize, Cayman Is., Palau, Liberia, Marshall Is., Micronesia
]);

// Older saved locations have no country; fall back to the device's language region.
function countryOfLocation(location) {
    if (location && location.country) return String(location.country).toUpperCase();
    try { return (new Intl.Locale(navigator.language).region || '').toUpperCase(); } catch { return ''; }
}

function usesFahrenheit(location) {
    const country = countryOfLocation(location);
    return country ? FAHRENHEIT_COUNTRIES.has(country) : true;   // unknown: °F
}

// 'F' or 'C' — the user's choice, or automatic from the location.
function currentTempUnit() {
    const choice = Store.getPrefs().tempUnit;
    if (choice === 'F' || choice === 'C') return choice;
    return usesFahrenheit(Location.get()) ? 'F' : 'C';
}

// Forecast temperatures are stored in °F; this shows them in the chosen unit.
function formatTemp(valueF, withUnit = false) {
    const unit = currentTempUnit();
    const value = unit === 'C' ? Math.round((valueF - 32) * 5 / 9) : Math.round(valueF);
    return `${value}°${withUnit ? unit : ''}`;
}

const Weather = {
    // How the most recent request went: 'idle' (none yet) | 'loading' | 'ok' | 'failed'.
    // The calendar uses it to tell "still loading" and "couldn't load" apart from days the
    // forecast simply doesn't cover (js/weather-status.js). Changes are announced with a
    // 'weather-status' event so the calendar can redraw.
    status: 'idle',

    _setStatus(status) {
        this.status = status;
        document.dispatchEvent(new Event('weather-status'));
    },

    getForecastMap(location) {
        const loc = location || Location.get();
        return Store.getCache(`weather_${loc.lat}_${loc.lon}`) || {};
    },

    // When the saved forecast was last fetched (ms), or null if unknown.
    getFetchedAt(location) {
        const loc = location || Location.get();
        const meta = Store.getCache(`weather_meta_${loc.lat}_${loc.lon}`);
        return meta && Number.isFinite(meta.fetchedAt) ? meta.fetchedAt : null;
    },

    async refresh(location) {
        this._setStatus('loading');
        try {
            const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${location.lat}&longitude=${location.lon}&daily=temperature_2m_max,temperature_2m_min,weathercode&temperature_unit=fahrenheit&timezone=auto&forecast_days=16`);
            if (!res.ok) throw new Error(`Weather request failed (${res.status})`);
            const data = await res.json();
            if (!data || !data.daily || !Array.isArray(data.daily.time)) throw new Error('Weather response was not what was expected');

            if (data.timezone && data.timezone !== location.tzid) {
                Store.saveLocation({ ...location, tzid: data.timezone });
            }

            const map = {};
            data.daily.time.forEach((dateStr, i) => {
                const hi = data.daily.temperature_2m_max[i], lo = data.daily.temperature_2m_min[i];
                // The last forecast days can come back empty (null). A missing temperature is a missing day, never "0°".
                if (typeof hi !== 'number' || typeof lo !== 'number' || !Number.isFinite(hi) || !Number.isFinite(lo)) return;
                map[dateStr] = { high: Math.round(hi), low: Math.round(lo), code: data.daily.weathercode[i] };
            });

            Store.saveCache(`weather_${location.lat}_${location.lon}`, map);
            Store.saveCache(`weather_meta_${location.lat}_${location.lon}`, { fetchedAt: Date.now() });
            this._setStatus('ok');
            return map;
        } catch (err) {
            console.warn('Weather could not be loaded:', err && err.message);
            this._setStatus('failed');
            return this.getForecastMap(location);       // whatever was saved before, if anything
        }
    }
};
