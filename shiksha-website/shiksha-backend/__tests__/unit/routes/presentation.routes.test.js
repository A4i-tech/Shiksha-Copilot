jest.mock('../../../middlewares/auth.js', () => ({
  isAuthenticated: (req, res, next) => {
    req.user = { _id: 'user-b' };
    req.permissions = [];
    next();
  },
}));
jest.mock('../../../helper/permission.helper.js', () => ({ hasPermission: jest.fn() }));
jest.mock('http-proxy-middleware', () => ({
  createProxyMiddleware: () => (req, res) => res.status(200).send('proxied'),
}));

const http = require('http');
const express = require('express');
const request = require('supertest');

// supertest resolves dot segments client-side, so send the raw path
const rawGet = (app, path) => new Promise((resolve, reject) => {
  const server = app.listen(0, '127.0.0.1', () => {
    http.get({ host: '127.0.0.1', port: server.address().port, path }, (res) => {
      res.resume();
      server.close(() => resolve(res.statusCode));
    }).on('error', reject);
  });
});

describe('presentation routes', () => {
  const app = express();
  app.use(require('../../../routes/presentation.routes.js'));

  it('blocks direct /presentation/events paths', async () => {
    const res = await request(app).get('/presentation/events/user-a/job-1');
    expect(res.status).toBe(404);
  });

  it('blocks encoded /presentation/events paths', async () => {
    expect((await request(app).get('/presentation/%65vents/user-a/job-1')).status).toBe(404);
    expect((await request(app).get('/presentation/events%2Fuser-a%2Fjob-1')).status).toBe(404);
  });

  it('blocks dot-segment and double-slash paths that reach /events', async () => {
    expect(await rawGet(app, '/presentation/%2e%2e/events/user-a/job-1')).toBe(404);
    expect(await rawGet(app, '/presentation//events/user-a/job-1')).toBe(404);
  });

  describe('with the real proxy', () => {
    let stub;
    let seen;
    let realApp;
    let hasPermission;
    let telemetry;
    const savedBase = process.env.LLM_API_BASE_URL;

    beforeAll(async () => {
      seen = [];
      stub = http.createServer((req, res) => {
        seen.push({ method: req.method, url: req.url, headers: req.headers });
        res.end('stub');
      });
      await new Promise((resolve) => stub.listen(0, '127.0.0.1', resolve));
      process.env.LLM_API_BASE_URL = `http://127.0.0.1:${stub.address().port}`;
      jest.isolateModules(() => {
        jest.unmock('http-proxy-middleware');
        ({ hasPermission } = require('../../../helper/permission.helper.js'));
        telemetry = require('../../../config/telemetry.identity');
        realApp = express().use(telemetry.requestContext).use(require('../../../routes/presentation.routes.js'));
      });
    });

    afterAll(async () => {
      if (savedBase === undefined) delete process.env.LLM_API_BASE_URL;
      else process.env.LLM_API_BASE_URL = savedBase;
      await new Promise((resolve) => stub.close(resolve));
    });

    beforeEach(() => {
      seen.length = 0;
    });

    it('returns 403 for a POST without presentation.generate.arbitrary and sends nothing upstream', async () => {
      const res = await request(realApp).post('/presentation/jobs').send({});
      expect(res.status).toBe(403);
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(seen).toHaveLength(0);
    });

    it.each(['delete', 'put'])('returns 403 for a %s without presentation.generate.arbitrary and sends nothing upstream', async (method) => {
      const res = await request(realApp)[method]('/presentation/jobs/job-1');
      expect(res.status).toBe(403);
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(seen).toHaveLength(0);
    });

    it('proxies a POST with presentation.generate.arbitrary', async () => {
      hasPermission.mockReturnValueOnce(true);
      const res = await request(realApp).post('/presentation/jobs').send({});
      expect(res.status).toBe(200);
      expect(seen).toHaveLength(1);
      expect(seen[0].method).toBe('POST');
    });

    it('tags the SSE request with the user carried by the events token', async () => {
      const setTelemetryUser = jest.spyOn(telemetry, 'setTelemetryUser');
      const { text: token } = await request(realApp).post('/presentation/events/token');
      const res = await request(realApp).get(`/presentation/events/${token}`);
      expect(res.status).toBe(200);
      expect(setTelemetryUser).toHaveBeenCalledWith('user-b');
      setTelemetryUser.mockRestore();
    });

    it('proxies a GET with the X-User-ID header', async () => {
      const res = await request(realApp).get('/presentation/download/job-1').set('X-User-ID', 'spoofed');
      expect(res.status).toBe(200);
      expect(seen).toHaveLength(1);
      expect(seen[0].url).toBe('/presentation/download/job-1');
      expect(seen[0].headers['x-user-id']).toBe('user-b');
    });
  });
});
