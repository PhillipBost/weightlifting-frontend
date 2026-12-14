/**
 * Resolves OWLCMS Version 1 numeric category foreign keys against
 * `payload.ageGroups[].categories[]` so `owlcms_meet_results.category`
 * and `owlcms_meet_results.participations[].categoryCode` match the
 * Version 2 schema contract.
 */

function isOpaqueNumericCategoryId(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  return /^\d{10,}$/.test(String(value).trim());
}

function cleanCategoryText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (!text || isOpaqueNumericCategoryId(text)) return null;
  return text;
}

export function buildOwlcmsCategoryMap(payload: any): Map<string, string> {
  const map = new Map<string, string>();
  const ageGroups = payload?.ageGroups;
  if (!Array.isArray(ageGroups)) return map;

  for (const group of ageGroups) {
    if (!group || !Array.isArray(group.categories)) continue;
    for (const cat of group.categories) {
      if (!cat || cat.id === null || cat.id === undefined) continue;
      const resolved =
        cleanCategoryText(cat.code) ||
        cleanCategoryText(cat.categoryName) ||
        cleanCategoryText(cat.name);
      if (resolved) {
        map.set(String(cat.id), resolved);
      }
    }
  }

  return map;
}

export function resolveOwlcmsAthleteCategory(
  ath: any,
  categoryMap: Map<string, string>,
  fallback = 'OPEN'
): string {
  const fromCode = cleanCategoryText(ath?.categoryCode);
  if (fromCode) return fromCode;

  if (ath?.category !== null && ath?.category !== undefined) {
    const mapped = categoryMap.get(String(ath.category));
    if (mapped) return mapped;
  }

  const fromName = cleanCategoryText(ath?.categoryName);
  if (fromName) return fromName;

  const fromCategoryText = cleanCategoryText(ath?.category);
  if (fromCategoryText) return fromCategoryText;

  return fallback;
}

export function enrichOwlcmsParticipations(
  ath: any,
  categoryMap: Map<string, string>
): any[] {
  if (!Array.isArray(ath?.participations)) return [];

  return ath.participations.map((p: any) => {
    if (!p || typeof p !== 'object') return p;
    const existingCode = cleanCategoryText(p.categoryCode);
    if (existingCode) {
      return existingCode === p.categoryCode
        ? p
        : { ...p, categoryCode: existingCode };
    }

    const rawId = p.category ?? p.id?.categoryId;
    const mapped =
      rawId !== null && rawId !== undefined
        ? categoryMap.get(String(rawId))
        : undefined;
    const fallbackText =
      mapped ||
      cleanCategoryText(p.categoryName) ||
      cleanCategoryText(p.category);

    return fallbackText ? { ...p, categoryCode: fallbackText } : p;
  });
}
