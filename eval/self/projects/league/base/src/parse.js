// Results file: a header line, then date,home,away,home goals,away goals.

function parseScore(text, lineNumber) {
  if (!/^\d+$/.test(text)) throw new Error(`line ${lineNumber}: bad score`);
  return Number(text);
}

export function parseResults(text) {
  const matches = [];
  text.split(/\r?\n/).forEach((line, index) => {
    if (index === 0 || line.trim() === '') return;
    const lineNumber = index + 1;
    const fields = line.split(',').map((field) => field.trim());
    if (fields.length !== 5) throw new Error(`line ${lineNumber}: expected 5 fields`);
    const [date, home, away, homeGoals, awayGoals] = fields;
    matches.push({
      date,
      home,
      away,
      homeGoals: parseScore(homeGoals, lineNumber),
      awayGoals: parseScore(awayGoals, lineNumber),
    });
  });
  return matches;
}
