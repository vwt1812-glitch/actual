/* oxlint-disable actual/no-anchor-tag -- Attachment downloads and document navigation use native links in this standalone application. */
import { useState } from 'react';
import { Trans } from 'react-i18next';
export function YearReport() {
  const [year, setYear] = useState(() => new Date().getFullYear());
  return (
    <>
      <label>
        <Trans>Jahr</Trans>
        <input
          type="number"
          min="2020"
          max="2100"
          value={year}
          onChange={e => setYear(Number(e.target.value))}
        />
      </label>
      <a className="button" href={`/api/report?year=${year}`}>
        <Trans>Prüfliste herunterladen</Trans>
      </a>
    </>
  );
}
