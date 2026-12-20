import type { IncomingMessage, ServerResponse } from 'node:http';

import type { SecurityKind } from './security-events.ts';

export const resourcePolicies = {
  upload: { max: 120, windowMs: 15 * 60000, global: 4, perUser: 2 },
  export: { max: 6, windowMs: 5 * 60000, global: 2, perUser: 1 },
  download: { max: 120, windowMs: 5 * 60000, global: 6, perUser: 2 },
  import: { max: 12, windowMs: 15 * 60000, global: 1, perUser: 1 },
  extraction: { max: 30, windowMs: 15 * 60000, global: 2, perUser: 1 },
} as const;
type Resource = keyof typeof resourcePolicies;
function resource(method: string | undefined, path: string): Resource | null {
  if (
    method === 'POST' &&
    ['/api/upload', '/api/bank-files/upload'].includes(path)
  ) {
    return 'upload';
  }
  if (
    method === 'GET' &&
    ['/api/report', '/api/year-report.zip'].includes(path)
  ) {
    return 'export';
  }
  if (method === 'GET' && /^\/api\/documents\/[\w-]+\/download$/.test(path)) {
    return 'download';
  }
  if (
    method === 'POST' &&
    [
      '/api/import/csv',
      '/api/import/actual',
      '/api/bank-files/commit',
      '/api/bank-files/retry',
      '/api/bank-files/resolve',
    ].includes(path)
  ) {
    return 'import';
  }
  if (method === 'POST' && path === '/api/reextract') return 'extraction';
  return null;
}
export function resourceLimits(
  rate: (key: string, max: number, windowMs: number) => boolean,
  record: (kind: SecurityKind, subject: string) => void,
) {
  const active = new Map<string, number>();
  function begin(
    actor: string,
    req: IncomingMessage,
    res: ServerResponse,
    path: string,
  ): boolean {
    const kind = resource(req.method, path);
    if (!kind) return true;
    const policy = resourcePolicies[kind];
    const userKey = `${kind}:${actor}`;
    const busy =
      (active.get(kind) || 0) >= policy.global ||
      (active.get(userKey) || 0) >= policy.perUser;
    if (busy || !rate(`resource:${userKey}`, policy.max, policy.windowMs)) {
      record(busy ? 'resource.busy' : 'resource.throttled', actor);
      res.setHeader('Retry-After', busy ? '2' : String(policy.windowMs / 1000));
      res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          error: busy
            ? 'Anfrage ausgelastet. Bitte kurz warten und erneut versuchen.'
            : 'Anfrage zu oft. Bitte nach der Wartezeit erneut versuchen.',
        }),
      );
      return false;
    }
    active.set(kind, (active.get(kind) || 0) + 1);
    active.set(userKey, (active.get(userKey) || 0) + 1);
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      for (const key of [kind, userKey]) {
        const remaining = (active.get(key) || 1) - 1;
        if (remaining > 0) active.set(key, remaining);
        else active.delete(key);
      }
      res.removeListener('finish', release);
      res.removeListener('close', release);
    };
    res.once('finish', release);
    res.once('close', release);
    return true;
  }
  return { begin };
}
