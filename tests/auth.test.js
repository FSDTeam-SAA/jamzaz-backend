import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import request from 'supertest';

import { createUser, lastOtpFor, resetDatabase, startTestServer, stopTestServer } from './helpers/setup.js';

let app;

before(async () => {
  app = await startTestServer();
});
after(stopTestServer);
beforeEach(resetDatabase);

const signupBody = {
  firstName: 'Sarah',
  lastName: 'Mitchell',
  email: 'Sarah@Example.com',
  password: 'Password123!',
  confirmPassword: 'Password123!',
};

describe('signup → verify email → session', () => {
  test('full flow sets auth cookies and /me returns the user', async () => {
    const agent = request.agent(app);

    const signup = await agent.post('/api/auth/signup').send(signupBody);
    assert.equal(signup.status, 201);
    assert.equal(signup.body.data.email, 'sarah@example.com');

    // Not verified yet → login refused with a specific code.
    const early = await agent.post('/api/auth/login').send({ email: 'sarah@example.com', password: 'Password123!' });
    assert.equal(early.status, 403);
    assert.equal(early.body.code, 'EMAIL_NOT_VERIFIED');

    const otp = lastOtpFor('sarah@example.com');
    assert.match(otp, /^\d{6}$/);

    const verify = await agent.post('/api/auth/verify-otp').send({ email: 'sarah@example.com', otp, purpose: 'verify' });
    assert.equal(verify.status, 200);
    assert.equal(verify.body.data.user.emailVerified, true);
    const cookies = verify.headers['set-cookie'].join(';');
    assert.match(cookies, /tb_access=/);
    assert.match(cookies, /tb_refresh=/);
    assert.match(cookies, /HttpOnly/);

    const me = await agent.get('/api/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.body.data.email, 'sarah@example.com');
    assert.equal(me.body.data.passwordHash, undefined);
  });

  test('rejects mismatched passwords with a field error', async () => {
    const res = await request(app)
      .post('/api/auth/signup')
      .send({ ...signupBody, confirmPassword: 'Different123!' });
    assert.equal(res.status, 400);
    assert.equal(res.body.errors.confirmPassword, 'Passwords do not match');
  });

  test('rejects an email that already has a verified account', async () => {
    await createUser({ email: 'sarah@example.com' });
    const res = await request(app).post('/api/auth/signup').send(signupBody);
    assert.equal(res.status, 409);
  });
});

describe('login / refresh / logout', () => {
  test('wrong password and unknown email give the same answer', async () => {
    await createUser({ email: 'user@example.com' });
    const wrong = await request(app).post('/api/auth/login').send({ email: 'user@example.com', password: 'nope-nope' });
    const unknown = await request(app).post('/api/auth/login').send({ email: 'ghost@example.com', password: 'nope-nope' });
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(wrong.body.message, unknown.body.message);
  });

  test('suspended users cannot log in', async () => {
    await createUser({ email: 'banned@example.com', status: 'suspended' });
    const res = await request(app).post('/api/auth/login').send({ email: 'banned@example.com', password: 'Password123!' });
    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'ACCOUNT_SUSPENDED');
  });

  test('refresh rotates the token; logout ends the session', async () => {
    await createUser({ email: 'user@example.com' });
    const agent = request.agent(app);
    const login = await agent.post('/api/auth/login').send({ email: 'user@example.com', password: 'Password123!' });
    assert.equal(login.status, 200);
    assert.equal(login.body.data.role, 'user');

    const refresh = await agent.post('/api/auth/refresh');
    assert.equal(refresh.status, 200);

    const logout = await agent.post('/api/auth/logout');
    assert.equal(logout.status, 200);

    const me = await agent.get('/api/auth/me');
    assert.equal(me.status, 401);
    const refreshAfterLogout = await agent.post('/api/auth/refresh');
    assert.equal(refreshAfterLogout.status, 401);
  });

  test('a refresh token reused after the grace period ends every session', async () => {
    await createUser({ email: 'user@example.com' });
    const login = await request(app).post('/api/auth/login').send({ email: 'user@example.com', password: 'Password123!' });
    const oldRefresh = login.headers['set-cookie'].find((c) => c.startsWith('tb_refresh=')).split(';')[0];

    const first = await request(app).post('/api/auth/refresh').set('Cookie', oldRefresh);
    assert.equal(first.status, 200);
    const newRefresh = first.headers['set-cookie'].find((c) => c.startsWith('tb_refresh=')).split(';')[0];

    // Age the revocation past the grace period, then replay the old token.
    const { RefreshToken } = await import('../src/models/RefreshToken.js');
    await RefreshToken.updateMany({ revokedAt: { $ne: null } }, { revokedAt: new Date(Date.now() - 60_000) });

    const replay = await request(app).post('/api/auth/refresh').set('Cookie', oldRefresh);
    assert.equal(replay.status, 401);

    // The legitimate newer token was revoked too.
    const afterReplay = await request(app).post('/api/auth/refresh').set('Cookie', newRefresh);
    assert.equal(afterReplay.status, 401);
  });

  test('a rotated token still works inside the grace period (parallel refresh)', async () => {
    await createUser({ email: 'user@example.com' });
    const login = await request(app).post('/api/auth/login').send({ email: 'user@example.com', password: 'Password123!' });
    const oldRefresh = login.headers['set-cookie'].find((c) => c.startsWith('tb_refresh=')).split(';')[0];

    const first = await request(app).post('/api/auth/refresh').set('Cookie', oldRefresh);
    assert.equal(first.status, 200);
    const second = await request(app).post('/api/auth/refresh').set('Cookie', oldRefresh);
    assert.equal(second.status, 200);
  });

  test('a stolen refresh cookie stops working right after logout', async () => {
    await createUser({ email: 'user@example.com' });
    const login = await request(app).post('/api/auth/login').send({ email: 'user@example.com', password: 'Password123!' });
    const cookie = login.headers['set-cookie'].find((c) => c.startsWith('tb_refresh=')).split(';')[0];

    const rotated = await request(app).post('/api/auth/refresh').set('Cookie', cookie);
    const current = rotated.headers['set-cookie'].find((c) => c.startsWith('tb_refresh=')).split(';')[0];
    const logout = await request(app).post('/api/auth/logout').set('Cookie', current);
    assert.equal(logout.status, 200);

    // Logout revokes the token for good: no grace period, unlike a rotation.
    assert.equal((await request(app).post('/api/auth/refresh').set('Cookie', current)).status, 401);
  });
});

