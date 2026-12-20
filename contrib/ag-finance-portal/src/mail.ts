import { readFileSync } from 'node:fs';

import nodemailer from 'nodemailer';

import type { ResetMail } from './auth.ts';
import { normalizeEmail } from './email.ts';

export function resetMailer(
  filename = process.env.PORTAL_SMTP_CONFIG,
): { send: ResetMail; verify: () => Promise<true> } | undefined {
  if (!filename) return undefined;
  const config = JSON.parse(readFileSync(filename, 'utf8')) as {
    host: string;
    port: number;
    user: string;
    passwordFile: string;
    from: string;
  };
  const sender = normalizeEmail(config.from);
  if (
    !config.host ||
    ![465, 587].includes(config.port) ||
    !config.user ||
    !sender ||
    !config.passwordFile
  ) {
    throw new Error('SMTP-Konfiguration prüfen');
  }
  const password = readFileSync(config.passwordFile, 'utf8').replace(
    /\r?\n$/,
    '',
  );
  if (!password) throw new Error('SMTP-Passwort fehlt');
  const transport = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.port === 465,
    requireTLS: true,
    tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
    auth: { user: config.user, pass: password },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  return {
    verify: () => transport.verify(),
    send: async (recipient, name, url) => {
      const address = normalizeEmail(recipient);
      if (!address) throw new Error('E-Mail-Adresse prüfen');
      await transport.sendMail({
        from: { name: 'Bunte AG Finanzen', address: sender },
        to: { address, name: '' },
        envelope: { from: sender, to: [address] },
        subject: 'Passwort für das AG-Finanzportal zurücksetzen',
        text: `Für das Konto ${name} wurde ein neues Passwort angefordert.\n\nÖffne diesen Link und wähle ein neues Passwort:\n${url}\n\nDer Link gilt 20 Minuten und kann nur einmal verwendet werden. Wenn du das nicht angefordert hast, kannst du diese Nachricht ignorieren. Dein bisheriges Passwort bleibt gültig.`,
      });
    },
  };
}
