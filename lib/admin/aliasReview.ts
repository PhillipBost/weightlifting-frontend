export const ALIAS_REVIEW_CATEGORIES = [
  'alias_decouple_review',
  'usaw_transitive_collision',
] as const;

export const ALIAS_REVIEW_FILTER = 'alias_decouple';

export const IDENTITY_CONFLICT_CATEGORIES = [
  'shared_membership_number',
  'conflicting_shard_write',
] as const;

export const IDENTITY_CONFLICT_FILTER = 'identity_conflict';

export const ALIAS_REVIEW_BACKEND_ERROR_CODE =
  'ALIAS_REVIEW_RESOLUTION_ENDPOINT_REQUIRED';

export const ALIAS_REVIEW_BACKEND_REQUIRED_MESSAGE =
  'Alias separation reviews must be resolved through the transactional alias resolver endpoint (/api/admin/review-queue/resolve-alias) with an explicit action and reason. No records were changed.';

export const RESOLVE_ALIAS_REVIEW_RPC = 'resolve_alias_review';

export type AliasReviewCategory =
  (typeof ALIAS_REVIEW_CATEGORIES)[number];

export type IdentityConflictCategory =
  (typeof IDENTITY_CONFLICT_CATEGORIES)[number];

export type AliasReviewAction = 'APPROVE_SEPARATION' | 'VERIFY_NO_CHANGE';

export function isAliasReviewCategory(
  category: unknown
): category is AliasReviewCategory {
  return (
    typeof category === 'string' &&
    ALIAS_REVIEW_CATEGORIES.some((candidate) => candidate === category)
  );
}

export function isIdentityConflictCategory(
  category: unknown
): category is IdentityConflictCategory {
  return (
    typeof category === 'string' &&
    IDENTITY_CONFLICT_CATEGORIES.some((candidate) => candidate === category)
  );
}

export interface AliasEdgeSnapshot {
  alias_id?: string | number | null;
  usaw_lifter_id?: string | number | null;
  iwf_db_lifter_id?: string | number | null;
  iwf_db_lifter_id_2?: string | number | null;
  owlcms_lifter_id?: string | number | null;
  owlcms_lifter_id_2?: string | number | null;
  match_confidence?: string | number | null;
  manual_override?: boolean | null;
  created_at?: string | null;
  updated_at?: string | null;
  matching_evaluations?: unknown[];
}

export type AliasNodeSource = 'usaw' | 'iwf' | 'owlcms';

export interface HydratedAliasMeetLink {
  meetId: number;
  meetName: string | null;
  date: string | null;
  url: string;
}

export interface HydratedAliasNode {
  key: string;
  source: AliasNodeSource;
  dbId: number;
  name: string | null;
  membershipNumber?: string | null;
  internalId?: string | null;
  sport80Url?: string | null;
  iwfLifterId?: number | null;
  birthYear?: number | null;
  gender?: string | null;
  countryCode?: string | null;
  countryName?: string | null;
  clubName?: string | null;
  wso?: string | null;
  meetCount?: number | null;
  recentMeets?: HydratedAliasMeetLink[];
  profileUrl?: string | null;
  officialBioUrl?: string | null;
}

export interface HydratedAliasProfiles {
  usaw: Record<string, HydratedAliasNode>;
  iwf: Record<string, HydratedAliasNode>;
  owlcms: Record<string, HydratedAliasNode>;
}

export interface AnalyzedAliasEdge {
  aliasId: string;
  edge: AliasEdgeSnapshot;
  nodeKeys: string[];
  nodes: HydratedAliasNode[];
  confidence: number | null;
  hasNameMismatch: boolean;
  separatesUsawProfiles: boolean;
  fullySeparatesAllUsaw: boolean;
  liesBetweenUsawProfiles: boolean;
  isSoleBridge: boolean;
}

export interface AliasGraphAnalysis {
  nodes: HydratedAliasNode[];
  nodesByKey: Record<string, HydratedAliasNode>;
  nodesBySource: {
    usaw: HydratedAliasNode[];
    iwf: HydratedAliasNode[];
    owlcms: HydratedAliasNode[];
  };
  edges: AnalyzedAliasEdge[];
  usawNodeKeys: string[];
  hasConnectedUsawConflict: boolean;
  singleCutAliasIds: string[];
  soleBridgeAliasId: string | null;
  requiresMultipleCuts: boolean;
}