describe('forgot password → OTP → reset', () => {
  test('full flow changes the password', async () => {
    await createUser({ email: 'user@example.com' });

    const forgot = await request(app).post('/api/auth/forgot-password').send({ email: 'user@example.com' });
    assert.equal(forgot.status, 200);

    const otp = lastOtpFor('user@example.com');
    const verify = await request(app).post('/api/auth/verify-otp').send({ email: 'user@example.com', otp, purpose: 'reset' });
    assert.equal(verify.status, 200);
    const { resetToken } = verify.body.data;
    assert.ok(resetToken);

    // The code cannot be used twice.
    const again = await request(app).post('/api/auth/verify-otp').send({ email: 'user@example.com', otp, purpose: 'reset' });
    assert.equal(again.status, 400);

    const reset = await request(app).post('/api/auth/reset-password').send({
      email: 'user@example.com',
      token: resetToken,
      newPassword: 'BrandNew456!',
      confirmPassword: 'BrandNew456!',
    });
    assert.equal(reset.status, 200);

    const oldLogin = await request(app).post('/api/auth/login').send({ email: 'user@example.com', password: 'Password123!' });
    assert.equal(oldLogin.status, 401);
    const newLogin = await request(app).post('/api/auth/login').send({ email: 'user@example.com', password: 'BrandNew456!' });
    assert.equal(newLogin.status, 200);
  });

  test('unknown email gets the same response and no mail', async () => {
    const res = await request(app).post('/api/auth/forgot-password').send({ email: 'ghost@example.com' });
    assert.equal(res.status, 200);
    assert.equal(lastOtpFor('ghost@example.com'), undefined);
  });

  test('wrong codes are limited to 5 attempts', async () => {
    await createUser({ email: 'user@example.com' });
    await request(app).post('/api/auth/forgot-password').send({ email: 'user@example.com' });
    const otp = lastOtpFor('user@example.com');
    const wrong = otp === '000000' ? '111111' : '000000';

    for (let i = 0; i < 4; i += 1) {
      const res = await request(app).post('/api/auth/verify-otp').send({ email: 'user@example.com', otp: wrong, purpose: 'reset' });
      assert.equal(res.body.code, 'OTP_INCORRECT');
    }
    const fifth = await request(app).post('/api/auth/verify-otp').send({ email: 'user@example.com', otp: wrong, purpose: 'reset' });
    assert.equal(fifth.body.code, 'OTP_EXPIRED');

    // Even the right code is refused now.
    const right = await request(app).post('/api/auth/verify-otp').send({ email: 'user@example.com', otp, purpose: 'reset' });
    assert.equal(right.status, 400);
  });

  test('resend is throttled to once a minute', async () => {
    await createUser({ email: 'user@example.com' });
    await request(app).post('/api/auth/forgot-password').send({ email: 'user@example.com' });
    const resend = await request(app).post('/api/auth/resend-otp').send({ email: 'user@example.com', purpose: 'reset' });
    assert.equal(resend.status, 429);
  });
});

describe('profile', () => {
  test('update name and change password', async () => {
    await createUser({ email: 'user@example.com' });
    const agent = request.agent(app);
    await agent.post('/api/auth/login').send({ email: 'user@example.com', password: 'Password123!' });

    const update = await agent.patch('/api/users/me').send({ firstName: 'Plabon', lastName: 'Saha' });
    assert.equal(update.status, 200);
    assert.equal(update.body.data.fullName, 'Plabon Saha');

    const wrong = await agent.patch('/api/users/me/password').send({ currentPassword: 'bad-password', newPassword: 'BrandNew456!' });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.body.errors.currentPassword, 'Current password is incorrect');

    const change = await agent.patch('/api/users/me/password').send({ currentPassword: 'Password123!', newPassword: 'BrandNew456!' });
    assert.equal(change.status, 200);

    // This session stays logged in with the fresh cookies.
    const me = await agent.get('/api/auth/me');
    assert.equal(me.status, 200);
  });
});
