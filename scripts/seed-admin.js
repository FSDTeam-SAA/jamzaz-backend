/**
 * Creates the first admin account (there is no public way to become admin).
 *
 *   ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run seed:admin
 *   npm run seed:admin -- --reset-password     (also overwrite an existing admin's password)
 *
 * ADMIN_FIRST_NAME / ADMIN_LAST_NAME are optional. Values can also live in .env.
 */
import { connectDB, disconnectDB } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { User } from '../src/models/User.js';
import { hashPassword } from '../src/modules/auth/auth.service.js';
import { emailField } from '../src/utils/validators.js';

const resetPassword = process.argv.includes('--reset-password');
const { ADMIN_PASSWORD, ADMIN_FIRST_NAME = 'Admin', ADMIN_LAST_NAME = '' } = process.env;

const emailResult = emailField.safeParse(process.env.ADMIN_EMAIL);
if (!emailResult.success) {
  console.error('ADMIN_EMAIL is missing or invalid.');
  process.exit(1);
}
if (!ADMIN_PASSWORD || ADMIN_PASSWORD.length < 12) {
  console.error('ADMIN_PASSWORD must be at least 12 characters.');
  process.exit(1);
}

const email = emailResult.data;

await connectDB(env.MONGODB_URI);

try {
  const existing = await User.findOne({ email });

  if (existing) {
    existing.role = 'admin';
    existing.status = 'active';
    existing.emailVerified = true;
    if (resetPassword) existing.passwordHash = await hashPassword(ADMIN_PASSWORD);
    await existing.save();
    console.info(`Updated ${email}: role=admin${resetPassword ? ', password reset' : ''}.`);
  } else {
    await User.create({
      firstName: ADMIN_FIRST_NAME,
      lastName: ADMIN_LAST_NAME,
      email,
      passwordHash: await hashPassword(ADMIN_PASSWORD),
      role: 'admin',
      emailVerified: true,
    });
    console.info(`Created admin ${email}.`);
  }
} finally {
  await disconnectDB();
}
