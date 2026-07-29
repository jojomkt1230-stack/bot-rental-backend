const test = require('node:test');
const assert = require('node:assert/strict');
const { resetStorage, initializeStorage, createUser, verifyCredentials } = require('../src/utils/storage');

test('duplicate usernames are rejected case-insensitively', async () => {
  resetStorage();
  await initializeStorage();

  await createUser({ username: 'Alice', password: 'secret123' });
  await assert.rejects(
    () => createUser({ username: 'alice', password: 'anotherpass' }),
    /already exists/i
  );
});

test('invalid login returns a clear authentication error', async () => {
  resetStorage();
  await initializeStorage();

  await createUser({ username: 'Bob', password: 'secret123' });
  await assert.rejects(
    () => verifyCredentials('bob', 'wrongpass'),
    /Invalid username or password/i
  );
});
