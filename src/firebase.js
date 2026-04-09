import { initializeApp } from 'firebase/app'
import { getDatabase } from 'firebase/database'

// ── Firebase Config ──────────────────────────────────────────────────────────
// Ersetze diese Werte mit deiner Firebase-Projekt-Config:
// Firebase Console → Projekteinstellungen → Web-App → Config
const firebaseConfig = {
  apiKey: "AIzaSyCbNifPKeFcwAhcmkTjD5EPSBisgqzu-uo",
  authDomain: "vote-launcher.firebaseapp.com",
  databaseURL: "https://vote-launcher-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "vote-launcher",
  storageBucket: "vote-launcher.firebasestorage.app",
  messagingSenderId: "727555002709",
  appId: "1:727555002709:web:dbd7221a14f3ca9b7e5fdc"
}

const app = initializeApp(firebaseConfig)
export const db = getDatabase(app)
