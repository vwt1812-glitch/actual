import { useState } from 'react';
import { Trans } from 'react-i18next';

import type { User } from '../src/domain.ts';

import { api } from './shared.ts';
import type { State } from './shared.ts';
export function UserSettings({
  user,
  state,
  busy,
  run,
}: {
  user: User;
  state: State;
  busy: boolean;
  run: (work: () => Promise<unknown>) => Promise<void>;
}) {
  const [role, setRole] = useState(user.role),
    [fund, setFund] = useState(user.defaultFund);
  return (
    <div className="user">
      <strong>{user.name}</strong>
      <label>
        <Trans>Rolle</Trans>
        <select
          value={role}
          onChange={e => setRole(e.target.value as User['role'])}
        >
          <option value="member">
            <Trans>Mitglied</Trans>
          </option>
          <option value="admin">
            <Trans>Administrator</Trans>
          </option>
          <option value="calendar">
            <Trans>Mitarbeit · nur Bürokalender</Trans>
          </option>
        </select>
      </label>
      {role !== 'calendar' && (
        <label>
          <Trans>Standardgruppierung</Trans>
          <select value={fund} onChange={e => setFund(e.target.value)}>
            {state.config.funds.map(f => (
              <option value={f.key} key={f.key}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <button
        className="quiet"
        disabled={busy}
        onClick={() =>
          void run(() => api('users', { id: user.id, role, defaultFund: fund }))
        }
      >
        <Trans>Konto speichern</Trans>
      </button>
    </div>
  );
}
