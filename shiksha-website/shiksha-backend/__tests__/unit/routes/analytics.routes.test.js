// Real route, controller and manager. The mocks stand in for the edges: auth, the analytics service, MongoDB DAOs and board sync.
// Real field chart keys: the viewer header reads them through the permission config.
const FIELD_CHARTS = ['content_type_mix', 'active_inactive_users'];
const assignment = (name, scopeType, chartKeys, dep = null) => ({
  role: { name, scopeType, isDeleted: false, permissions: ['analytics.view', ...chartKeys.map((key) => `analytics.chart.${key}`)] },
  dep,
});

jest.mock('../../../middlewares/auth.js', () => ({
  isAuthenticated: (req, res, next) => {
    req.user = global.testUser || { _id: 'user-1', identity: { name: 'Test Leader' }, roles: [assignment('Super Admin', 'GLOBAL', FIELD_CHARTS)] };
    req.permissions = global.testPermissions || [];
    next();
  },
  requirePermission: () => (req, res, next) => next(),
  requireUnscopedPermission: (permission) => (req, res, next) => {
    global.testUnscopedPermission = permission;
    if (global.testBlockUnscoped) return res.status(403).json({ success: false, message: 'Access Denied!' });
    next();
  },
}));
jest.mock('../../../helper/dashboard.sync.js', () => ({ refreshBoards: jest.fn().mockResolvedValue() }));
jest.mock('../../../dao/dashboard.config.dao.js', () => class {
  findAllBoards() { return Promise.resolve(global.testBoards); }
});
jest.mock('../../../dao/audit.log.dao.js', () => class {
  create(entry) { return global.auditCreate(entry); }
});
jest.mock('../../../helper/permission.helper.js', () => ({ ...jest.requireActual('../../../helper/permission.helper.js'), getPermission: jest.fn() }));
jest.mock('../../../dao/school.dao.js', () => class {
  getByIds() { return global.testSchoolsError ? Promise.reject(global.testSchoolsError) : Promise.resolve(global.testSchools || {}); }
});
jest.mock('../../../services/analytics.service.js', () => ({
  isConfigured: jest.fn(),
  runSql: jest.fn(),
  createGuestToken: jest.fn(),
  getEmbeddedChartNames: jest.fn(),
  restGet: jest.fn(),
}));
jest.mock('../../../helper/dashboard.boards.js', () => ({ ...jest.requireActual('../../../helper/dashboard.boards.js'), saveBoard: jest.fn() }));
jest.mock('../../../config/loggers.js', () => ({ error: jest.fn(), warn: jest.fn(), info: jest.fn() }));

const express = require('express');
const request = require('supertest');

const charts = (...keys) => [{ permission: 'analytics.view' }, ...keys.map((key) => ({ permission: `analytics.chart.${key}` }))];

