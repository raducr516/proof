export function teamNames(matches) {
  const names = new Set(matches.flatMap((match) => [match.home, match.away]));
  return [...names].sort((a, b) => a.localeCompare(b));
}

function addMatch(row, scored, conceded) {
  row.played += 1;
  if (scored > conceded) {
    row.won += 1;
    row.points += 3;
  } else if (scored === conceded) {
    row.drawn += 1;
    row.points += 1;
  } else {
    row.lost += 1;
  }
}

export function buildTable(matches) {
  const rows = new Map(
    teamNames(matches).map((team) => [
      team,
      { team, played: 0, won: 0, drawn: 0, lost: 0, points: 0 },
    ]),
  );
  for (const match of matches) {
    addMatch(rows.get(match.home), match.homeGoals, match.awayGoals);
    addMatch(rows.get(match.away), match.awayGoals, match.homeGoals);
  }
  return [...rows.values()].sort((a, b) => b.points - a.points);
}
