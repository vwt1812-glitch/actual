import { fileDecisions } from './bank-files.ts';
import type { BankFile } from './bank-files.ts';

export function statementPositions(file: BankFile): Map<string, number> {
  const decisions = fileDecisions(file, [], new Map());
  const different = file.rows.find(row => row.date !== file.rows[0]?.date);
  // Infer ascending/descending exports only from distinct booking dates.
  if (different && different.date > file.rows[0].date) decisions.reverse();
  const positions = new Map<string, number>();
  for (const decision of decisions) {
    if (!positions.has(decision.key)) {
      positions.set(decision.key, positions.size);
    }
  }
  return positions;
}
