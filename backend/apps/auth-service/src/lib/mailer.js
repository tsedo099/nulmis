const nodemailer = require('nodemailer');
const { config } = require('../config');

function hasSmtpConfig() {
  return Boolean(config.SMTP_HOST && config.SMTP_USER && config.SMTP_PASS && config.SMTP_FROM);
}

function createTransporter() {
  return nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_PORT === 465,
    auth: {
      user: config.SMTP_USER,
      pass: config.SMTP_PASS
    }
  });
}

function createResetPasswordUrl(token) {
  const base = config.APP_BASE_URL.replace(/\/$/, '');
  return `${base}/auth?token=${encodeURIComponent(token)}`;
}

async function sendResetPasswordEmail({ toEmail, token, expiresAt }) {
  if (!hasSmtpConfig()) return false;

  const transporter = createTransporter();

  const resetUrl = createResetPasswordUrl(token);
  await transporter.sendMail({
    from: config.SMTP_FROM,
    to: toEmail,
    subject: 'Reset your password',
    text: [
      'We received a password reset request for your account.',
      `Reset link: ${resetUrl}`,
      `Expires at: ${expiresAt.toISOString()}`
    ].join('\n'),
    html: `<p>We received a password reset request for your account.</p>
<p><a href="${resetUrl}">Reset your password</a></p>
<p>This link expires at: <b>${expiresAt.toISOString()}</b></p>`
  });

  return true;
}

async function sendEmailVerificationCodeEmail({ toEmail, code, expiresAt }) {
  if (!hasSmtpConfig()) return false;

  const transporter = createTransporter();
  await transporter.sendMail({
    from: config.SMTP_FROM,
    to: toEmail,
    subject: 'Verify your email address',
    text: [
      'Use this verification code to confirm your account:',
      code,
      `Expires at: ${expiresAt.toISOString()}`
    ].join('\n'),
    html: `<p>Use this verification code to confirm your account:</p>
<p style="font-size:24px;font-weight:700;letter-spacing:0.3em">${code}</p>
<p>This code expires at: <b>${expiresAt.toISOString()}</b></p>`
  });

  return true;
}

module.exports = {
  hasSmtpConfig,
  sendResetPasswordEmail,
  sendEmailVerificationCodeEmail,
  createResetPasswordUrl
};
