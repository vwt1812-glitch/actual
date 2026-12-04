import { Trans } from 'react-i18next';

import type { Config } from '../src/domain.ts';

export function CostOptions({
  categories,
  current,
}: {
  categories: Config['costTags'];
  current: string;
}) {
  return (
    <>
      {categories
        .filter(
          category => category.selectable !== false || category.tag === current,
        )
        .map(category => (
          <option
            key={category.tag}
            value={category.tag}
            disabled={category.selectable === false}
          >
            {category.label}
            {category.approval === 'restricted' && (
              <Trans> · Ja, eingeschränkt</Trans>
            )}
            {category.selectable === false && (
              <Trans> · Altzuordnung, bitte ändern</Trans>
            )}
          </option>
        ))}
    </>
  );
}
export function CostNote({
  categories,
  current,
}: {
  categories: Config['costTags'];
  current: string;
}) {
  const category = categories.find(category => category.tag === current);
  if (!category || (!category.note && category.selectable !== false)) {
    return null;
  }
  return (
    <p className="cost-note">
      {category.selectable === false && (
        <Trans>
          Diese frühere Kostenart ist für neue Zuordnungen gesperrt. Bitte eine
          zugelassene Kostenart wählen.
        </Trans>
      )}{' '}
      {category.note}
    </p>
  );
}