export interface ResultingAthleteGroup {
  id: string;
  nodes: HydratedAliasNode[];
  usaw: HydratedAliasNode[];
  iwf: HydratedAliasNode[];
  owlcms: HydratedAliasNode[];
  hasUsawConflict: boolean;
}

export interface AliasRemovalSimulation {
  groups: ResultingAthleteGroup[];
  conflictingGroups: ResultingAthleteGroup[];
  isCleanSeparation: boolean;
  removedCount: number;
}

export function makeAliasNodeKey(source: AliasNodeSource, dbId: number): string {
  return `${source}:${dbId}`;
}

function toPositiveInt(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function normalizeNameTokens(name: string): string[] {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 0)
    .sort();
}

export function areAthleteNamesLikelySame(
  nameA?: string | null,
  nameB?: string | null
): boolean | null {
  if (!nameA || !nameB) return null;
  const tokensA = normalizeNameTokens(nameA);
  const tokensB = normalizeNameTokens(nameB);
  if (tokensA.length === 0 || tokensB.length === 0) return null;

  if (
    tokensA.length === tokensB.length &&
    tokensA.every((token, idx) => token === tokensB[idx])
  ) {
    return true;
  }

  // Handle middle names/initials when at least 2 tokens match cleanly
  const [shorter, longer] =
    tokensA.length <= tokensB.length ? [tokensA, tokensB] : [tokensB, tokensA];
  if (shorter.length >= 2) {
    const longerSet = new Set(longer);
    if (shorter.every((token) => longerSet.has(token))) {
      return true;
    }
  }

  return false;
}

export function extractEdgeEndpointRefs(
  edge: AliasEdgeSnapshot
): Array<{ source: AliasNodeSource; dbId: number; key: string }> {
  const refs: Array<{ source: AliasNodeSource; dbId: number; key: string }> = [];
  const push = (source: AliasNodeSource, raw: unknown) => {
    const dbId = toPositiveInt(raw);
    if (!dbId) return;
    const key = makeAliasNodeKey(source, dbId);
    if (!refs.some((r) => r.key === key)) {
      refs.push({ source, dbId, key });
    }
  };

  push('usaw', edge.usaw_lifter_id);
  push('iwf', edge.iwf_db_lifter_id);
  push('iwf', edge.iwf_db_lifter_id_2);
  push('owlcms', edge.owlcms_lifter_id);
  push('owlcms', edge.owlcms_lifter_id_2);
  return refs;
}

function buildAdjacency(
  nodeKeys: string[],
  edges: Array<{ aliasId: string; nodeKeys: string[] }>
): Map<string, Set<string>> {
  const adj = new Map<string, Set<string>>();
  for (const key of nodeKeys) {
    adj.set(key, new Set<string>());
  }
  for (const edge of edges) {
    for (let i = 0; i < edge.nodeKeys.length; i++) {
      for (let j = i + 1; j < edge.nodeKeys.length; j++) {
        const a = edge.nodeKeys[i];
        const b = edge.nodeKeys[j];
        if (!adj.has(a)) adj.set(a, new Set());
        if (!adj.has(b)) adj.set(b, new Set());
        adj.get(a)!.add(b);
        adj.get(b)!.add(a);
      }
    }
  }
  return adj;
}

function computeConnectedComponents(
  nodeKeys: string[],
  edges: Array<{ aliasId: string; nodeKeys: string[] }>
): string[][] {
  const adj = buildAdjacency(nodeKeys, edges);
  const visited = new Set<string>();
  const components: string[][] = [];

  for (const start of nodeKeys) {
    if (visited.has(start)) continue;
    const component: string[] = [];
    const queue: string[] = [start];
    visited.add(start);
    while (queue.length > 0) {
      const current = queue.shift()!;
      component.push(current);
      for (const neighbor of adj.get(current) || []) {
        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          queue.push(neighbor);
        }
      }
    }
    components.push(component);
  }
  return components;
}

