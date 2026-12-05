import nodemailer from 'nodemailer';

import { env } from '../config/env.js';

/** In tests, sent mail is captured here instead of being delivered. */
export const outbox = [];

let transporter;

function getTransporter() {
  if (!env.SMTP_HOST) return null;
  transporter ??= nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
  });
  return transporter;
}

export async function sendMail({ to, subject, text, html }) {
  if (env.isTest) {
    outbox.push({ to, subject, text, html });
    return;
  }

  const transport = getTransporter();
  if (!transport) {
    // Local development without SMTP: print the mail so OTPs can still be used.
    console.info(`[mail:dev] to=${to} subject="${subject}"\n${text}\n`);
    return;
  }

  await transport.sendMail({ from: env.MAIL_FROM, to, subject, text, html });
}

const OTP_COPY = {
  verify: {
    subject: 'Verify your TrendBurst email',
    intro: 'Use this code to verify your email address:',
  },
  reset: {
    subject: 'Your TrendBurst password reset code',
    intro: 'Use this code to reset your password:',
  },
};

export async function sendOtpEmail(to, code, purpose) {
  const copy = OTP_COPY[purpose];
  const text = `${copy.intro}\n\n${code}\n\nThis code expires in 10 minutes. If you did not request it, you can ignore this email.`;
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;color:#111">
      <h2 style="margin:0 0 16px">TrendBurst</h2>
      <p>${copy.intro}</p>
      <p style="font-size:32px;font-weight:bold;letter-spacing:8px;margin:24px 0">${code}</p>
      <p style="color:#555;font-size:13px">This code expires in 10 minutes. If you did not request it, you can ignore this email.</p>
    </div>`;

  await sendMail({ to, subject: copy.subject, text, html });
}
