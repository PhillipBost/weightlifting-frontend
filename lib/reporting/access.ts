import { ROLES } from '@/lib/roles';

export type ReportingAccessLevel = 'admin' | 'authenticated' | 'public';

function parseAccessLevel(raw?: string | null): ReportingAccessLevel {
  const normalized = (raw || '').trim().toLowerCase();
  if (normalized === 'public') return 'public';
  if (normalized === 'authenticated') return 'authenticated';
  return 'admin';
}

export function getClientReportingAccessLevel(): ReportingAccessLevel {
  return parseAccessLevel(process.env.NEXT_PUBLIC_ISSUE_REPORTING_ACCESS);
}

export function getServerReportingAccessLevel(): ReportingAccessLevel {
  return parseAccessLevel(
    process.env.ISSUE_REPORTING_ACCESS_LEVEL ||
      process.env.NEXT_PUBLIC_ISSUE_REPORTING_ACCESS
  );
}

export function canUseIssueReporting(
  user: { role?: string | null } | null | undefined,
  level: ReportingAccessLevel = getClientReportingAccessLevel()
): boolean {
  if (level === 'public') return true;
  if (level === 'authenticated') return Boolean(user);
  return user?.role === ROLES.ADMIN;
}

export function canViewMyReports(
  user: { role?: string | null } | null | undefined,
  level: ReportingAccessLevel = getClientReportingAccessLevel()
): boolean {
  if (!user) return false;
  if (user.role === ROLES.ADMIN) return true;
  return level === 'authenticated' || level === 'public';
}
