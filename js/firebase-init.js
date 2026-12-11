// Loaded as type="module" so it can import from the CDN. Everything else in
// the app stays a classic script (inline onclick="" handlers and cross-file
// globals like Store/Location rely on that), so this module's only job is to
// initialize Firebase and publish what the rest of the app needs onto
// `window.Firebase`, then announce readiness via a `firebase-ready` event —
// classic scripts can't `import`, so this is the hand-off point.
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js";
import {
    getAuth, initializeAuth, indexedDBLocalPersistence, signInWithCredential, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
    signInWithPopup, GoogleAuthProvider, sendPasswordResetEmail, signOut,
    verifyPasswordResetCode, confirmPasswordReset,
    deleteUser, reauthenticateWithCredential, reauthenticateWithPopup, EmailAuthProvider
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js";
import {
    getFirestore, doc, getDoc, getDocs, setDoc, deleteDoc, collection, onSnapshot, query, writeBatch
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
// Inside the Android app, auth is started with only on-device persistence: getAuth() would also load the web popup and
// iframe handlers, which need a browser. The website is unchanged.
const isNativeApp = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const auth = isNativeApp ? initializeAuth(app, { persistence: indexedDBLocalPersistence }) : getAuth(app);
const db = getFirestore(app);

window.Firebase = {
    app, auth, db,
    authFns: {
        onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
        signInWithPopup, signInWithCredential, GoogleAuthProvider, sendPasswordResetEmail, signOut,
        verifyPasswordResetCode, confirmPasswordReset,
        deleteUser, reauthenticateWithCredential, reauthenticateWithPopup, EmailAuthProvider
    },
    dbFns: { doc, getDoc, getDocs, setDoc, deleteDoc, collection, onSnapshot, query, writeBatch }
};
window.dispatchEvent(new Event('firebase-ready'));
