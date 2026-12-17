import { todayIso } from './age.js';

/** True when today falls inside the term. Missing dates mean "no limit". */
export function inTerm(t: { term_start: string | null; term_end: string | null }, today = todayIso()): boolean {
  return (!t.term_start || t.term_start <= today) && (!t.term_end || t.term_end >= today);
}
