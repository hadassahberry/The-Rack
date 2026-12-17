// Remembers small interface choices on this device, per account (Closet filters and sort, Planner view, which sections
// were open). Nothing here is synced or sent anywhere. A choice that can't be read or written is simply not remembered.
const UIMemory = {
    _key() { return 'rack_ui_' + ((typeof Store !== 'undefined' && Store.getUid && Store.getUid()) || 'guest'); },
    _read() { try { return JSON.parse(localStorage.getItem(this._key())) || {}; } catch (e) { return {}; } },
    get(name, fallback) { const all = this._read(); return Object.prototype.hasOwnProperty.call(all, name) ? all[name] : fallback; },
    set(name, value) { try { const all = this._read(); all[name] = value; localStorage.setItem(this._key(), JSON.stringify(all)); } catch (e) { /* storage off */ } }
};
if (typeof module !== 'undefined') module.exports = { UIMemory };
