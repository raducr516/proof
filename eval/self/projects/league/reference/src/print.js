const HEADER = ['Pos', 'Team', 'P', 'W', 'D', 'L', 'GF', 'GA', 'GD', 'Pts'];

function signed(number) {
  return number > 0 ? `+${number}` : String(number);
}

export function printTable(rows) {
  const withForm = rows.some((row) => row.form !== undefined);
  const lines = rows.map((row) => [
    row.pos, row.team, row.played, row.won, row.drawn, row.lost,
    row.goalsFor, row.goalsAgainst, signed(row.goalDifference), row.points,
    ...(withForm ? [row.form || '-'] : []),
  ]);
  const header = withForm ? [...HEADER, 'Form'] : HEADER;
  return [header, ...lines].map((cells) => cells.join('\t')).join('\n');
}

export function printJson(rows) {
  return JSON.stringify(rows, null, 2);
}
