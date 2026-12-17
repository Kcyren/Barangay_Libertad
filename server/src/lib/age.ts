/** Age in whole years on a given day. birthdate is YYYY-MM-DD. */
export function ageOn(birthdate: string, today = new Date()): number {
  const [y, m, d] = birthdate.split('-').map(Number) as [number, number, number];
  let age = today.getFullYear() - y;
  const beforeBirthday = today.getMonth() + 1 < m || (today.getMonth() + 1 === m && today.getDate() < d);
  if (beforeBirthday) age -= 1;
  return age;
}

export function todayIso(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Collapse spaces so "Juan  Dela Cruz " and "Juan Dela Cruz" are the same person. */
export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}
