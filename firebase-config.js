// Firebase setup for online highscores.
// Replace these placeholder values with your Firebase Web App config.
window.BIKERUSH_FIREBASE_CONFIG = {
    apiKey: "YOUR_API_KEY",
    authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
    projectId: "YOUR_PROJECT_ID",
    storageBucket: "YOUR_PROJECT_ID.firebasestorage.app",
    messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
    appId: "YOUR_APP_ID"
};

window.firebaseDb = null;

(function initFirebase() {
    const cfg = window.BIKERUSH_FIREBASE_CONFIG;
    if (!cfg || typeof firebase === "undefined" || !firebase.firestore) {
        return;
    }

    try {
        if (!firebase.apps.length) {
            firebase.initializeApp(cfg);
        }
        window.firebaseDb = firebase.firestore();
        // Keep compatibility with legacy db variable lookups.
        window.db = window.firebaseDb;
    } catch (err) {
        window.firebaseDb = null;
    }
})();
