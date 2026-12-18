import { adminReview, pendingCount } from '@/lib/owlcms/reviewServer';

export const dynamic = 'force-dynamic';

export function GET() {
  return adminReview(async db => ({ success: true, count: await pendingCount(db) }));
}
