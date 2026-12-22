// Results file: a header line, then date,home,away,home goals,away goals.
// A fixture that has not been played has both scores empty; its goals are null.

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
    const unplayed = homeGoals === '' && awayGoals === '';
    matches.push({
      date,
      home,
      away,
      homeGoals: unplayed ? null : parseScore(homeGoals, lineNumber),
      awayGoals: unplayed ? null : parseScore(awayGoals, lineNumber),
    });
  });
  return matches;
}
