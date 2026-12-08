/**
 * @deprecated Legacy CommonJS prototype. Active Firebase Admin initialization is in `src/config/firebase.ts`.
 */
const admin = require('firebase-admin/app');
const { getDatabase } = require('firebase-admin/database');
const { getAuth } = require('firebase-admin/auth');

if (!process.env.FIREBASE_DATABASE_URL) {
  throw new Error('FIREBASE_DATABASE_URL chưa được cấu hình trong backend/.env');
}

if (admin.getApps().length === 0) {
  // Firebase Admin SDK tự đọc GOOGLE_APPLICATION_CREDENTIALS từ môi trường.
  admin.initializeApp({
    credential: admin.applicationDefault(),
    databaseURL: process.env.FIREBASE_DATABASE_URL,
  });
}

module.exports = { auth: getAuth(), db: getDatabase() };
