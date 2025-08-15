import http from 'k6/http';
import { check, sleep } from 'k6';

export let options = {
  vus: 400,
  iterations: 400,
};

const SIGNUP_URL = 'http://localhost:8080/auth/signup';
const COMMON_DATA = {
  phoneNumber: '01012345678',
  password: 'testpassword',
  birthDate: '1999-01-01',
  gender: 'W',
};

export default function () {
  const idx = __VU; // 1~400
  const name = `test${idx}`;
  const email = `test${idx}@test.com`;

  const payload = JSON.stringify({
    name,
    email,
    ...COMMON_DATA,
  });

  const params = {
    headers: { 'Content-Type': 'application/json' },
    timeout: '10s',
  };

  const res = http.post(SIGNUP_URL, payload, params);

  check(res, {
    '회원가입 성공': (r) => r.status === 201 || r.status === 200,
  });

  sleep(0.1);
}

