const test = require('node:test');
const assert = require('node:assert/strict');
const { app } = require('../src/index');

const allowedOrigins = [
  'https://bot-cookierun-classic.vercel.app',
  'http://127.0.0.1:4173'
];

async function withServer(run) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  try {
    const address = server.address();
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

for (const origin of allowedOrigins) {
  test(`allows CORS preflight from ${origin}`, async () => {
    await withServer(async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'OPTIONS',
        headers: {
          Origin: origin,
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'content-type'
        }
      });

      assert.equal(response.status, 204);
      assert.equal(response.headers.get('access-control-allow-origin'), origin);
      assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
      assert.match(response.headers.get('access-control-allow-methods') || '', /POST/);
      assert.match(response.headers.get('access-control-allow-headers') || '', /Content-Type/i);
    });
  });
}

test('rejects an unknown browser origin', async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://not-allowed.example',
        'Access-Control-Request-Method': 'POST'
      }
    });

    assert.equal(response.status, 500);
    assert.equal(response.headers.get('access-control-allow-origin'), null);
  });
});
