import { isIP } from 'node:net';
import { domainToASCII } from 'node:url';

// One unquoted ASCII mailbox, never display names, lists, comments or SMTPUTF8.
// Preserve the potentially case-sensitive local part; canonicalize only DNS.
export function normalizeEmail(input: unknown): string | null {
  if (typeof input !== 'string' || input.length > 254) return null;
  const value = input.replace(/^ +| +$/g, '');
  if (!value || /[^\x21-\x7e]/.test(value)) return null;
  const parts = value.split('@');
  if (parts.length !== 2) return null;
  const [local, rawDomain] = parts;
  if (
    local.length > 64 ||
    !/^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/.test(
      local,
    )
  ) {
    return null;
  }
  const domain = rawDomain.toLowerCase();
  const labels = domain.split('.');
  if (
    domain.length > 253 ||
    labels.length < 2 ||
    isIP(domain) !== 0 ||
    labels.some(
      label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label),
    ) ||
    domainToASCII(domain) !== domain
  ) {
    return null;
  }
  return `${local}@${domain}`;
}
