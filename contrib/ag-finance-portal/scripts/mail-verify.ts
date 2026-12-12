import { resetMailer } from '../src/mail.ts';
const mail = resetMailer();
if (!mail) throw new Error('PORTAL_SMTP_CONFIG fehlt');
await mail.verify();
console.log(
  'SMTP-Verbindung und Anmeldung erfolgreich; es wurde keine Mail versendet.',
);
