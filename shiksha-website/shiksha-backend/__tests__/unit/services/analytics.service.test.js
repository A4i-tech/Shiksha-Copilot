jest.mock('axios');

const loginResponse = (token = 'access-1') => ({
  data: { access_token: token },
  headers: { 'set-cookie': ['session=abc; Path=/; HttpOnly'] },
});
const csrfResponse = () => ({ data: { result: 'csrf-1' }, headers: { 'set-cookie': ['csrf=xyz; Path=/'] } });
const dbListResponse = (name = 'Analytics DB', id = 7) => ({ data: { result: [{ id: 1, database_name: 'Other' }, { id, database_name: name }] } });
const sqlResponse = (rows) => ({ data: { data: rows } });
const logins = (axios) => axios.post.mock.calls.filter(([url]) => url.endsWith('/security/login'));

describe('analytics service', () => {
  let axios;
  let service;

  // The Superset settings are read once, when the config module loads, so they are set before each load.
  const load = (env = {}) => {
    jest.resetModules();
    process.env.SUPERSET_URL = 'http://superset:8088';
    process.env.SUPERSET_ADMIN_USERNAME = 'admin';
    process.env.SUPERSET_ADMIN_PASSWORD = 'test-password';
    Object.entries(env).forEach(([name, value]) => (value === undefined ? delete process.env[name] : (process.env[name] = value)));
    axios = require('axios');
    axios.post.mockReset();
    axios.get.mockReset();
    service = require('../../../services/analytics.service');
  };

  beforeEach(() => load());

  function mockHappyPath(rows) {
    axios.post.mockImplementation((url) => {
      if (url.endsWith('/security/login')) return Promise.resolve(loginResponse());
      if (url.endsWith('/sqllab/execute/')) return Promise.resolve(sqlResponse(rows));
      if (url.endsWith('/security/guest_token/')) return Promise.resolve({ data: { token: 'guest-1' } });
      return Promise.reject(new Error(`unexpected POST ${url}`));
    });
    axios.get.mockImplementation((url) => {
      if (url.includes('/security/csrf_token/')) return Promise.resolve(csrfResponse());
      if (url.includes('/api/v1/database/')) return Promise.resolve(dbListResponse());
      return Promise.reject(new Error(`unexpected GET ${url}`));
    });
  }

  describe('isConfigured', () => {
    it('is true when URL, username and password are set', () => {
      expect(service.isConfigured()).toBe(true);
    });

    it.each(['SUPERSET_URL', 'SUPERSET_ADMIN_USERNAME', 'SUPERSET_ADMIN_PASSWORD'])('is false when %s is missing', (name) => {
      load({ [name]: undefined });
      expect(service.isConfigured()).toBe(false);
    });
  });

  describe('runSql', () => {
    it('logs in, finds the Analytics DB and returns the rows', async () => {
      mockHappyPath([{ value: '2026-10-22T01:00:00+00:00' }]);

      const rows = await service.runSql('SELECT 1');

      expect(rows).toEqual([{ value: '2026-10-22T01:00:00+00:00' }]);
      const sqlCall = axios.post.mock.calls.find(([url]) => url.endsWith('/sqllab/execute/'));
      expect(sqlCall[1]).toEqual({ database_id: 7, sql: 'SELECT 1', runAsync: false });
      expect(sqlCall[2].headers).toMatchObject({
        Authorization: 'Bearer access-1',
        'X-CSRFToken': 'csrf-1',
        Cookie: 'session=abc; csrf=xyz',
        Referer: 'http://superset:8088',
      });
      expect(sqlCall[2].timeout).toBe(30_000);
    });

    it('returns an empty list when the response has no data', async () => {
      mockHappyPath(undefined);
      expect(await service.runSql('SELECT 1')).toEqual([]);
    });

    it('reuses the admin session and the database id across calls', async () => {
      mockHappyPath([]);

      await service.runSql('SELECT 1');
      await service.runSql('SELECT 2');

      expect(logins(axios)).toHaveLength(1);
      expect(axios.get.mock.calls.filter(([url]) => url.includes('/api/v1/database/'))).toHaveLength(1);
      expect(axios.post.mock.calls.filter(([url]) => url.endsWith('/sqllab/execute/'))).toHaveLength(2);
    });

    it('logs in again and retries once when Superset answers 401', async () => {
      let sqlAttempts = 0;
      axios.post.mockImplementation((url) => {
        if (url.endsWith('/security/login')) return Promise.resolve(loginResponse(`access-${axios.post.mock.calls.length}`));
        if (url.endsWith('/sqllab/execute/')) {
          sqlAttempts += 1;
          if (sqlAttempts === 1) return Promise.reject({ response: { status: 401 } });
          return Promise.resolve(sqlResponse([{ value: 'ok' }]));
        }
        return Promise.reject(new Error(`unexpected POST ${url}`));
      });
      axios.get.mockImplementation((url) => (url.includes('/csrf_token/') ? Promise.resolve(csrfResponse()) : Promise.resolve(dbListResponse())));

      const rows = await service.runSql('SELECT 1');

      expect(rows).toEqual([{ value: 'ok' }]);
      expect(sqlAttempts).toBe(2);
      expect(logins(axios)).toHaveLength(2);
    });

    it('does not retry on errors other than 401', async () => {
      axios.post.mockImplementation((url) => {
        if (url.endsWith('/security/login')) return Promise.resolve(loginResponse());
        return Promise.reject({ response: { status: 500 }, message: 'boom' });
      });
      axios.get.mockImplementation((url) => (url.includes('/csrf_token/') ? Promise.resolve(csrfResponse()) : Promise.resolve(dbListResponse())));

      await expect(service.runSql('SELECT 1')).rejects.toMatchObject({ message: 'boom' });
      expect(axios.post.mock.calls.filter(([url]) => url.endsWith('/sqllab/execute/'))).toHaveLength(1);
    });

    it('fails clearly when the Analytics DB is not registered in Superset', async () => {
      mockHappyPath([]);
      axios.get.mockImplementation((url) => (url.includes('/csrf_token/') ? Promise.resolve(csrfResponse()) : Promise.resolve(dbListResponse('Something else'))));

      await expect(service.runSql('SELECT 1')).rejects.toThrow('Analytics DB not found in Superset');
    });

    it('fails when the login returns no token', async () => {
      axios.post.mockResolvedValue({ data: {}, headers: {} });
      await expect(service.runSql('SELECT 1')).rejects.toThrow('no token returned');
    });

    it('fails when Superset returns no CSRF token', async () => {
      axios.post.mockResolvedValue(loginResponse());
      axios.get.mockResolvedValue({ data: {}, headers: {} });
      await expect(service.runSql('SELECT 1')).rejects.toThrow('Failed to get CSRF token from Superset');
    });
  });

  describe('createGuestToken', () => {
    const payload = { user: { username: 'u1' }, resources: [{ type: 'dashboard', id: 'd1' }], rls: [] };

    it('posts the payload with the admin session and returns the token', async () => {
      mockHappyPath([]);

      const token = await service.createGuestToken(payload);

      expect(token).toBe('guest-1');
      const call = axios.post.mock.calls.find(([url]) => url.endsWith('/api/v1/security/guest_token/'));
      expect(call[1]).toBe(payload);
      expect(call[2]).toMatchObject({
        timeout: 10_000,
        headers: { Authorization: 'Bearer access-1', 'X-CSRFToken': 'csrf-1', Cookie: 'session=abc; csrf=xyz', Referer: 'http://superset:8088' },
      });
    });

    it('logs in again and retries once when the admin session has expired', async () => {
      let attempts = 0;
      axios.post.mockImplementation((url) => {
        if (url.endsWith('/security/login')) return Promise.resolve(loginResponse(`access-${logins(axios).length + 1}`));
        attempts += 1;
        return attempts === 1 ? Promise.reject({ response: { status: 401 } }) : Promise.resolve({ data: { token: 'guest-2' } });
      });
      axios.get.mockResolvedValue(csrfResponse());

      expect(await service.createGuestToken(payload)).toBe('guest-2');
      expect(attempts).toBe(2);
      expect(logins(axios)).toHaveLength(2);
    });

    it('does not retry when the retry fails again', async () => {
      axios.post.mockImplementation((url) => (url.endsWith('/security/login')
        ? Promise.resolve(loginResponse())
        : Promise.reject({ response: { status: 401 } })));
      axios.get.mockResolvedValue(csrfResponse());

      await expect(service.createGuestToken(payload)).rejects.toMatchObject({ response: { status: 401 } });
      expect(axios.post.mock.calls.filter(([url]) => url.endsWith('/guest_token/'))).toHaveLength(2);
    });

    it('fails when the response carries no token', async () => {
      mockHappyPath([]);
      axios.post.mockImplementation((url) => (url.endsWith('/security/login') ? Promise.resolve(loginResponse()) : Promise.resolve({ data: {} })));

      await expect(service.createGuestToken(payload)).rejects.toThrow('No token in Superset guest_token response');
    });
  });

  describe('restGet', () => {
    it('returns the result of a GET on the Superset REST API', async () => {
      mockHappyPath([]);
      axios.get.mockImplementation((url) => (url.includes('/csrf_token/')
        ? Promise.resolve(csrfResponse())
        : Promise.resolve({ data: { result: [{ id: 5 }] } })));

      expect(await service.restGet('/dashboard/5/charts')).toEqual([{ id: 5 }]);
      expect(axios.get).toHaveBeenLastCalledWith(
        'http://superset:8088/api/v1/dashboard/5/charts',
        { headers: { Authorization: 'Bearer access-1' }, timeout: 10_000 },
      );
    });

    it('logs in again and retries once when Superset answers 401', async () => {
      axios.post.mockResolvedValue(loginResponse());
      let reads = 0;
      axios.get.mockImplementation((url) => {
        if (url.includes('/csrf_token/')) return Promise.resolve(csrfResponse());
        reads += 1;
        return reads === 1 ? Promise.reject({ response: { status: 401 } }) : Promise.resolve({ data: { result: 'ok' } });
      });

      expect(await service.restGet('/dashboard/')).toBe('ok');
      expect(logins(axios)).toHaveLength(2);
    });
  });

  describe('getEmbeddedChartNames', () => {
    const mockEmbedded = (impl) => {
      axios.post.mockResolvedValue(loginResponse());
      axios.get.mockImplementation((url) => (url.includes('/csrf_token/') ? Promise.resolve(csrfResponse()) : impl(url)));
    };

    it('returns the chart names of the dashboard embedded under the uuid', async () => {
      mockEmbedded((url) => Promise.resolve({
        data: { result: url.includes('/embedded_dashboard/') ? { dashboard_id: 10 } : [{ slice_name: 'A' }, { slice_name: 'B' }] },
      }));

      expect(await service.getEmbeddedChartNames('uuid-1')).toEqual(['A', 'B']);
      expect(axios.get.mock.calls.map(([url]) => url)).toEqual(expect.arrayContaining([
        'http://superset:8088/api/v1/embedded_dashboard/uuid-1',
        'http://superset:8088/api/v1/dashboard/10/charts',
      ]));
    });

    it('returns null when Superset does not know the uuid', async () => {
      mockEmbedded(() => Promise.reject({ response: { status: 404 } }));
      expect(await service.getEmbeddedChartNames('missing')).toBeNull();
    });

    it('rethrows a 404 from the login instead of calling the uuid unknown', async () => {
      axios.post.mockRejectedValue({ response: { status: 404 }, message: 'wrong SUPERSET_URL' });

      await expect(service.getEmbeddedChartNames('uuid-1')).rejects.toMatchObject({ message: 'wrong SUPERSET_URL' });
    });

    it('rethrows any other error', async () => {
      mockEmbedded(() => Promise.reject({ response: { status: 500 }, message: 'boom' }));
      await expect(service.getEmbeddedChartNames('uuid-1')).rejects.toMatchObject({ message: 'boom' });
    });
  });
});
