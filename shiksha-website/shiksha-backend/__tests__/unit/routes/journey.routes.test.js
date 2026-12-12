const express = require('express');
const request = require('supertest');

const mockValidateOtp = jest.fn();
jest.mock('../../../managers/auth.manager', () => jest.fn().mockImplementation(() => ({ validateOtp: mockValidateOtp })));
jest.mock('../../../middlewares/auth.js', () => ({
  isAuthenticated: (req, res, next) => {
    if (req.headers.authorization === 'bad') return res.status(401).json({ success: false, message: 'Session Expired!' });
    req.seenAuthorization = req.headers.authorization;
    req.user = { toObject: () => ({ _id: 'u1', identity: { name: 'Krishna', phone: '9000000001' }, profiles: { teacher: { classes: [] } }, otp: 'secret', roles: [] }) };
    req.permissions = [{ permission: 'agentic.journey.use', scopeType: 'SCHOOL', dep: { toString: () => 'school-1' } }];
    next();
  },
}));

const journeyRoutes = require('../../../routes/journey.routes.js');

const app = express();
app.use(express.json());
app.use('/api', journeyRoutes);

const login = (body) => request(app).post('/api/journey/login').send(body);
const GRANT = { permission: 'agentic.journey.use', scopeType: 'SCHOOL', dep: 'school-1' };

beforeEach(() => mockValidateOtp.mockReset());

describe('POST /api/journey/login', () => {
  it.each([
    [{ identifier: '900000000', secret: '1234' }],
    [{ identifier: '9000000001', secret: '12345' }],
    [{ identifier: '9000000001', secret: 'Test@123' }],
    [{ identifier: 'a@b.com', secret: '1234' }],
    [{}],
  ])('rejects a credential that cannot be a Shiksha one without touching an account: %j', async (body) => {
    const res = await login(body);
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ success: false, message: 'Invalid credentials' });
    expect(mockValidateOtp).not.toHaveBeenCalled();
  });

  it('returns only the contract shape, with the grants and their scope', async () => {
    mockValidateOtp.mockResolvedValue({
      success: true,
      data: {
        token: 'jwt',
        user: { _id: 'u1', identity: { name: 'Krishna', phone: '9000000001' }, profiles: { teacher: { classes: [] } }, otp: 'x', loginAttempts: [1] },
        permissions: [{ permission: 'agentic.journey.use', scopeType: 'SCHOOL', dep: 'school-1' }],
      },
    });
    const res = await login({ identifier: '9000000001', secret: '1234' });
    expect(res.status).toBe(200);
    expect(res.body.data.user).toEqual({ id: 'u1', name: 'Krishna', phone: '9000000001', profile: { teacher: { classes: [] } } });
    expect(res.body.data.permissions).toEqual([GRANT]);
    expect(JSON.stringify(res.body)).not.toMatch(/otp|loginAttempts|recovery/);
  });

  it('answers every failure the same way, whether the account exists or not', async () => {
    for (const message of ['Account does not exist!', 'PIN not found', 'Invalid PIN']) {
      mockValidateOtp.mockResolvedValue({ success: false, message, data: null });
      const res = await login({ identifier: '9000000001', secret: '1234' });
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ success: false, message: 'Invalid credentials' });
    }
  });

  it('maps a timed lock to 429 with Retry-After, the hard lock to 423, and CAPTCHA to 403', async () => {
    mockValidateOtp.mockResolvedValueOnce({ success: false, code: 'LOGIN_LOCKED', message: 'Try later', data: { retryAfterSeconds: 300 } });
    let res = await login({ identifier: '9000000001', secret: '1234' });
    expect(res.status).toBe(429);
    expect(res.headers['retry-after']).toBe('300');

    mockValidateOtp.mockResolvedValueOnce({ success: false, code: 'LOGIN_LOCKED', message: 'Contact an administrator', data: null });
    res = await login({ identifier: '9000000001', secret: '1234' });
    expect(res.status).toBe(423);
    expect(res.headers['retry-after']).toBeUndefined();

    mockValidateOtp.mockResolvedValueOnce({ success: false, code: 'CAPTCHA_REQUIRED', message: 'Complete the CAPTCHA', data: null });
    res = await login({ identifier: '9000000001', secret: '1234' });
    expect(res.status).toBe(403);
  });

  it('passes a CAPTCHA token through when the client has one', async () => {
    mockValidateOtp.mockResolvedValue({ success: false, message: 'Invalid PIN', data: null });
    await login({ identifier: '9000000001', secret: '1234', captchaToken: 'tok' });
    expect(mockValidateOtp).toHaveBeenCalledWith({ body: { phone: '9000000001', otp: '1234', captchaToken: 'tok' } });
  });
});

describe('GET /api/journey/me and POST /api/journey/logout', () => {
  it('accepts a Bearer token and hands the bare token to the existing middleware', async () => {
    const res = await request(app).get('/api/journey/me').set('Authorization', 'Bearer abc.def');
    expect(res.status).toBe(200);
    expect(res.body.data.user).toEqual({ id: 'u1', name: 'Krishna', phone: '9000000001', profile: { teacher: { classes: [] } } });
    expect(res.body.data.permissions).toEqual([GRANT]);
    expect(JSON.stringify(res.body)).not.toMatch(/otp|roles/);
  });

  it('still accepts a raw token, and refuses a bad one', async () => {
    expect((await request(app).get('/api/journey/me').set('Authorization', 'abc.def')).status).toBe(200);
    expect((await request(app).get('/api/journey/me').set('Authorization', 'Bearer bad')).status).toBe(401);
  });

  it('logout checks the token and returns success', async () => {
    expect((await request(app).post('/api/journey/logout').set('Authorization', 'Bearer abc')).body).toEqual({ success: true });
    expect((await request(app).post('/api/journey/logout').set('Authorization', 'Bearer bad')).status).toBe(401);
  });
});

describe('agentic.journey.use', () => {
  const roles = require('../../../config/builtin_roles.json');
  const list = Array.isArray(roles) ? roles : roles.roles;
  const permissions = require('../../../config/permissions.json');
  const perms = Array.isArray(permissions) ? permissions : permissions.permissions;

  it('is a SCHOOL permission', () => {
    expect(perms.find((p) => p.name === 'agentic.journey.use').scopes).toEqual(['SCHOOL']);
  });

  it('is granted to the Teacher and Power Teacher roles, and no other built-in role', () => {
    expect(list.filter((r) => (r.permissions || []).includes('agentic.journey.use')).map((r) => r.name)).toEqual(['Teacher', 'Power Teacher']);
  });
});
