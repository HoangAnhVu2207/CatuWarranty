import assert from 'node:assert/strict';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import test from 'node:test';

const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url)));
const rewrite = config.rewrites.find(rule => rule.source.startsWith('/api/v1/'));
const proxyPath = '/api/roadguard-proxy';

test('Vercel serves the live application at the root and isolates the sample', async () => {
  const root = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const legacyLive = await readFile(new URL('../live.html', import.meta.url), 'utf8');
  assert.match(root, /src="\/src\/live\/entry\.tsx"/);
  assert.equal(root.trim(), legacyLive.trim());
  assert.equal(config.rewrites.some(rule => rule.source === '/'), false);

  const preview = config.rewrites.find(rule => rule.source === '/preview');
  assert.equal(preview.destination, '/sample.html');
  const sample = await readFile(new URL('..' + preview.destination, import.meta.url), 'utf8');
  assert.match(sample, /src="\/src\/main\.tsx"/);
});

test('Vercel routes nested public API paths to an existing fixed function', async () => {
  // Vercel appends the named capture to the function query. Use the one
  // capture name that the handler removes before forwarding to RoadGuard.
  assert.deepEqual(rewrite, {source: '/api/v1/:roadguardPath*', destination: proxyPath});
  await readFile(new URL('../api/roadguard-proxy.js', import.meta.url));
});

test('Vercel proxy preserves nested API requests and applies its existing write policy', async t => {
  const {default: handler} = await import('../api/roadguard-proxy.js');
  const calls = [];
  const upstream = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    calls.push({url: req.url, method: req.method, headers: req.headers, body});
    res.writeHead(200, {'set-cookie': ['__Host-RoadGuardSession=test-session; Path=/; Secure; HttpOnly', 'Other=ignored']});
    res.end('ok');
  });
  const proxy = createServer((req, res) => {
    res.status = status => {
      res.statusCode = status;
      return res;
    };
    void handler(req, res).catch(error => {
      res.statusCode = 500;
      res.end();
      t.diagnostic(error.message);
    });
  });
  for (const server of [upstream, proxy]) {
    const started = once(server, 'listening');
    server.listen(0, '127.0.0.1');
    await started;
    t.after(() => { server.close(); });
  }
  const saved = process.env.RG_UPSTREAM_URL;
  process.env.RG_UPSTREAM_URL = 'http://127.0.0.1:' + upstream.address().port;
  t.after(() => {
    if (saved === undefined) delete process.env.RG_UPSTREAM_URL;
    else process.env.RG_UPSTREAM_URL = saved;
  });
  const origin = 'http://127.0.0.1:' + proxy.address().port;
  const query = 'limit=20&term=KM%201%2B200&state=PENDING_PM&state=REJECTED';
  const observation = await fetch(origin + proxyPath + '?roadguardPath=projects%2Ftest-project%2Ffield-observations&' + query);
  assert.equal(observation.status, 200);
  assert.equal(calls[0].url, '/api/v1/projects/test-project/field-observations?' + query);
  assert.deepEqual(observation.headers.getSetCookie(), ['__Host-RoadGuardSupSession=test-session; Path=/; Secure; HttpOnly']);

  const csrf = await fetch(origin + '/api/v1/auth/web/csrf?roadguardPath=auth%2Fweb%2Fcsrf');
  assert.equal(csrf.status, 200);
  assert.equal(calls[1].url, '/api/v1/auth/web/csrf');

  const id = 'caf00001-1111-2222-3333-444455556666';
  const decisionPath = 'projects/' + id + '/field-observations/' + id + '/decisions';
  const decision = await fetch(origin + proxyPath + '?roadguardPath=' + encodeURIComponent(decisionPath), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-csrf-token': 'test-csrf',
      'idempotency-key': 'test-key',
      'if-match': '"AAAAAAAAAAE="',
      cookie: '__Host-RoadGuardSupSession=test-session; Other=ignored',
    },
    body: '{"decision":"REJECT"}',
  });
  assert.equal(decision.status, 200);
  assert.equal(calls[2].method, 'POST');
  assert.equal(calls[2].url, '/api/v1/' + decisionPath);
  assert.equal(calls[2].body, '{"decision":"REJECT"}');
  assert.equal(calls[2].headers.cookie, '__Host-RoadGuardSession=test-session');
  assert.equal(calls[2].headers['x-csrf-token'], 'test-csrf');
  assert.equal(calls[2].headers['idempotency-key'], 'test-key');
  assert.equal(calls[2].headers['if-match'], '"AAAAAAAAAAE="');

  assert.equal((await fetch(origin + proxyPath)).status, 404);
  assert.equal((await fetch(origin + proxyPath + '?roadguardPath=projects', {method: 'DELETE'})).status, 403);
  assert.equal(calls.length, 3);
});
