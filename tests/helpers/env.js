// Imported first by every test file, before anything reads src/config/env.js.
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://placeholder-replaced-by-memory-server';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-that-is-long-enough-123456';
process.env.OTP_SECRET = 'test-otp-secret-that-is-long-enough-1234567890';
process.env.CLIENT_URL = 'http://localhost:3000';
process.env.SMTP_HOST = '';
process.env.COOKIE_DOMAIN = '';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
