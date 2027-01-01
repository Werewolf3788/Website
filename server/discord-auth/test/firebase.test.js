'use strict';
/* firebase-admin 14 no longer exposes admin.credential / admin.database() / App.auth().
 * Init must succeed with a dummy service account, including the named SMLC app. */
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const { initDefault, initNamed } = require('../firebase');

function dummySa() {
  const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' }
  });
  return {
    type: 'service_account',
    project_id: 'demo-project',
    private_key_id: 'abc',
    private_key: privateKey,
    client_email: 'demo@demo-project.iam.gserviceaccount.com',
    client_id: '123',
    auth_uri: 'https://accounts.google.com/o/oauth2/auth',
    token_uri: 'https://oauth2.googleapis.com/token'
  };
}

test('default app exposes database, firestore, and auth', () => {
  const admin = initDefault(dummySa(), 'https://entertainment-71888-default-rtdb.firebaseio.com');
  assert.strictEqual(typeof admin.database, 'function');
  assert.strictEqual(typeof admin.database().ref, 'function');
  assert.strictEqual(typeof admin.firestore, 'function');
  assert.strictEqual(typeof admin.firestore().collection, 'function');
  assert.strictEqual(typeof admin.auth, 'function');
  assert.strictEqual(typeof admin.auth().verifyIdToken, 'function');
  assert.strictEqual(typeof admin.auth().getUserByEmail, 'function');
  assert.strictEqual(typeof admin.auth().createCustomToken, 'function');
});

test('named SMLC app exposes auth()', () => {
  const sm = initNamed('smlc', dummySa());
  assert.strictEqual(sm.name, 'smlc');
  assert.strictEqual(typeof sm.auth, 'function');
  assert.strictEqual(typeof sm.auth().getUserByEmail, 'function');
  assert.strictEqual(typeof sm.auth().createUser, 'function');
  assert.strictEqual(typeof sm.auth().createCustomToken, 'function');
  const again = initNamed('smlc', dummySa());
  assert.strictEqual(again.name, 'smlc');
});
