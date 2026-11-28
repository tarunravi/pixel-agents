export function formatSchedule(raw: string, zone?: string): string;
export function routineLine(routine: {
  name: string;
  schedule: string;
  enabled: boolean;
  nextLabel?: string;
}): string;
