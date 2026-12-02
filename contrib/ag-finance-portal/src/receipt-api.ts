import { readFile } from 'node:fs/promises';

import type { Config, User } from './domain.ts';
import { digest } from './store.ts';
import type { Store } from './store.ts';
export function receiptPublisher(
  store: Store,
  config: Config,
  request: typeof fetch = fetch,
) {
  let busy = false;
  return async function publish(actor: User, id: string, version: number) {
    if (actor.role !== 'admin') throw new Error('Adminrechte erforderlich');
    const settings = config.actual;
    if (
      !settings?.tokenFile ||
      process.env.PORTAL_ENABLE_RECEIPT_PUBLISH !== '1'
    ) {
      throw new Error('Belegübertragung ist deaktiviert');
    }
    if (busy) throw new Error('Übertragung läuft bereits');
    const doc = store.get(id);
    const links = store.links().filter(l => l.document === id);
    if (
      doc.version !== version ||
      !doc.assignment ||
      !links.length ||
      doc.published === 'complete'
    ) {
      throw new Error('Belegstatus oder Zuordnung prüfen');
    }
    busy = true;
    // Lock editing before the external side effect. A failed transfer remains locked;
    // retry is safe because existing remote blobs are compared by SHA-256.
    store.atomic(() => {
      store.db
        .prepare(
          "UPDATE documents SET published='pending',version=version+1 WHERE id=?",
        )
        .run(id);
      store.audit(actor.id, 'receipt.publish-start', id, {});
    });
    try {
      const token = (await readFile(settings.tokenFile, 'utf8')).trim();
      const headers = { 'x-actual-token': token };
      for (const link of links) {
        const url = `${settings.serverURL.replace(/\/$/, '')}/receipts/${encodeURIComponent(settings.budgetId)}/${encodeURIComponent(link.transactionId)}`;
        const response = await request(url, {
          headers,
          signal: AbortSignal.timeout(15000),
        });
        if (!response.ok) {
          throw new Error(
            'Receipt-API nicht erreichbar oder Budget verschlüsselt',
          );
        }
        const list = (await response.json()) as { data: { id: string }[] };
        let exists = false;
        for (const receipt of list.data) {
          const remote = await request(
            `${url}/${encodeURIComponent(receipt.id)}`,
            { headers, signal: AbortSignal.timeout(15000) },
          );
          if (!remote.ok) throw new Error('Belegabgleich fehlgeschlagen');
          if (digest(Buffer.from(await remote.arrayBuffer())) === doc.hash) {
            exists = true;
            break;
          }
        }
        if (!exists) {
          const result = await request(url, {
            method: 'POST',
            headers: {
              ...headers,
              'Content-Type': 'application/octet-stream',
              'x-receipt-name': encodeURIComponent(doc.name),
            },
            body: new Uint8Array(store.blob(id)),
            signal: AbortSignal.timeout(30000),
          });
          if (!result.ok) throw new Error('Belegübertragung fehlgeschlagen');
        }
      }
      store.atomic(() => {
        store.db
          .prepare(
            "UPDATE documents SET published='complete',version=version+1 WHERE id=?",
          )
          .run(id);
        store.audit(actor.id, 'receipt.publish-complete', id, {});
      });
    } catch (error) {
      store.atomic(() => {
        store.db
          .prepare(
            "UPDATE documents SET published='retry',version=version+1 WHERE id=?",
          )
          .run(id);
        store.audit(actor.id, 'receipt.publish-failed', id, {});
      });
      throw error;
    } finally {
      busy = false;
    }
  };
}
