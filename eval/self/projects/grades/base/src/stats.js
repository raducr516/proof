export function sum(numbers) {
  return numbers.reduce((total, number) => total + number, 0);
}

export function mean(numbers) {
  return numbers.length === 0 ? null : sum(numbers) / numbers.length;
}

export function round1(number) {
  return Math.round(number * 10) / 10;
}
