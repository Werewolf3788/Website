"use strict";
/* firebase-admin 14 no longer exposes admin.credential / admin.database() on the root export.
 * Init must succeed with a dummy service account (no live Firebase call). */
const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");

function dummySa() {
    const { privateKey } = crypto.generateKeyPairSync("rsa", {
        modulusLength: 2048,
        privateKeyEncoding: { type: "pkcs8", format: "pem" },
        publicKeyEncoding: { type: "spki", format: "pem" }
    });
    return {
        type: "service_account",
        project_id: "demo-project",
        private_key_id: "abc",
        private_key: privateKey,
        client_email: "demo@demo-project.iam.gserviceaccount.com",
        client_id: "123",
        auth_uri: "https://accounts.google.com/o/oauth2/auth",
        token_uri: "https://oauth2.googleapis.com/token"
    };
}

test("store initializes Realtime Database, Firestore, and Auth with firebase-admin 14", () => {
    process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify(dummySa());
    const store = require("../lib/store");
    const db = store.db();
    assert.strictEqual(typeof db.ref, "function");
    assert.strictEqual(typeof db.ref("users").once, "function");
    const fs = store.fs();
    assert.strictEqual(typeof fs.collection, "function");
    const { getAuth } = require("firebase-admin/auth");
    const { getApp } = require("firebase-admin/app");
    assert.strictEqual(typeof getAuth(getApp()).verifyIdToken, "function");
});
