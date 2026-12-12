import type { User } from '../src/domain.ts';
import type { Store } from '../src/store.ts';
export type State = ReturnType<Store['snapshot']> & { user: User };
export const euro = (amount: number) =>
  new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(
    amount / 100,
  );
export async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', 'x-portal-request': '1' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const result = await response.json().catch(() => ({
    error:
      response.status === 429
        ? 'Zu viele Anfragen. Bitte etwas warten und erneut versuchen.'
        : response.status === 413
          ? 'Datei oder Anfrage ist zu groß.'
          : 'Dienst vorübergehend nicht erreichbar. Bitte später erneut versuchen.',
  }));
  if (!response.ok) {
    throw Object.assign(new Error(result.error), { status: response.status });
  }
  return result;
}