function shortestDistance(
  adj: Map<string, Set<string>>,
  start: string,
  target: string
): number {
  if (start === target) return 0;
  const visited = new Set<string>([start]);
  const queue: Array<{ node: string; dist: number }> = [{ node: start, dist: 0 }];
  while (queue.length > 0) {
    const { node, dist } = queue.shift()!;
    for (const neighbor of adj.get(node) || []) {
      if (neighbor === target) return dist + 1;
      if (!visited.has(neighbor)) {
        visited.add(neighbor);
        queue.push({ node: neighbor, dist: dist + 1 });
      }
    }
  }
  return Number.POSITIVE_INFINITY;
}

function countUsawStats(components: string[][]): {
  usawComponentCount: number;
  maxUsawInComponent: number;
} {
  let usawComponentCount = 0;
  let maxUsawInComponent = 0;
  for (const comp of components) {
    const usawCount = comp.filter((k) => k.startsWith('usaw:')).length;
    if (usawCount > 0) {
      usawComponentCount += 1;
      if (usawCount > maxUsawInComponent) {
        maxUsawInComponent = usawCount;
      }
    }
  }
  return { usawComponentCount, maxUsawInComponent };
}

export function analyzeAliasGraph(
  aliasEdges: AliasEdgeSnapshot[],
  hydratedProfiles?: HydratedAliasProfiles | null,
  fallbackUsawProfiles?: Array<Record<string, unknown>>,
  fallbackIwfProfiles?: Array<Record<string, unknown>>,
  fallbackOwlcmsProfiles?: Array<Record<string, unknown>>
): AliasGraphAnalysis {
  const nodesByKey: Record<string, HydratedAliasNode> = {};

  const upsertNode = (node: HydratedAliasNode) => {
    const existing = nodesByKey[node.key];
    if (!existing) {
      nodesByKey[node.key] = node;
      return;
    }
    nodesByKey[node.key] = {
      ...existing,
      ...node,
      name: node.name || existing.name,
      membershipNumber: node.membershipNumber ?? existing.membershipNumber ?? null,
      internalId: node.internalId ?? existing.internalId ?? null,
      sport80Url: node.sport80Url ?? existing.sport80Url ?? null,
      iwfLifterId: node.iwfLifterId ?? existing.iwfLifterId ?? null,
      birthYear: node.birthYear ?? existing.birthYear ?? null,
      gender: node.gender ?? existing.gender ?? null,
      countryCode: node.countryCode ?? existing.countryCode ?? null,
      countryName: node.countryName ?? existing.countryName ?? null,
      clubName: node.clubName ?? existing.clubName ?? null,
      wso: node.wso ?? existing.wso ?? null,
      meetCount: node.meetCount ?? existing.meetCount ?? null,
      recentMeets:
        node.recentMeets && node.recentMeets.length > 0
          ? node.recentMeets
          : existing.recentMeets,
      profileUrl: node.profileUrl ?? existing.profileUrl ?? null,
      officialBioUrl: node.officialBioUrl ?? existing.officialBioUrl ?? null,
    };
  };

  // 1. Seed from fallback snapshot USAW, IWF, and OWLCMS profiles
  for (const profile of fallbackUsawProfiles || []) {
    const dbId = toPositiveInt(profile.lifter_id ?? profile.usaw_lifter_id);
    if (!dbId) continue;
    const rawName =
      profile.athlete_name ?? profile.usaw_athlete_name ?? profile.name;
    const name = rawName ? String(rawName).trim() || null : null;
    const membershipRaw = profile.membership_number ?? profile.membershipNumber;
    const internalRaw = profile.internal_id;
    const internalId = internalRaw != null ? String(internalRaw).trim() : null;
    upsertNode({
      key: makeAliasNodeKey('usaw', dbId),
      source: 'usaw',
      dbId,
      name,
      membershipNumber: membershipRaw ? String(membershipRaw).trim() : null,
      internalId,
      sport80Url: internalId
        ? `https://usaweightlifting.sport80.com/public/rankings/member/${encodeURIComponent(internalId)}`
        : null,
      profileUrl: `/athlete/u-${encodeURIComponent(String(dbId))}`,
    });
  }

  for (const profile of fallbackIwfProfiles || []) {
    const dbId = toPositiveInt(profile.db_lifter_id ?? profile.iwf_db_lifter_id);
    if (!dbId) continue;
    const iwfPublicId = toPositiveInt(profile.iwf_lifter_id);
    const rawName = profile.athlete_name ?? profile.name;
    const name = rawName ? String(rawName).trim() || null : null;
    const birthYear = toPositiveInt(profile.birth_year);
    upsertNode({
      key: makeAliasNodeKey('iwf', dbId),
      source: 'iwf',
      dbId,
      name,
      iwfLifterId: iwfPublicId,
      birthYear,
      gender: profile.gender ? String(profile.gender).trim() : null,
      countryCode: profile.country_code ? String(profile.country_code).trim() : null,
      profileUrl: iwfPublicId
        ? `/athlete/iwf/${encodeURIComponent(String(iwfPublicId))}`
        : null,
    });
  }

  for (const profile of fallbackOwlcmsProfiles || []) {
    const dbId = toPositiveInt(profile.lifter_id ?? profile.owlcms_lifter_id);
    if (!dbId) continue;
    const rawName = profile.athlete_name ?? profile.name;
    const name = rawName ? String(rawName).trim() || null : null;
    const birthYear = toPositiveInt(profile.birth_year);
    const membershipRaw = profile.membership_number ?? profile.membershipNumber;
    upsertNode({
      key: makeAliasNodeKey('owlcms', dbId),
      source: 'owlcms',
      dbId,
      name,
      membershipNumber: membershipRaw ? String(membershipRaw).trim() : null,
      birthYear,
      gender: profile.gender ? String(profile.gender).trim() : null,
      countryCode: profile.country_code ? String(profile.country_code).trim() : null,
      clubName: profile.club_name ? String(profile.club_name).trim() : null,
      profileUrl: `/athlete/owlcms/${encodeURIComponent(String(dbId))}`,
    });
  }

  // 2. Overlay live hydrated profiles (authoritative live names/metadata)
  if (hydratedProfiles) {
    for (const source of ['usaw', 'iwf', 'owlcms'] as const) {
      const bucket = hydratedProfiles[source];
      if (!bucket) continue;
      for (const node of Object.values(bucket)) {
        if (node && node.key) {
          upsertNode(node);
        }
      }
    }
  }

  // 3. Ensure every endpoint referenced in aliasEdges exists as a node
  const normalizedEdges: Array<{
    aliasId: string;
    edge: AliasEdgeSnapshot;
    nodeKeys: string[];
    confidence: number | null;
  }> = [];

  for (const edge of aliasEdges) {
    if (edge.alias_id === null || edge.alias_id === undefined) continue;
    const aliasId = String(edge.alias_id);
    const refs = extractEdgeEndpointRefs(edge);
    for (const ref of refs) {
      if (!nodesByKey[ref.key]) {
        upsertNode({
          key: ref.key,
          source: ref.source,
          dbId: ref.dbId,
          name: null,
          profileUrl:
            ref.source === 'usaw'
              ? `/athlete/u-${encodeURIComponent(String(ref.dbId))}`
              : ref.source === 'owlcms'
                ? `/athlete/owlcms/${encodeURIComponent(String(ref.dbId))}`
                : null,
        });
      }
    }
    const parsedConfidence =
      edge.match_confidence !== null &&
      edge.match_confidence !== undefined &&
      !Number.isNaN(Number(edge.match_confidence))
        ? Number(edge.match_confidence)
        : null;

    normalizedEdges.push({
      aliasId,
      edge,
      nodeKeys: refs.map((r) => r.key),
      confidence: parsedConfidence,
    });
  }

  const allNodeKeys = Object.keys(nodesByKey);
  const usawNodeKeys = allNodeKeys.filter((k) => k.startsWith('usaw:'));
  const baseComponents = computeConnectedComponents(allNodeKeys, normalizedEdges);
  const baseStats = countUsawStats(baseComponents);
  const hasConnectedUsawConflict = baseStats.maxUsawInComponent >= 2;
  const baseAdj = buildAdjacency(allNodeKeys, normalizedEdges);

  // Pairwise baseline distances between connected USAW nodes
  const connectedUsawPairs: Array<{ a: string; b: string; dist: number }> = [];
  if (hasConnectedUsawConflict) {
    for (let i = 0; i < usawNodeKeys.length; i++) {
      for (let j = i + 1; j < usawNodeKeys.length; j++) {
        const dist = shortestDistance(baseAdj, usawNodeKeys[i], usawNodeKeys[j]);
        if (Number.isFinite(dist)) {
          connectedUsawPairs.push({ a: usawNodeKeys[i], b: usawNodeKeys[j], dist });
        }
      }
    }
  }

  const analyzedEdges: AnalyzedAliasEdge[] = normalizedEdges.map((item) => {
    const remaining = normalizedEdges.filter((other) => other.aliasId !== item.aliasId);
    const afterComponents = computeConnectedComponents(allNodeKeys, remaining);
    const afterStats = countUsawStats(afterComponents);

    const separatesUsawProfiles =
      hasConnectedUsawConflict &&
      afterStats.usawComponentCount > baseStats.usawComponentCount;
    const fullySeparatesAllUsaw =
      hasConnectedUsawConflict && afterStats.maxUsawInComponent <= 1;

    let liesBetweenUsawProfiles = separatesUsawProfiles;
    if (!liesBetweenUsawProfiles && connectedUsawPairs.length > 0) {
      const afterAdj = buildAdjacency(allNodeKeys, remaining);
      for (const pair of connectedUsawPairs) {
        const newDist = shortestDistance(afterAdj, pair.a, pair.b);
        if (newDist > pair.dist) {
          liesBetweenUsawProfiles = true;
          break;
        }
      }
    }

    const endpointNodes = item.nodeKeys
      .map((k) => nodesByKey[k])
      .filter((n): n is HydratedAliasNode => Boolean(n));

    let hasNameMismatch = false;
    if (endpointNodes.length >= 2) {
      for (let i = 0; i < endpointNodes.length; i++) {
        for (let j = i + 1; j < endpointNodes.length; j++) {
          const same = areAthleteNamesLikelySame(
            endpointNodes[i].name,
            endpointNodes[j].name
          );
          if (same === false) {
            hasNameMismatch = true;
            break;
          }
        }
        if (hasNameMismatch) break;
      }
    }

    return {
      aliasId: item.aliasId,
      edge: item.edge,
      nodeKeys: item.nodeKeys,
      nodes: endpointNodes,
      confidence: item.confidence,
      hasNameMismatch,
      separatesUsawProfiles,
      fullySeparatesAllUsaw,
      liesBetweenUsawProfiles,
      isSoleBridge: false,
    };
  });

  const singleCutAliasIds = analyzedEdges
    .filter((e) => e.fullySeparatesAllUsaw)
    .map((e) => e.aliasId);
  const soleBridgeAliasId =
    singleCutAliasIds.length === 1 ? singleCutAliasIds[0] : null;
  const requiresMultipleCuts =
    hasConnectedUsawConflict && singleCutAliasIds.length === 0;

  for (const edge of analyzedEdges) {
    edge.isSoleBridge =
      soleBridgeAliasId !== null && edge.aliasId === soleBridgeAliasId;
  }

  // Diagnostic priority sort: bridges that cleanly separate USAW profiles first,
  // then partial bridges, then name mismatches, then edges between USAW nodes,
  // then lowest confidence first, then newest created_at.
  analyzedEdges.sort((a, b) => {
    if (a.fullySeparatesAllUsaw !== b.fullySeparatesAllUsaw) {
      return a.fullySeparatesAllUsaw ? -1 : 1;
    }
    if (a.separatesUsawProfiles !== b.separatesUsawProfiles) {
      return a.separatesUsawProfiles ? -1 : 1;
    }
    if (a.hasNameMismatch !== b.hasNameMismatch) {
      return a.hasNameMismatch ? -1 : 1;
    }
    if (a.liesBetweenUsawProfiles !== b.liesBetweenUsawProfiles) {
      return a.liesBetweenUsawProfiles ? -1 : 1;
    }
    const confA = a.confidence ?? 101;
    const confB = b.confidence ?? 101;
    if (confA !== confB) return confA - confB;
    const timeA = a.edge.created_at ? new Date(a.edge.created_at).getTime() : 0;
    const timeB = b.edge.created_at ? new Date(b.edge.created_at).getTime() : 0;
    if (timeA !== timeB) return timeB - timeA;
    return a.aliasId.localeCompare(b.aliasId);
  });

  const sortNodes = (list: HydratedAliasNode[]) =>
    list.sort((a, b) => {
      const nameA = (a.name || '').toLowerCase();
      const nameB = (b.name || '').toLowerCase();
      if (nameA && nameB && nameA !== nameB) return nameA.localeCompare(nameB);
      return a.dbId - b.dbId;
    });

  const nodes = Object.values(nodesByKey);
  const nodesBySource = {
    usaw: sortNodes(nodes.filter((n) => n.source === 'usaw')),
    iwf: sortNodes(nodes.filter((n) => n.source === 'iwf')),
    owlcms: sortNodes(nodes.filter((n) => n.source === 'owlcms')),
  };

  return {
    nodes,
    nodesByKey,
    nodesBySource,
    edges: analyzedEdges,
    usawNodeKeys,
    hasConnectedUsawConflict,
    singleCutAliasIds,
    soleBridgeAliasId,
    requiresMultipleCuts,
  };
}

