// The getting-started help, written ONCE. The welcome card (short: just the three steps), the
// "How to use The Rack" window (the steps plus a few plain explanations) and the page tours all read
// from here, so there is never a second copy that could say something different.

const HELP_CONTENT = {
    welcomeTitle: 'Welcome to The Rack',
    helpTitle: 'How to use The Rack',
    steps: [
        'Add clothes to your closet.',
        'Choose a day to plan an outfit.',
        'Mark outfits as worn to track what you wear.'
    ],
    // `link`: whether "Add from a link" exists yet (it only appears once its server is set up).
    details: (link = false) => [
        { heading: 'Add clothes', text: `Press Add clothes to upload a photo${link ? ', take one or add a store product page' : ' or take one'}. Check its name, kind, season and occasion. “Needs tagging” pieces are waiting for that check.` },
        { heading: 'Plan an outfit', text: 'Open a day in the Planner, then pick pieces or use a saved outfit. A day can hold several outfits. Help me choose suggests from your own closet.' },
        { heading: 'Mark it as worn', text: 'Planning an outfit does not record that you wore it. Open today or a past day in the Planner and press Mark as worn on an outfit that has pieces. Worn outfits feed Wear stats.' },
        { heading: 'See what you wear', text: 'Wear stats shows total wears, most-worn pieces and pieces not worn lately. Unmarked past plans are listed so you can mark them.' },
        { heading: 'Need this again?', text: 'Press the Help button at the top of any page, or find it in Settings.' }
    ]
};

// More topics, each folded away under "More help" so the quick guide above stays short. Only shown in the full window.
HELP_CONTENT.topics = [
    { heading: 'Saved outfits', text: 'Closet → New outfit: tap pieces, name it, save. Tap a saved outfit to rename, plan, change or delete it.' },
    { heading: 'Trips and packing', text: 'Add a trip, plan its days, and the packing list fills itself. Add extras, tick things off, print or share.' },
    { heading: 'Settings: location, weather, calendars', text: 'Set your city once; it drives weather, candle times and holidays. Turn on only the calendars you want.' },
    { heading: 'Photo tips', text: 'Plain background, good light, whole piece in frame. Backgrounds are not removed. Drag and zoom the photo in the piece’s window. Photos are never sent to a picture service.' },
    { heading: 'Repeat warnings', text: 'The Planner warns when you plan a piece worn recently. Settings sets how many days back it looks and which kinds count.' },
    { heading: 'Deleting and backups', text: 'Deleting a piece removes it from plans and saved outfits; Undo appears for a few seconds. Settings → Your data exports, imports or clears.' }
];

// Draws the help into `container`. full: false = just the three steps (the welcome card);
// true = the steps and the explanations. Built with text nodes, never HTML strings.
function renderGettingStarted(container, { full = false, link = false } = {}) {
    container.textContent = '';
    const list = document.createElement('ol');
    list.className = 'help-steps';
    HELP_CONTENT.steps.forEach(text => {
        const li = document.createElement('li');
        li.textContent = text;
        list.appendChild(li);
    });
    container.appendChild(list);
    if (!full) return;
    const search = document.createElement('input');
    search.type = 'search'; search.className = 'help-search'; search.placeholder = 'Search help'; search.setAttribute('aria-label', 'Search help');
    container.appendChild(search);
    HELP_CONTENT.details(link).forEach(d => {
        const block = document.createElement('div');
        block.className = 'help-detail';
        const h = document.createElement('h4');
        h.textContent = d.heading;
        const p = document.createElement('p');
        p.textContent = d.text;
        block.append(h, p);
        container.appendChild(block);
    });
    const more = document.createElement('details');
    more.className = 'help-more';
    const sum = document.createElement('summary');
    sum.textContent = 'More help: saved outfits, trips, settings, photos, deleting';
    more.appendChild(sum);
    HELP_CONTENT.topics.forEach(t => {
        const block = document.createElement('div');
        block.className = 'help-detail';
        const h = document.createElement('h4'); h.textContent = t.heading;
        const p = document.createElement('p'); p.textContent = t.text;
        block.append(h, p);
        more.appendChild(block);
    });
    container.appendChild(more);
    // Search: only the entries that mention every word stay; the "More help" group opens while a search is running.
    const none = document.createElement('p');
    none.className = 'help-none hidden';
    none.textContent = 'Nothing found.';
    container.appendChild(none);
    search.addEventListener('input', () => {
        const words = helpSearchWords(search.value);
        let shown = 0;
        container.querySelectorAll('.help-detail').forEach(block => {
            const hit = helpEntryMatches(block.textContent, words);
            block.classList.toggle('hidden', !hit);
            if (hit) shown += 1;
        });
        container.querySelector('.help-steps').classList.toggle('hidden', words.length > 0);
        more.open = words.length > 0 || false;
        more.classList.toggle('hidden', words.length > 0 && !more.querySelector('.help-detail:not(.hidden)'));
        none.classList.toggle('hidden', !(words.length && shown === 0));
    });
}
function helpSearchWords(text) { return String(text || '').toLowerCase().split(/\s+/).filter(Boolean); }
function helpEntryMatches(text, words) {
    const hay = String(text || '').toLowerCase();
    return words.every(w => hay.includes(w));
}

if (typeof module !== 'undefined') {
    module.exports = { HELP_CONTENT, helpSearchWords, helpEntryMatches };
}
