import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const draftPath = path.resolve(process.cwd(), 'DRAFT_firestore.rules');

function readRules(): string {
  const target = fs.existsSync(rulesPath) ? rulesPath : draftPath;
  return fs.readFileSync(target, 'utf8');
}

test('Firestore rules enforce default-deny catch-all first', () => {
  const rules = readRules();
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
});

test('Firestore rules verify email_verified for bootstrapped admin and writes', () => {
  const rules = readRules();
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /request\.auth\.token\.email == 'jbruno\.klock@gmail\.com'/);
});

test('Firestore rules enforce validation blueprints on every collection write', () => {
  const rules = readRules();
  for (const helper of ['isValidStoreConfig', 'isValidCoupon', 'isValidOrder', 'isValidAdminUser']) {
    assert.ok(rules.includes(`function ${helper}(data)`), `Missing helper ${helper}`);
  }
  assert.match(rules, /match \/storeConfig\/\{configId\}/);
  assert.match(rules, /match \/coupons\/\{couponId\}/);
  assert.match(rules, /match \/orders\/\{orderId\}/);
  assert.match(rules, /match \/admins\/\{adminUid\}/);
});

test('Firestore rules isolate order PII and restrict coupon listing to admin', () => {
  const rules = readRules();
  assert.match(rules, /match \/coupons\/\{couponId\}[\s\S]*?allow list: if isAdmin\(\);/);
  assert.match(rules, /match \/orders\/\{orderId\}[\s\S]*?allow list: if isSignedIn\(\)\s*&& \(resource\.data\.userId == request\.auth\.uid \|\| isAdmin\(\)\);/);
});

test('Firestore rules enforce terminal status locking and strict affectedKeys on updates', () => {
  const rules = readRules();
  assert.match(rules, /existing\(\)\.status != 'refunded'/);
  assert.match(rules, /incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasOnly\(/);
  assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rules, /incoming\(\)\.updatedAt == request\.time/);
});
