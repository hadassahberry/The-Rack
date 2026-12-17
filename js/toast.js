// One small message at the bottom of the screen with an Undo button, for every deletion (a piece, a saved outfit, a trip, a planned outfit).
// It stays long enough to read and press (UNDO_TOAST_MS), pauses while the pointer or keyboard focus is on it, and a new one replaces it.
const UNDO_TOAST_MS = 4000;
let undoToastTimer = null;
let undoToastEl = null;

function hideUndoToast() {
    clearTimeout(undoToastTimer);
    undoToastTimer = null;
    if (undoToastEl) undoToastEl.classList.add('hidden');
}

// message: what happened ("Deleted “Navy top”."). onUndo: async function that puts it back; if it throws, the toast says so.
function showUndoToast(message, onUndo, { ms = UNDO_TOAST_MS, actionLabel = 'Undo', doneText = 'Put back.' } = {}) {
    if (typeof document === 'undefined') return;
    if (!undoToastEl) {
        undoToastEl = document.createElement('div');
        undoToastEl.id = 'undo-toast';
        undoToastEl.className = 'undo-toast hidden';
        undoToastEl.setAttribute('role', 'status');
        undoToastEl.setAttribute('aria-live', 'polite');
        document.body.appendChild(undoToastEl);
    }
    const el = undoToastEl;
    el.innerHTML = '';
    const text = document.createElement('span');
    text.className = 'undo-toast-text';
    text.textContent = message;
    const undo = document.createElement('button');
    undo.type = 'button'; undo.className = 'undo-toast-btn'; undo.textContent = actionLabel;
    const close = document.createElement('button');
    close.type = 'button'; close.className = 'undo-toast-close'; close.textContent = '×';
    close.setAttribute('aria-label', 'Dismiss');
    const arm = () => { clearTimeout(undoToastTimer); undoToastTimer = setTimeout(hideUndoToast, ms); };
    undo.addEventListener('click', async () => {
        undo.disabled = true;
        try {
            await onUndo();
            text.textContent = doneText;
        } catch (err) {
            console.error('Undo failed', err);
            text.textContent = 'Couldn’t undo that. Please try again from your closet.';
        }
        undo.remove();
        arm();
    });
    close.addEventListener('click', hideUndoToast);
    el.onmouseenter = el.onfocusin = () => clearTimeout(undoToastTimer);
    el.onmouseleave = el.onfocusout = arm;
    el.append(text, undo, close);
    el.classList.remove('hidden');
    arm();
}

if (typeof module !== 'undefined') module.exports = { UNDO_TOAST_MS };


// A message belongs to the screen it was made on: moving to another section closes it.
if (typeof document !== 'undefined') document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('.nav-btn')) hideUndoToast(); });
