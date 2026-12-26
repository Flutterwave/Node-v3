const { test, describe, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const telemetry = require('../utils/logger');
const RaveBase = require('../lib/rave.base');

const HTML = '<html>502 Bad Gateway</html>';
const responses = {
  '/json': [200, '{"status":"success","data":{"id":1}}'],
  '/html': [502, HTML],
  '/empty': [500, ''],
};

describe('RaveBase requests', () => {
  const original = { ...telemetry };
  let server;
  let base;

  before(async () => {
    // keep the tests off the network
    for (const name of ['init', 'logRequest', 'logError']) {
      telemetry[name] = () => {};
    }
    server = http.createServer((req, res) => {
      const [status, body] = responses[req.url];
      res.writeHead(status);
      res.end(body);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = new RaveBase(
      'FLWPUBK_TEST-x',
      'FLWSECK_TEST-x',
      `http://127.0.0.1:${server.address().port}/`,
    );
  });

  after(() => {
    Object.assign(telemetry, original);
    server.closeAllConnections();
    server.close();
  });

  const expected = [
    ['json', 200, { status: 'success', data: { id: 1 } }],
    ['html', 502, HTML],
    ['empty', 500, {}],
  ];

  for (const [path, statusCode, body] of expected) {
    test(`promise resolves with a ${path} body`, async () => {
      const result = await base.request(path, { method: 'GET' });
      assert.strictEqual(result.res.statusCode, statusCode);
      assert.deepStrictEqual(result.body, body);
    });

    test(`callback receives a ${path} body`, async () => {
      const args = await new Promise((resolve) => {
        base.request(path, { method: 'GET' }, (...a) => resolve(a));
      });
      assert.strictEqual(args[0], null);
      assert.strictEqual(args[1].statusCode, statusCode);
      assert.deepStrictEqual(args[2], body);
    });
  }

  test('network failures still reject', async () => {
    const offline = new RaveBase('pk', 'sk', 'http://127.0.0.1:1/');
    await assert.rejects(offline.request('json', { method: 'GET' }));
  });
});
