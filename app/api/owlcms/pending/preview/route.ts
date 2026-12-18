import { adminReview, getReview, previewReview } from '@/lib/owlcms/reviewServer';

export const maxDuration = 60;

export function POST(req: Request) {
  return adminReview(async db => {
    const row = await getReview(db, (await req.json()).requestId);
    const preview = await previewReview(db, row);
    return {
      ...preview,
      addedAthletes: preview.addedAthletes.map(({ rawPayload, participations, ...athlete }) => athlete)
    };
  });
}
