import { useAuth } from '../context/AuthContext';

// Shown automatically next to a resident's age: anyone at or above the
// barangay's senior age (60 by default, Admin > Barangay settings) is a Senior citizen.
export function useSeniorAge(): number {
  return useAuth().bootstrap?.settings.senior_age ?? 60;
}

export function SeniorBadge({ age }: { age: number | null | undefined }) {
  const seniorAge = useSeniorAge();
  if (age == null || age < seniorAge) return null;
  return (
    <span className="ml-2 inline-block rounded-full bg-brand-soft px-2.5 py-0.5 text-xs font-semibold text-brand">Senior citizen</span>
  );
}
