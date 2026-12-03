import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';
import defaultApp, { createApp } from '../src/app.js';

describe('Express API Security, Health & Validation Pipeline', () => {
  let server;
  let baseUrl;

  before(async () => {
    assert.equal(typeof defaultApp, 'function');
    assert.equal(defaultApp, createApp());
    const app = createApp();
    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, '127.0.0.1', () => {
        const address = server.address();
        baseUrl = `http://127.0.0.1:${address.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });

  it('GET /api/health returns 200 healthy', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.service, 'sugarflow-server');
    assert.equal(body.status, 'healthy');
    assert.equal(body.data.status, 'ok');
  });

  it('GET /api/health/db returns only safe connection status without sensitive info', async () => {
    const res = await fetch(`${baseUrl}/api/health/db`);
    const body = await res.json();
    assert.ok([200, 503].includes(res.status));
    assert.ok(['connected', 'disconnected'].includes(body.database));
    assert.equal(body.uri, undefined);
    assert.equal(body.host, undefined);
    assert.equal(body.connectionString, undefined);
    assert.equal(body.mongodbUri, undefined);
  });

  it('rejects unauthenticated access to /api/auth/me, /api/dashboard/admin, /api/dashboard/employee', async () => {
    for (const path of ['/api/auth/me', '/api/dashboard/admin', '/api/dashboard/employee']) {
      const res = await fetch(`${baseUrl}${path}`);
      assert.equal(res.status, 401);
      const body = await res.json();
      assert.equal(body.success, false);
      assert.equal(body.code, 'UNAUTHORIZED');
    }
  });

  it('validates login payloads with Zod before touching database', async () => {
    const adminRes = await fetch(`${baseUrl}/api/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: '', password: '' }),
    });
    assert.equal(adminRes.status, 400);
    const adminBody = await adminRes.json();
    assert.equal(adminBody.code, 'VALIDATION_ERROR');

    const empRes = await fetch(`${baseUrl}/api/auth/employee/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ employeeLoginId: '', password: '' }),
    });
    assert.equal(empRes.status, 400);
    const empBody = await empRes.json();
    assert.equal(empBody.code, 'VALIDATION_ERROR');
  });
});
