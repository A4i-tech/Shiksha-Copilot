import http from 'k6/http';
import { check, sleep } from 'k6';

// K6_SMOKE=1: short run with loose thresholds, for every PR.
const smoke = !!__ENV.K6_SMOKE;

export const options = {
  stages: smoke
    ? [{ duration: '15s', target: 5 }]
    : [
        { duration: '30s', target: 20 },
        { duration: '1m', target: 20 },
        { duration: '30s', target: 0 },
      ],
  thresholds: {
    http_req_duration: [smoke ? 'p(95)<=5000' : 'p(95)<=2000'],
    http_req_failed: [smoke ? 'rate<=0.05' : 'rate<=0.01'],
  },
};

export function setup() {
  const login = http.post(
    `${__ENV.FRONTEND_URL}/api/auth/validate-otp`,
    JSON.stringify({ phone: __ENV.TEST_USER_PHONE, otp: __ENV.TEST_USER_OTP }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  check(login, { 'login 200': (r) => r.status === 200 });
  return { token: login.status === 200 ? login.json('data.token') : '' };
}

export default function (data) {
  const baseUrl = __ENV.FRONTEND_URL;

  check(http.get(`${baseUrl}/health.json`), { 'health 200': (r) => r.status === 200 });

  const lessons = http.get(`${baseUrl}/api/teacher-lesson-plan/list`, {
    headers: { Authorization: data.token },
  });
  check(lessons, { 'lesson list 200': (r) => r.status === 200 });
  sleep(1);
}

export function handleSummary(data) {
  return {
    'k6_summary.json': JSON.stringify(data),
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
  };
}

import { textSummary } from 'https://jslib.k6.io/k6-summary/0.0.1/index.js';