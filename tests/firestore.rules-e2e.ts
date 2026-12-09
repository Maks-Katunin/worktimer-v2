import { readFileSync } from 'node:fs';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, setDoc } from 'firebase/firestore';
import { afterAll, beforeAll, describe, it } from 'vitest';

let environment: RulesTestEnvironment;

beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST)
    throw new Error('Run rule tests through Firebase Emulator Suite.');
  environment = await initializeTestEnvironment({
    projectId: 'demo-worktimer-v2',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
}, 20_000);

afterAll(async () => environment?.cleanup());

describe('Phase 2.1 Firestore boundary', () => {
  it('allows verified owners to read their records and collections', async () => {
    const db = environment.authenticatedContext('alice', { email_verified: true }).firestore();
    await assertSucceeds(getDoc(doc(db, 'users/alice')));
    await assertSucceeds(getDocs(collection(db, 'users/alice/entries')));
    await assertSucceeds(getDoc(doc(db, 'users/alice/notes/note')));
  });

  it('denies missing, unverified, or foreign users, global listing and unknown paths', async () => {
    const guest = environment.unauthenticatedContext().firestore();
    const unverified = environment
      .authenticatedContext('alice', { email_verified: false })
      .firestore();
    const missingClaim = environment.authenticatedContext('alice').firestore();
    const verified = environment
      .authenticatedContext('alice', { email_verified: true })
      .firestore();
    for (const database of [guest, unverified, missingClaim]) {
      await assertFails(getDoc(doc(database, 'users/alice/entries/entry')));
    }
    await assertFails(getDoc(doc(verified, 'users/bob/notes/note')));
    await assertFails(getDocs(collection(verified, 'users')));
    await assertFails(getDoc(doc(verified, 'users/alice/unknown/record')));
  });

  it('rejects owner and foreign writes until a validated sync protocol is enabled', async () => {
    const verified = environment
      .authenticatedContext('alice', { email_verified: true })
      .firestore();
    await assertFails(setDoc(doc(verified, 'users/alice/entries/entry'), { userId: 'alice' }));
    await assertFails(setDoc(doc(verified, 'users/bob/entries/entry'), { userId: 'alice' }));
  });
});
