const HEADER = ['Team', 'P', 'W', 'D', 'L', 'Pts'];

export function printTable(rows) {
  const lines = rows.map((row) => [
    row.team, row.played, row.won, row.drawn, row.lost, row.points,
  ]);
  return [HEADER, ...lines].map((cells) => cells.join('\t')).join('\n');
}
