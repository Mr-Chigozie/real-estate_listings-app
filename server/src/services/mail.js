import nodemailer from 'nodemailer';
import { config } from '../config.js';

const transport = config.smtp.host
  ? nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.port === 465,
      auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
    })
  : null;

export async function sendMail({ to, subject, text }) {
  if (!transport) {
    console.log(`\n[mail:dev] To: ${to}\nSubject: ${subject}\n\n${text}\n[/mail:dev]\n`);
    return;
  }
  await transport.sendMail({ from: config.mailFrom, to, subject, text });
}
