/* firebase-admin 14 dropped the namespaced API (admin.credential, admin.database(),
 * admin.auth(), admin.apps, App.auth()). Wrap the modular entry points in the same
 * shape createApp and the route modules already use, so tests can keep injecting fakes. */
'use strict';
const { initializeApp, cert, getApps, getApp } = require('firebase-admin/app');
const { getDatabase } = require('firebase-admin/database');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');

function wrapApp(app) {
  return {
    name: app.name,
    database: () => getDatabase(app),
    firestore: () => getFirestore(app),
    auth: () => getAuth(app)
  };
}

function parseCred(serviceAccount) {
  return typeof serviceAccount === 'string' ? JSON.parse(serviceAccount) : serviceAccount;
}

function initDefault(serviceAccount, databaseURL) {
  const existing = getApps().find(a => a && a.name === '[DEFAULT]');
  const app = existing || initializeApp({ credential: cert(parseCred(serviceAccount)), databaseURL });
  return wrapApp(app);
}

function initNamed(name, serviceAccount) {
  let app;
  try { app = getApp(name); }
  catch (e) { app = initializeApp({ credential: cert(parseCred(serviceAccount)) }, name); }
  return wrapApp(app);
}

module.exports = { wrapApp, initDefault, initNamed };
