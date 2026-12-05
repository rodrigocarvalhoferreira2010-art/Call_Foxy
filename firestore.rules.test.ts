import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  BLUEPRINT_CONSTRAINTS,
  isValidId,
  isValidLanguageCode,
  normalizeUsernameKey,
  validateChatMessage,
  validateGroupName,
  validateRoomInput,
  validateUsername,
  validateAvatarUrl,
} from './src/utils/validation.ts';

test('Dirty Dozen #1-3: blueprint rules enforce default deny, email verification, and strict keys', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  assert.match(rules, /match \/\{document=\*\*\} \{\s*allow read, write: if false;/);
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /data\.keys\(\)\.hasOnly\(/);
});

test('Dirty Dozen #4: private room list scraping blocked in firestore.rules', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  assert.match(rules, /allow list: if isSignedIn\(\) && \(\s*resource\.data\.isPublic == true \|\|\s*resource\.data\.hostId == request\.auth\.uid/);
});

test('Dirty Dozen #5-10: host enforcement, ban checks, and sender spoofing guards exist in rules', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  assert.match(rules, /!isBannedFromRoom\(roomId, request\.auth\.uid\)/);
  assert.match(rules, /incoming\(\)\.hostId == request\.auth\.uid/);
  assert.match(rules, /data\.senderId == request\.auth\.uid/);
  assert.match(rules, /existing\(\)\.status != 'closed'/);
});

test('Dirty Dozen #11-12: emailLookup list blocked, DM participants enforced, and friend request self-accept blocked', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  assert.match(rules, /match \/emailLookup\/\{emailHash\}[\s\S]*allow list: if false;/);
  assert.match(rules, /match \/usernames\/\{usernameKey\}[\s\S]*allow list: if false;/);
  assert.match(rules, /existing\(\)\.toUid == request\.auth\.uid/);
  assert.match(rules, /isDmParticipant\(threadId\)/);
  assert.match(rules, /isGroupMember\(groupId\)/);
});

test('Dirty Dozen #11: ID poisoning & string boundary limits reject oversized payloads', () => {
  assert.equal(isValidId('valid_Room-123'), true);
  assert.equal(isValidId('bad/id'), false);
  assert.equal(isValidId('a'.repeat(BLUEPRINT_CONSTRAINTS.ID_MAX_LEN + 1)), false);

  const oversizedMsg = validateChatMessage('x'.repeat(2000));
  assert.equal(oversizedMsg.ok, true);
  if (oversizedMsg.ok) {
    assert.equal(oversizedMsg.value.length, BLUEPRINT_CONSTRAINTS.MESSAGE_MAX_LEN);
  }
});

test('Room, group, language, and username validation enforce strict bounds', () => {
  const badCap = validateRoomInput({
    name: 'Studio',
    isPublic: true,
    maxParticipants: 99,
    theme: 'ember',
    allowScreenShare: true,
    allowSoundboard: true,
  });
  assert.equal(badCap.ok, false);

  const valid = validateRoomInput({
    name: 'Fox Den',
    description: 'Acoustic session',
    isPublic: false,
    passcode: 'secret123',
    maxParticipants: 6,
    theme: 'aurora',
    allowScreenShare: true,
    allowSoundboard: true,
  });
  assert.equal(valid.ok, true);
  assert.equal(validateGroupName('S').ok, false);
  assert.equal(validateGroupName('Studio Squad').ok, true);
  assert.equal(isValidLanguageCode('pt-BR'), true);
  assert.equal(isValidLanguageCode('es'), false);
  assert.equal(normalizeUsernameKey('  Alex   Fox '), 'alex fox');
});

test('Avatar URL validation blocks javascript: and data: schemes', () => {
  assert.equal(validateAvatarUrl('javascript:alert(1)').ok, false);
  assert.equal(validateAvatarUrl('data:text/html,<script>alert(1)</script>').ok, false);
  assert.equal(validateAvatarUrl('/src/assets/images/avatar_fox_orange_1796410113166.jpg').ok, true);
});

test('Username validation rejects empty or 1-char names', () => {
  assert.equal(validateUsername('a').ok, false);
  assert.equal(validateUsername('AlexFox').ok, true);
});
