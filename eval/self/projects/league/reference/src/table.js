export function teamNames(matches) {
  const names = new Set(matches.flatMap((match) => [match.home, match.away]));
  return [...names].sort((a, b) => a.localeCompare(b));
}

function addMatch(row, scored, conceded) {
  row.played += 1;
  row.goalsFor += scored;
  row.goalsAgainst += conceded;
  row.goalDifference = row.goalsFor - row.goalsAgainst;
  if (scored > conceded) {
    row.won += 1;
    row.points += 3;
    row.results.push('W');
  } else if (scored === conceded) {
    row.drawn += 1;
    row.points += 1;
    row.results.push('D');
  } else {
    row.lost += 1;
    row.results.push('L');
  }
}

function deduct(rows, { team, points }) {
  const row = rows.find((candidate) => candidate.team.toLowerCase() === team.toLowerCase());
  if (!row) throw new Error(`unknown team: ${team}`);
  row.points -= points;
}

function compare(a, b) {
  return b.points - a.points || b.goalsFor - a.goalsFor || b.goalDifference - a.goalDifference;
}

export function buildTable(matches, { until, form, deductions = [] } = {}) {
  const rows = teamNames(matches).map((team) => ({
    pos: 0,
    team,
    played: 0,
    won: 0,
    drawn: 0,
    lost: 0,
    goalsFor: 0,
    goalsAgainst: 0,
    goalDifference: 0,
    points: 0,
    results: [],
  }));
  const byTeam = new Map(rows.map((row) => [row.team, row]));
  const counted = matches
    .filter((match) => match.homeGoals !== null && (until === undefined || match.date <= until))
    .sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? -1 : 1));
  for (const match of counted) {
    addMatch(byTeam.get(match.home), match.homeGoals, match.awayGoals);
    addMatch(byTeam.get(match.away), match.awayGoals, match.homeGoals);
  }
  for (const deduction of deductions) deduct(rows, deduction);

  rows.sort(compare);
  rows.forEach((row, index) => {
    const previous = rows[index - 1];
    row.pos = previous && compare(previous, row) === 0 ? previous.pos : index + 1;
  });
  return rows.map(({ results, ...row }) => (
    form === undefined ? row : { ...row, form: results.slice(-form).join('') }
  ));
}
