import { isJobDeadlineExpired } from './job-deadline';
import type { Job } from './types';

export type JobProgressFilter =
  | 'ALL'
  | 'HAS_APPLICANTS'
  | 'NO_APPLICANTS'
  | 'OPEN_QUOTA'
  | 'REACHED_QUOTA'
  | 'EXPIRED';

export type JobSortOption = 'NEWEST' | 'MOST_APPLICANTS' | 'DEADLINE_SOON' | 'TITLE_ASC';

export function matchesJobProgressFilter(job: Job, filter: JobProgressFilter): boolean {
  const hiredCount = job.hiredCount ?? 0;
  const headcount = Math.max(1, job.headcount ?? 1);
  switch (filter) {
    case 'HAS_APPLICANTS':
      return job.applicationCount > 0;
    case 'NO_APPLICANTS':
      return job.applicationCount === 0;
    case 'OPEN_QUOTA':
      return hiredCount < headcount;
    case 'REACHED_QUOTA':
      return hiredCount >= headcount;
    case 'EXPIRED':
      return job.status === 'OPEN' && isJobDeadlineExpired(job.deadline);
    case 'ALL':
    default:
      return true;
  }
}

export function sortJobs(items: Job[], sort: JobSortOption): Job[] {
  if (sort === 'NEWEST') return items;
  const copy = [...items];
  switch (sort) {
    case 'MOST_APPLICANTS':
      return copy.sort((a, b) => b.applicationCount - a.applicationCount || b.id - a.id);
    case 'DEADLINE_SOON':
      return copy.sort((a, b) => {
        const aDeadline = a.deadline || '9999-12-31';
        const bDeadline = b.deadline || '9999-12-31';
        return aDeadline.localeCompare(bDeadline) || b.id - a.id;
      });
    case 'TITLE_ASC':
      return copy.sort((a, b) => a.title.localeCompare(b.title, 'vi') || b.id - a.id);
    default:
      return copy;
  }
}

export function applyJobFiltersAndSort(
  items: Job[],
  progressFilter: JobProgressFilter,
  sort: JobSortOption,
): Job[] {
  const filtered =
    progressFilter === 'ALL'
      ? items
      : items.filter((job) => matchesJobProgressFilter(job, progressFilter));
  return sortJobs(filtered, sort);
}

export function mergeUniqueLocations(baseLocations: string[], jobs: Job[]): string[] {
  const set = new Set<string>();
  for (const loc of baseLocations) {
    const trimmed = loc.trim();
    if (trimmed) set.add(trimmed);
  }
  for (const job of jobs) {
    const trimmed = (job.location || '').trim();
    if (trimmed) set.add(trimmed);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
}
