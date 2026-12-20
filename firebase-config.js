// Firebase-Zugangsdaten des Projekts (Firebase-Konsole → Projekteinstellungen → Meine Apps → Web-App → Config).
// Diese Werte sind keine Geheimnisse: Sie stehen in jeder Firebase-Web-App öffentlich im Code.
// Geschützt werden die Daten durch die Firestore-Regeln (firestore.rules) und den Gruppencode.
// Solange apiKey leer ist, läuft die App im lokalen Modus (nur auf diesem Gerät, ohne Sync).
export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyDIstLBUg8ouDh_S3epwc8fx5ZvOGBu1p8",
  authDomain: "restaurant-tracker-c0800.firebaseapp.com",
  projectId: "restaurant-tracker-c0800",
  storageBucket: "restaurant-tracker-c0800.firebasestorage.app",
  messagingSenderId: "188994504249",
  appId: "1:188994504249:web:9a6f6b6415ab780d16efe8"
};

// Cloudflare Worker, der Karten-Kurzlinks (maps.app.goo.gl, maps.apple/p/…) auflöst. Leer = aus.
export const RESOLVER_URL = "https://rt-maps-resolver.restaurant-tracker-c0800.workers.dev/";
