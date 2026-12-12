import { randomBytes, scrypt, scryptSync, timingSafeEqual } from 'node:crypto';

const options = { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 };
export function checkNewPassword(password: string) {
  if (
    typeof password !== 'string' ||
    password.length < 15 ||
    password.length > 256
  ) {
    throw new Error('Passwort benötigt 15 bis 256 Zeichen');
  }
}
export function passwordHash(password: string): string {
  checkNewPassword(password);
  const salt = randomBytes(16).toString('hex');
  return `s2:${salt}:${scryptSync(password, salt, 64, options).toString('hex')}`;
}
function parts(hash: string) {
  const values = hash.split(':');
  return {
    salt: values.length === 3 ? values[1] : values[0],
    key: values.length === 3 ? values[2] : values[1],
    strong: values[0] === 's2',
  };
}
export function verifyPassword(password: string, hash: string): boolean {
  const { salt, key, strong } = parts(hash);
  if (!salt || !/^[a-f0-9]{128}$/.test(key || '')) return false;
  return timingSafeEqual(
    scryptSync(password, salt, 64, strong ? options : {}),
    Buffer.from(key, 'hex'),
  );
}
export async function verifyPasswordAsync(
  password: string,
  hash: string,
): Promise<boolean> {
  const { salt, key, strong } = parts(hash);
  if (!salt || !/^[a-f0-9]{128}$/.test(key || '')) return false;
  const actual = await new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 64, strong ? options : {}, (error, value) =>
      error ? reject(error) : resolve(value),
    ),
  );
  return timingSafeEqual(actual, Buffer.from(key, 'hex'));
}
export async function passwordHashAsync(password: string): Promise<string> {
  checkNewPassword(password);
  const salt = randomBytes(16).toString('hex');
  const hash = await new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 64, options, (error, value) =>
      error ? reject(error) : resolve(value),
    ),
  );
  return `s2:${salt}:${hash.toString('hex')}`;
}