describe('analytics routes', () => {
  let service;
  let boardsHelper;
  let getPermission;
  let app;
  let consoleSpy;

  beforeEach(() => {
    jest.resetModules();
    delete global.testBlockUnscoped;
    delete global.testSchools;
    delete global.testSchoolsError;
    delete global.testUser;
    global.auditCreate = jest.fn().mockResolvedValue({});
    global.testBoards = [
      { boardKey: 'full', chartKeys: ['a', 'b', 'c'], desktopUuid: 'full-d', mobileUuid: 'full-m' },
      { boardKey: 'field', chartKeys: ['a'], desktopUuid: 'field-d', mobileUuid: 'field-m' },
    ];
    global.testPermissions = charts('a', 'b', 'c');
    process.env.SUPERSET_URL = 'http://superset:8088';
    service = require('../../../services/analytics.service.js');
    boardsHelper = require('../../../helper/dashboard.boards.js');
    ({ getPermission } = require('../../../helper/permission.helper.js'));
    service.isConfigured.mockReturnValue(true);
    boardsHelper.saveBoard.mockResolvedValue({ boardKey: 'field', inserted: true, skippedRoles: [] });
    consoleSpy = [jest.spyOn(console, 'error').mockImplementation(() => {}), jest.spyOn(console, 'warn').mockImplementation(() => {})];
    app = express();
    app.use(express.json());
    app.use('/api', require('../../../routes/analytics.routes.js'));
    app.use(require('../../../middlewares/error.middleware.js'));
  });

  afterEach(() => consoleSpy.forEach((spy) => spy.mockRestore()));

  describe('GET /analytics/sync-status', () => {
    it('returns the ETL last sync time read from etl_metadata', async () => {
      service.runSql.mockResolvedValue([{ value: '2026-10-22T01:18:27.296664+00:00' }]);

      const res = await request(app).get('/api/analytics/sync-status');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: true, message: expect.any(String), data: { lastSyncAt: '2026-10-22T01:18:27.296664+00:00' } });
      expect(service.runSql).toHaveBeenCalledTimes(1);
      expect(service.runSql.mock.calls[0][0]).toMatch(/FROM etl_metadata WHERE key = 'etl_last_sync'/);
    });

    it('returns null when the ETL has never recorded a sync', async () => {
      service.runSql.mockResolvedValue([]);

      const res = await request(app).get('/api/analytics/sync-status');

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ lastSyncAt: null });
    });

    it('returns 503 with a readable message, without querying, when analytics is not configured', async () => {
      service.isConfigured.mockReturnValue(false);

      const res = await request(app).get('/api/analytics/sync-status');

      expect(res.status).toBe(503);
      expect(res.body).toEqual({ success: false, message: expect.stringContaining('not set up'), data: null });
      expect(service.runSql).not.toHaveBeenCalled();
    });

    it('returns 503 with a readable message when the query times out', async () => {
      service.runSql.mockRejectedValue(Object.assign(new Error('timeout of 30000ms exceeded'), { code: 'ECONNABORTED' }));

      const res = await request(app).get('/api/analytics/sync-status');

      expect(res.status).toBe(503);
      expect(res.body).toEqual({ success: false, message: expect.stringContaining('took too long'), data: null });
    });

    it('writes the URL, status and response body of a failed Superset call into the log message', async () => {
      service.runSql.mockRejectedValue(Object.assign(new Error('Request failed with status code 500'), {
        config: { url: 'http://superset:8088/api/v1/sqllab/execute/' },
        response: { status: 500, data: { message: 'relation does not exist' } },
      }));

      await request(app).get('/api/analytics/sync-status');

      expect(require('../../../config/loggers.js').error).toHaveBeenCalledWith(
        '[analytics] sync-status failed: Request failed with status code 500 (url=http://superset:8088/api/v1/sqllab/execute/, status=500, body={"message":"relation does not exist"})',
      );
    });

    it('returns 500 with a readable message when the query fails', async () => {
      service.runSql.mockRejectedValue(new Error('Superset down'));

      const res = await request(app).get('/api/analytics/sync-status');

      expect(res.status).toBe(500);
      expect(res.body).toEqual({ success: false, message: expect.stringContaining('last updated'), data: null });
      expect(res.body.message).not.toContain('Superset down');
    });
  });

  describe('GET /analytics/district-drill', () => {
    it('rejects a missing district', async () => {
      const res = await request(app).get('/api/analytics/district-drill');
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ success: false, message: expect.stringContaining('district'), data: null });
    });

    it('returns 503 with a readable message, without querying, when analytics is not configured', async () => {
      service.isConfigured.mockReturnValue(false);
      getPermission.mockReturnValue([{ scopeType: 'GLOBAL' }]);

      const res = await request(app).get('/api/analytics/district-drill').query({ district: 'Nizamabad' });

      expect(res.status).toBe(503);
      expect(res.body.message).toMatch(/not set up/);
      expect(service.runSql).not.toHaveBeenCalled();
    });

    it('rejects a blank district', async () => {
      expect((await request(app).get('/api/analytics/district-drill').query({ district: '   ' })).status).toBe(400);
    });

    it('rejects a district name with unsafe characters', async () => {
      const res = await request(app).get('/api/analytics/district-drill').query({ district: "x'; DROP TABLE y;--" });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/not allowed/);
      expect(service.runSql).not.toHaveBeenCalled();
    });

    it('returns block counts from the analytics SQL', async () => {
      getPermission.mockReturnValue([{ scopeType: 'GLOBAL' }]);
      service.runSql.mockResolvedValue([
        { block_name: 'Bodhan', lp_count: '339' },
        { block_name: 'Nandipet', lp_count: 333 },
      ]);

      const res = await request(app).get('/api/analytics/district-drill').query({ district: ' Nizamabad ' });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        success: true,
        message: expect.any(String),
        data: { district: 'Nizamabad', blocks: [{ name: 'Bodhan', lpCount: 339 }, { name: 'Nandipet', lpCount: 333 }] },
      });
      expect(service.runSql.mock.calls[0][0]).toMatch(/d\.name = 'Nizamabad'/);
    });

    it('restricts the query to nothing for a user with no data scope', async () => {
      getPermission.mockReturnValue([{ scopeType: 'UNBOUND' }]);
      service.runSql.mockResolvedValue([]);

      const res = await request(app).get('/api/analytics/district-drill').query({ district: 'Nizamabad' });

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ district: 'Nizamabad', blocks: [] });
      expect(service.runSql.mock.calls[0][0]).toMatch(/AND \(FALSE\)/);
    });

    it('limits the query to the scope of the user', async () => {
      getPermission.mockReturnValue([{ scopeType: 'SCHOOL', dep: 'school-1' }]);
      service.runSql.mockResolvedValue([]);

      await request(app).get('/api/analytics/district-drill').query({ district: 'Nizamabad' });

      expect(service.runSql.mock.calls[0][0]).toMatch(/AND \(du\.user_id IN \(SELECT user_id FROM dim_users WHERE school_id IN .*source_id = 'school-1'/);
    });

    it('returns 500 with a readable message when the query fails', async () => {
      getPermission.mockReturnValue([{ scopeType: 'GLOBAL' }]);
      service.runSql.mockRejectedValue(new Error('Superset down'));

      const res = await request(app).get('/api/analytics/district-drill').query({ district: 'Nizamabad' });

      expect(res.status).toBe(500);
      expect(res.body).toEqual({ success: false, message: expect.stringContaining('block data'), data: null });
    });

    it('returns 503 when the query times out', async () => {
      getPermission.mockReturnValue([{ scopeType: 'GLOBAL' }]);
      service.runSql.mockRejectedValue(Object.assign(new Error('timeout'), { code: 'ECONNABORTED' }));

      expect((await request(app).get('/api/analytics/district-drill').query({ district: 'Nizamabad' })).status).toBe(503);
    });
  });

  describe('POST /analytics/guest-token', () => {
    const payload = () => service.createGuestToken.mock.calls[0][0];
    const resourceIds = () => payload().resources.map((r) => r.id);

    beforeEach(() => service.createGuestToken.mockResolvedValue('guest-token-1'));

    it('lists only the full board for a user who holds every chart', async () => {
      getPermission.mockReturnValue([{ scopeType: 'GLOBAL' }]);

      const res = await request(app).post('/api/analytics/guest-token');

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        success: true,
        data: { token: 'guest-token-1', dashboardUuid: 'full-d', mobileDashboardUuid: 'full-m', supersetUrl: 'http://superset:8088' },
      });
      expect(resourceIds()).toEqual(['full-d', 'full-m']);
    });

    it('sends the user name, the resources and no RLS for a GLOBAL viewer', async () => {
      getPermission.mockReturnValue([{ scopeType: 'GLOBAL' }]);
      global.testUser = { _id: 'user-1', identity: { name: 'Asha Rao Kumar' }, roles: [assignment('Super Admin', 'GLOBAL', FIELD_CHARTS)] };

      await request(app).post('/api/analytics/guest-token');

      expect(payload()).toEqual({
        user: { username: 'user-1', first_name: 'Asha', last_name: 'Rao Kumar' },
        resources: [{ type: 'dashboard', id: 'full-d' }, { type: 'dashboard', id: 'full-m' }],
        rls: [],
      });
    });

    it('sends the RLS clause of a scoped viewer', async () => {
      getPermission.mockReturnValue([{ scopeType: 'SCHOOL', dep: 's1' }]);

      await request(app).post('/api/analytics/guest-token');

      expect(payload().rls).toEqual([{
        clause: "(user_id IN (SELECT user_id FROM dim_users WHERE school_id IN (SELECT school_id FROM dim_schools WHERE source_id = 's1')))",
      }]);
    });

    it('names a user with no name "User"', async () => {
      getPermission.mockReturnValue([{ scopeType: 'GLOBAL' }]);
      global.testUser = { _id: 'user-1', identity: {}, roles: [assignment('Super Admin', 'GLOBAL', FIELD_CHARTS)] };

      await request(app).post('/api/analytics/guest-token');

      expect(payload().user).toEqual({ username: 'user-1', first_name: 'User', last_name: '' });
    });

    it('returns the viewer header, built from the roles of the user and the board that is shown', async () => {
      global.testBoards = [{ boardKey: 'full', chartKeys: FIELD_CHARTS, desktopUuid: 'full-d', mobileUuid: null }];
      global.testPermissions = charts(...FIELD_CHARTS);
      getPermission.mockReturnValue([{ scopeType: 'GLOBAL' }]);

      const res = await request(app).post('/api/analytics/guest-token');

      expect(res.body.data.viewer).toEqual({ name: 'Test Leader', roles: ['Super Admin'], areas: [], global: true });
      expect(res.body.data.mobileDashboardUuid).toBeNull();
    });

    it('names only the roles that hold a chart of the field board when the user holds one chart', async () => {
      global.testBoards = [{ boardKey: 'field', chartKeys: [FIELD_CHARTS[0]], desktopUuid: 'field-d', mobileUuid: null }];
      global.testPermissions = charts(FIELD_CHARTS[0]);
      global.testUser = {
        _id: 'user-1',
        identity: { name: 'Test Leader' },
        roles: [assignment('Head Master', 'SCHOOL', [FIELD_CHARTS[0]], 's1'), assignment('Auditor', 'DISTRICT', [FIELD_CHARTS[1]], { state: 'Telangana', district: 'Vikarabad' })],
      };
      global.testSchools = { s1: { name: 'ZPHS THORMAMIDI', state: 'Telangana', district: 'Vikarabad', block: 'Vikarabad' } };
      getPermission.mockReturnValue([{ scopeType: 'SCHOOL', dep: 's1' }]);

      const res = await request(app).post('/api/analytics/guest-token');

      expect(res.body.data.viewer).toEqual({
        name: 'Test Leader',
        roles: ['Head Master'],
        areas: ['Telangana / Vikarabad / Vikarabad / ZPHS THORMAMIDI', 'Telangana / Vikarabad'],
        global: false,
      });
    });

    it('syncs the boards once more when none holds the charts, then uses the new board', async () => {
      const { refreshBoards } = require('../../../helper/dashboard.sync.js');
      global.testBoards = [];
      refreshBoards.mockImplementation(async (retryNow) => {
        if (retryNow) global.testBoards = [{ boardKey: 'full', chartKeys: ['a', 'b', 'c'], desktopUuid: 'full-d', mobileUuid: 'full-m' }];
      });
      getPermission.mockReturnValue([{ scopeType: 'GLOBAL' }]);

      const res = await request(app).post('/api/analytics/guest-token');

      expect(res.status).toBe(200);
      expect(refreshBoards.mock.calls).toEqual([[], [true]]);
      expect(resourceIds()).toEqual(['full-d', 'full-m']);
    });

    it('lists only the field board for a user who holds one chart', async () => {
      global.testPermissions = charts('a');
      getPermission.mockReturnValue([{ scopeType: 'GLOBAL' }]);

      const res = await request(app).post('/api/analytics/guest-token');

      expect(res.status).toBe(200);
      expect(resourceIds()).toEqual(['field-d', 'field-m']);
    });

    it('writes an audit entry through the audit log DAO', async () => {
      getPermission.mockReturnValue([{ scopeType: 'GLOBAL' }]);

      await request(app).post('/api/analytics/guest-token');

      expect(global.auditCreate).toHaveBeenCalledWith({ eventType: 'Dashboard Token', status: 'success', userId: 'user-1', name: 'Test Leader' });
    });

    it('still returns the token when the audit entry cannot be written', async () => {
      getPermission.mockReturnValue([{ scopeType: 'GLOBAL' }]);
      global.auditCreate.mockRejectedValue(new Error('mongo down'));

      const res = await request(app).post('/api/analytics/guest-token');

      expect(res.status).toBe(200);
      expect(require('../../../config/loggers.js').error).toHaveBeenCalledWith(expect.stringContaining('audit log failed: mongo down'));
    });

    it('returns 403 and asks for no token when the user holds no chart', async () => {
      global.testPermissions = charts();
      getPermission.mockReturnValue([{ scopeType: 'GLOBAL' }]);

      const res = await request(app).post('/api/analytics/guest-token');

      expect(res.status).toBe(403);
      expect(res.body).toEqual({ success: false, message: expect.stringContaining('do not have access to any dashboard charts'), data: null });
      expect(service.createGuestToken).not.toHaveBeenCalled();
    });

    it('returns 503 and asks for no token when no board holds the charts', async () => {
      global.testPermissions = charts('b');
      getPermission.mockReturnValue([{ scopeType: 'GLOBAL' }]);

      const res = await request(app).post('/api/analytics/guest-token');

      expect(res.status).toBe(503);
      expect(res.body.message).toMatch(/No dashboard board holds your charts/);
      expect(service.createGuestToken).not.toHaveBeenCalled();
    });

    it('returns 503 with a readable message when analytics is not configured', async () => {
      service.isConfigured.mockReturnValue(false);

      const res = await request(app).post('/api/analytics/guest-token');

      expect(res.status).toBe(503);
      expect(res.body.message).toMatch(/not set up/);
      expect(service.createGuestToken).not.toHaveBeenCalled();
    });

    it('returns 503 with a readable message when Superset times out', async () => {
      getPermission.mockReturnValue([{ scopeType: 'GLOBAL' }]);
      service.createGuestToken.mockRejectedValue(Object.assign(new Error('timeout'), { code: 'ECONNABORTED' }));

      const res = await request(app).post('/api/analytics/guest-token');

      expect(res.status).toBe(503);
      expect(res.body).toEqual({ success: false, message: expect.stringContaining('took too long'), data: null });
    });

    it.each([
      ['reading the boards', () => { global.testBoards = null; }],
      ['building the viewer header', () => { global.testSchoolsError = new Error('mongo down'); }],
    ])('returns 500 with a readable message when %s fails', async (step, breakIt) => {
      breakIt();
      getPermission.mockReturnValue([{ scopeType: 'GLOBAL' }]);

      const res = await request(app).post('/api/analytics/guest-token');

      expect(res.status).toBe(500);
      expect(res.body).toEqual({ success: false, message: 'Could not open the dashboard. Try again.', data: null });
    });

    it('returns 500 with a readable message when Superset fails', async () => {
      getPermission.mockReturnValue([{ scopeType: 'GLOBAL' }]);
      service.createGuestToken.mockRejectedValue(Object.assign(new Error('Request failed with status code 500'), { response: { status: 500 } }));

      const res = await request(app).post('/api/analytics/guest-token');

      expect(res.status).toBe(500);
      expect(res.body).toEqual({ success: false, message: 'Could not open the dashboard. Try again.', data: null });
    });
  });

  describe('PUT /superset/boards', () => {
    const validBoard = {
      boardKey: 'field',
      chartKeys: ['active_inactive_users'],
      desktopUuid: '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e',
      mobileUuid: '7a1d2c3b-4e5f-4a6b-9c8d-0e1f2a3b4c5d',
    };

    it('is guarded by unscoped role.manage', async () => {
      await request(app).put('/api/superset/boards').send(validBoard);

      expect(global.testUnscopedPermission).toBe('role.manage');
    });

    it('rejects a caller without unscoped role.manage with 403', async () => {
      global.testBlockUnscoped = true;
      const res = await request(app).put('/api/superset/boards').send(validBoard);
      expect(res.status).toBe(403);
      expect(res.body).toEqual({ success: false, message: 'Access Denied!' });
      expect(boardsHelper.saveBoard).not.toHaveBeenCalled();
    });

    it('returns 503 with a readable message when analytics is not configured', async () => {
      service.isConfigured.mockReturnValue(false);
      getPermission.mockReturnValue([{ permission: 'role.delegate' }]);

      const res = await request(app).put('/api/superset/boards').send(validBoard);

      expect(res.status).toBe(503);
      expect(res.body.message).toMatch(/not set up/);
      expect(service.getEmbeddedChartNames).not.toHaveBeenCalled();
      expect(boardsHelper.saveBoard).not.toHaveBeenCalled();
    });

    it('rejects an invalid body with 400', async () => {
      const res = await request(app).put('/api/superset/boards').send({ ...validBoard, desktopUuid: 'not-a-uuid' });
      expect(res.status).toBe(400);
      expect(boardsHelper.saveBoard).not.toHaveBeenCalled();
    });

    it('rejects with 403 when the user grants charts they do not hold and lacks role.delegate', async () => {
      global.testPermissions = [{ permission: 'analytics.view' }];
      getPermission.mockReturnValue(null);
      const res = await request(app).put('/api/superset/boards').send(validBoard);
      expect(res.status).toBe(403);
      expect(res.body.message).toContain('You cannot grant permissions you do not hold: analytics.chart.active_inactive_users');
      expect(boardsHelper.saveBoard).not.toHaveBeenCalled();
    });

    it('rejects with 422 when the UUID is not an embedded dashboard', async () => {
      getPermission.mockReturnValue([{ permission: 'role.delegate' }]);
      service.getEmbeddedChartNames.mockResolvedValue(null);

      const res = await request(app).put('/api/superset/boards').send(validBoard);
      expect(res.status).toBe(422);
      expect(res.body.message).toContain('is not an embedded Superset dashboard');
      expect(boardsHelper.saveBoard).not.toHaveBeenCalled();
    });

    it('rejects with 422 when the dashboard chart names do not match the chart keys', async () => {
      getPermission.mockReturnValue([{ permission: 'role.delegate' }]);
      service.getEmbeddedChartNames.mockResolvedValue(['Mismatched Slice Name']);

      const res = await request(app).put('/api/superset/boards').send(validBoard);
      expect(res.status).toBe(422);
      expect(res.body.message).toContain('The Superset dashboard does not match the board charts');
      expect(boardsHelper.saveBoard).not.toHaveBeenCalled();
    });

    it('saves the board, writes the audit entry and returns the envelope on the happy path', async () => {
      getPermission.mockReturnValue([{ permission: 'role.delegate' }]);
      service.getEmbeddedChartNames.mockResolvedValue(['Active / Inactive Users']);

      const res = await request(app).put('/api/superset/boards').send(validBoard);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: true, message: expect.any(String), data: { boardKey: 'field', inserted: true, skippedRoles: [] } });
      expect(service.getEmbeddedChartNames.mock.calls.map(([uuid]) => uuid)).toEqual([validBoard.desktopUuid, validBoard.mobileUuid]);
      expect(boardsHelper.saveBoard).toHaveBeenCalledWith(expect.objectContaining({ boardKey: 'field' }));
      expect(global.auditCreate).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'Dashboard Board Save', status: 'success' }));
    });

    it('returns 500 with a readable message when the write fails', async () => {
      getPermission.mockReturnValue([{ permission: 'role.delegate' }]);
      service.getEmbeddedChartNames.mockResolvedValue(['Active / Inactive Users']);
      boardsHelper.saveBoard.mockRejectedValue(new Error('mongo down'));

      const res = await request(app).put('/api/superset/boards').send(validBoard);

      expect(res.status).toBe(500);
      expect(res.body).toEqual({ success: false, message: 'Failed to save the dashboard board. Try again.', data: null });
    });
  });
});
