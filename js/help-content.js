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
        {
            heading: 'Add clothes',
            text: `Press + Add clothes at the top of the page to upload a photo (or take one${link ? ', or add one from a store’s product page' : ''}). ` +
                'Give each piece a name and check its category, occasion and season. Pieces marked “needs tagging” are waiting for you to check them in the Closet.'
        },
        {
            heading: 'Plan an outfit',
            text: 'In the Planner, click a day (or press Enter on it), then pick pieces from your closet or apply a saved outfit. ' +
                'A day can hold several outfits, each with an optional activity such as “Class”. Not sure what to wear? Press Help me choose for ideas from your own closet. Planning an outfit does not record that you wore it.'
        },
        {
            heading: 'Mark it as worn',
            text: 'To record a wear, open today or a past day in the Planner and press Mark as worn on an outfit that has pieces (the button appears once it has at least one). ' +
                'Future days can’t be marked. Only outfits you mark count, and they are what Wear stats is built from.'
        },
        {
            heading: 'See what you wear',
            text: 'The Wear stats tab shows Total item wears (each piece in a worn outfit counts as one wear), your most-worn pieces and the kind of piece you wear most. ' +
                'Past plans you never marked are not counted; Wear stats lists them and lets you mark them if you did wear them.'
        },
        {
            heading: 'Need this again?',
            text: 'Press the ? Help button at the top of any page, or open Settings and choose How to use The Rack.'
        }
    ]
};

// More topics, each folded away under "More help" so the quick guide above stays short. Only shown in the full window.
HELP_CONTENT.topics = [
    { heading: 'Saved outfits', text: 'In the Closet, press New saved outfit, tap the pieces, name it and save. Tap a saved outfit to rename it, add it to a day, change its pieces or delete it. Open a day in the Planner and tap a saved outfit there to use it.' },
    { heading: 'Trips and packing', text: 'In Trips, add a destination and dates. Each trip day shows the destination’s forecast. Use Plan this day to choose outfits, and the packing list fills itself with the pieces you planned. You can add other things to pack (with how many), tick things off, and print or share the list.' },
    { heading: 'Settings: location, weather and calendars', text: 'In Settings, set your city once and it is used for the weather forecast, candle-lighting times and your country’s holidays. Turn on only the calendars you want (Hebrew, public, Christian, Hijri). Anything switched off is hidden and never requested.' },
    { heading: 'Photo tips', text: 'Lay the piece flat, or hang it against a plain background in good light, with the whole piece in the frame. The Rack does not remove backgrounds. In the piece’s window you can drag and zoom the photo to focus on just that piece, or replace it. Photos stay in your account and are not sent to any picture service.' },
    { heading: 'Repeat warnings', text: 'The Planner can warn when you plan a piece you wore or planned recently. In Settings you choose how far back to look and which kinds of piece count. A warning is only a heads-up; you can switch it off for one outfit.' },
    { heading: 'Deleting', text: 'Deleting a piece also takes it out of planned days and saved outfits, and the confirmation says how many. Right after any deletion a message with Undo stays for a few seconds. Settings → Your data can export everything to a file, import it again, or clear your closet.' }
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
}

if (typeof module !== 'undefined') {
    module.exports = { HELP_CONTENT };
}