export function simulateAliasRemoval(
  analysis: AliasGraphAnalysis,
  removedAliasIds: string[]
): AliasRemovalSimulation {
  const removeSet = new Set(removedAliasIds.filter(Boolean));
  const remainingEdges = analysis.edges.filter((e) => !removeSet.has(e.aliasId));
  const removedCount = analysis.edges.length - remainingEdges.length;

  const components = computeConnectedComponents(
    Object.keys(analysis.nodesByKey),
    remainingEdges
  );

  const groups: ResultingAthleteGroup[] = components.map((comp, idx) => {
    const compNodes = comp
      .map((k) => analysis.nodesByKey[k])
      .filter((n): n is HydratedAliasNode => Boolean(n));
    const usaw = compNodes
      .filter((n) => n.source === 'usaw')
      .sort((a, b) => a.dbId - b.dbId);
    const iwf = compNodes
      .filter((n) => n.source === 'iwf')
      .sort((a, b) => a.dbId - b.dbId);
    const owlcms = compNodes
      .filter((n) => n.source === 'owlcms')
      .sort((a, b) => a.dbId - b.dbId);
    return {
      id: `group-${idx + 1}`,
      nodes: compNodes,
      usaw,
      iwf,
      owlcms,
      hasUsawConflict: usaw.length > 1,
    };
  });

  // Sort groups deterministically: USAW-bearing groups first (by name/dbId), then largest
  groups.sort((a, b) => {
    if (a.usaw.length > 0 && b.usaw.length === 0) return -1;
    if (a.usaw.length === 0 && b.usaw.length > 0) return 1;
    const labelA = (a.usaw[0]?.name || a.nodes[0]?.name || '').toLowerCase();
    const labelB = (b.usaw[0]?.name || b.nodes[0]?.name || '').toLowerCase();
    if (labelA !== labelB) return labelA.localeCompare(labelB);
    return (a.nodes[0]?.dbId || 0) - (b.nodes[0]?.dbId || 0);
  });

  const conflictingGroups = groups.filter((g) => g.hasUsawConflict);
  const isCleanSeparation = analysis.hasConnectedUsawConflict
    ? conflictingGroups.length === 0
    : removedCount > 0;

  return {
    groups,
    conflictingGroups,
    isCleanSeparation,
    removedCount,
  };
}

export interface ResolveAliasReviewResult {
  success: boolean;
  review_id?: string;
  action?: AliasReviewAction;
  ticket_status?: 'resolved' | 'verified_no_change' | 'under_review' | null;
  selected_alias_ids?: string[];
  removed_count?: number;
  removed_aliases?: Array<Record<string, unknown>>;
  removed_alias?: Record<string, unknown> | null;
  affected_entities?: {
    usaw?: number[];
    iwf?: number[];
    owlcms?: number[];
  };
  shards_enqueued?: number;
  evaluations_blacklisted?: number;
  result?: Record<string, unknown> | null;
  error?: string;
}
