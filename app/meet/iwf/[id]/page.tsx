'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { supabaseIWF, IWFMeetResult } from '../../../../lib/supabaseIWF';
import { adaptIWFResults } from '../../../../lib/adapters/iwfAdapter';
import { ArrowLeft, Calendar, MapPin, Trophy, Users, ExternalLink, ChevronDown, ChevronRight, Mountain, Database, Medal } from 'lucide-react';
import { ThemeSwitcher } from '../../../components/ThemeSwitcher';
import { navigateBackOrHome } from '../../../lib/navigation';
import { GamxMeetColumnTooltip, GamxMeetHeading } from '../../../components/GamxMeetTooltips';
import { useMeetCountryLocations } from '../../../hooks/useMeetCountryLocations';
import { useRegisterReportingPage } from '../../../components/reporting/ReportingModeProvider';
import {
  FlaggableTarget,
  FlaggableRowPill,
  useFlaggableRowProps,
} from '../../../components/reporting/FlaggableTarget';
import { useMeetAnnotations } from '../../../hooks/usePublicAnnotations';
import { PublicAnnotationBanner } from '../../../components/reporting/PublicAnnotationBanner';
import { PublicAnnotationBadge } from '../../../components/reporting/PublicAnnotationBadge';
import type {
  LinkedFederationMeet,
  LinkedOwlcmsMeet,
  OwlcmsResultEnrichment,
  OwlcmsSessionsMap,
} from '../../../../lib/utils/meetShard';
import {
  buildOwlcmsParticipationGroups,
  getLinkedMeetCoordinates,
  hasOwlcmsParticipations,
  type OwlcmsRankedResultFields,
} from '../../../../lib/owlcms/meetMetadata';
import {
  LinkedFederationMeetLinks,
  LinkedOwlcmsMeetLinks,
  MeetEnrichmentViewMode,
  OwlcmsEnrichmentDrawer,
  OwlcmsInlineMetadata,
  OwlcmsSingleAthleteBadge,
  OwlcmsViewToggle,
} from '../../../components/owlcms/OwlcmsEnrichment';
import dynamic from 'next/dynamic';

const MeetHubSpokeMap = dynamic(() => import('../../../components/MeetHubSpokeMap'), { ssr: false });
import {
  Ad, Ae, Af, Ag, Ai, Al, Am, Ao, Aq, Ar, As, At, Au, Aw, Ax, Az,
  Ba, Bb, Bd, Be, Bf, Bg, Bh, Bi, Bj, Bl, Bm, Bn, Bo, Bq, Br, Bs, Bt, Bv, Bw, By, Bz,
  Ca, Cc, Cd, Cf, Cg, Ch, Ci, Ck, Cl, Cm, Cn, Co, Cr, Cu, Cv, Cw, Cx, Cy, Cz,
  De, Dj, Dk, Dm, Do, Dz, Ec, Ee, Eg, Er, Es, Et,
  Fi, Fj, Fk, Fm, Fo, Fr, Ga, Gb, Gd, Ge, Gf, Gg, Gh, Gi, Gl, Gm, Gn, Gp, Gq, Gr, Gs, Gt, Gu, Gw, Gy,
  Hk, Hm, Hn, Hr, Ht, Hu, Id, Ie, Im, In, Io, Iq, Ir, Is, It,
  Je, Jm, Jo, Jp, Ke, Kg, Kh, Ki, Km, Kn, Kp, Kr, Kw, Ky, Kz,
  La, Lb, Lc, Li, Lk, Lr, Ls, Lt, Lu, Lv, Ly, Ma, Mc, Md, Me, Mf, Mg, Mh, Mk, Ml, Mm, Mn, Mo, Mp, Mq, Mr, Ms, Mt, Mu, Mv, Mw, Mx, My, Mz,
  Na, Nc, Ne, Nf, Ng, Ni, Nl, No, Np, Nr, Nu, Nz, Om, Pa, Pe, Pf, Pg, Ph, Pk, Pl, Pm, Pn, Pr, Ps, Pt, Pw, Py,
  Qa, Re, Ro, Rs, Ru, Rw, Sa, Sb, Sc, Sd, Se, Sg, Sh, Si, Sj, Sk, Sl, Sm, Sn, So, Sr, Ss, St, Sv, Sx, Sy, Sz,
  Tc, Td, Tf, Tg, Th, Tj, Tk, Tl, Tm, Tn, To, Tr, Tt, Tv, Tw, Tz, Ua, Ug, Um, Us, Uy, Uz,
  Va, Vc, Ve, Vg, Vi, Vn, Vu, Wf, Ws, Xk, Ye, Yt, Za, Zm, Zw,
  GbEng, GbSct, GbWls
} from 'react-flag-icons';

// Custom ROC (Russian Olympic Committee) flag component
const RocFlag: React.FC<{ style?: React.CSSProperties }> = ({ style }) => (
  <img
    src="/roc-flag.svg"
    alt="ROC"
    style={{ ...style, width: '18px', height: 'auto' }}
  />
);

// Custom Israel flag component
const IsraelFlag: React.FC<{ style?: React.CSSProperties }> = ({ style }) => (
  <img
    src="/israel-flag.svg"
    alt="Israel"
    style={{ ...style, width: '18px', height: 'auto' }}
  />
);

// Olympic flag component (for neutral athletes: EOR, IOP, IOA, OAR)
const OlympicFlag: React.FC<{ style?: React.CSSProperties }> = ({ style }) => (
  <img
    src="/Olympic_flag.svg"
    alt="Olympic Neutral"
    style={{ ...style, width: '18px', height: 'auto' }}
  />
);

// ANA (Individual Neutral Athletes) flag component with year detection
const AnaFlag: React.FC<{ style?: React.CSSProperties; year?: number }> = ({ style, year }) => {
  let flagFile = '/Flag_of_the_Individual_Neutral_Athletes_at_the_2024_Summer_Olympics.svg'; // default to 2024

  if (year) {
    if (year <= 2020) {
      flagFile = '/ANA_flag_(2017).svg';
    } else if (year <= 2023) {
      flagFile = '/ANA_flag_(2021)_WA.svg';
    }
  }

  return (
    <img
      src={flagFile}
      alt="ANA"
      style={{ ...style, width: '18px', height: 'auto' }}
    />
  );
};

interface MeetResult extends OwlcmsRankedResultFields {
  result_id: number;
  lifter_name: string;
  lifter_id: number;
  weight_class: string;
  best_snatch: string | null;
  best_cj: string | null;
  total: string | null;
  snatch_lift_1: string | null;
  snatch_lift_2: string | null;
  snatch_lift_3: string | null;
  cj_lift_1: string | null;
  cj_lift_2: string | null;
  cj_lift_3: string | null;
  body_weight_kg: string | null;
  gender: string;
  age_category: string;
  competition_age: number | null;
  wso: string;
  club_name: string;
  lifters?: {
    membership_number?: string;
  } | {
    membership_number?: string;
  }[];
  isDuplicateForAge?: boolean;
  ageAppropriateDivisionName?: string;
  // IWF-specific fields
  iwf_lifter_id?: number | null;
  competition_group?: string | null;
  rank?: number | null;
  qpoints?: number;
  q_youth?: number;
  q_masters?: number;
  country_name?: string | null;
  country_code?: string | null;
  owlcms_enrichment?: OwlcmsResultEnrichment;
}

interface Meet {
  db_meet_id?: number;
  meet_name: string;
  date: string;
  location: string;
  level: string;
  elevation?: number | null;
  iwf_url?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}

const getCountryFlagComponent = (code: string): React.ComponentType<any> | null => {
  if (!code) return null;

  // IOC to component mapping (from iwf-lifter-manager.js country codes)
  const iocMap: Record<string, React.ComponentType<any> | null> = {
    // European countries (IOC codes)
    'ALB': Al, 'AND': Ad, 'ARM': Am, 'AUT': At, 'AZE': Az, 'BEL': Be, 'BIH': Ba, 'BUL': Bg, 'CRO': Hr, 'CYP': Cy,
    'CZE': Cz, 'DEN': Dk, 'EST': Ee, 'FIN': Fi, 'FRA': Fr, 'GEO': Ge, 'GER': De, 'GRE': Gr, 'GBR': Gb, 'HUN': Hu,
    'ISL': Is, 'IRL': Ie, 'ISR': IsraelFlag, 'ITA': It, 'KOS': Xk, 'LAT': Lv, 'LIE': Li, 'LTU': Lt, 'LUX': Lu, 'MDA': Md, 'MON': Mc,
    'MNE': Me, 'NED': Nl, 'NOR': No, 'POL': Pl, 'POR': Pt, 'ROU': Ro, 'RUS': Ru, 'SMR': Sm, 'SRB': Rs, 'SVK': Sk,
    'SVN': Si, 'ESP': Es, 'SWE': Se, 'SUI': Ch, 'TUR': Tr, 'UKR': Ua,
    // Asian countries (IOC codes)
    'AFG': Af, 'BAN': Bd, 'CAM': Kh, 'CHN': Cn, 'HKG': Hk, 'IND': In, 'IDN': Id, 'IRN': Ir, 'JPN': Jp, 'JOR': Jo,
    'KAZ': Kz, 'KOR': Kr, 'KWT': Kw, 'KGZ': Kg, 'LAO': La, 'LBN': Lb, 'MAS': My, 'MGL': Mn, 'MYA': Mm, 'NEP': Np,
    'PAK': Pk, 'PHI': Ph, 'QAT': Qa, 'SGP': Sg, 'THA': Th, 'TJK': Tj, 'TPE': Tw, 'TKM': Tm, 'UZB': Uz, 'VIE': Vn,
    // Americas (IOC codes)
    'ARG': Ar, 'BAR': Bb, 'BRA': Br, 'CAN': Ca, 'CHI': Cl, 'COL': Co, 'CRC': Cr, 'CUB': Cu, 'DOM': Do, 'ECU': Ec,
    'SLV': Sv, 'GUA': Gt, 'HAI': Ht, 'HND': Hn, 'JAM': Jm, 'MEX': Mx, 'PAN': Pa, 'PAR': Py, 'PER': Pe, 'PUR': Pr,
    'URU': Uy, 'USA': Us, 'VEN': Ve,
    // Oceania (IOC codes)
    'AUS': Au, 'FIJ': Fj, 'NZL': Nz, 'PNG': Pg, 'SAM': Ws, 'TON': To,
    // Africa (IOC codes)
    'ALG': Dz, 'ANG': Ao, 'BOT': Bw, 'BWA': Bw, 'CMR': Cm, 'EGY': Eg, 'ETH': Et, 'GHA': Gh, 'KEN': Ke, 'LIB': Ly,
    'MAR': Ma, 'MRI': Mu, 'MOZ': Mz, 'NAM': Na, 'NGA': Ng, 'RWA': Rw, 'RSA': Za, 'SUD': Sd, 'TAN': Tz, 'TUN': Tn,
    'UGA': Ug, 'ZIM': Zw,
    // Special/Neutral codes
    'AIN': AnaFlag, 'ANA': AnaFlag, 'EOR': OlympicFlag, 'IOP': OlympicFlag, 'OAR': OlympicFlag, 'VAN': Vu, 'WRT': OlympicFlag, 'KUW': Kw, 'MLT': Mt, 'INA': Id, 'BRN': Bn, 'UAE': Ae, 'TGA': To, 'PRK': Kp,
    'PLE': Ps, 'NMI': Mp, 'NGR': Ng, 'KSA': Sa, 'IRI': Ir, 'ARU': Aw, 'ASA': As, 'BDI': Bi, 'BLR': By, 'BOL': Bo,
    'BRU': Bn, 'CGO': Cg, 'COD': Cd, 'COK': Ck, 'COM': Km, 'CPV': Cv, 'CUR': Cw, 'ENG': GbEng, 'ESA': Sv, 'FSM': Fm,
    'GAM': Gm, 'GEQ': Gq, 'GIB': Gi, 'GUI': Gn, 'GUM': Gu, 'GUY': Gy, 'HON': Hn, 'IOA': OlympicFlag, 'IRQ': Iq, 'KIR': Ki,
    'KRI': Ki, 'LBA': Ly, 'LBR': Lr, 'LES': Ls, 'MAC': Mo, 'MAD': Mg, 'MAW': Mw, 'MHL': Mh, 'MTN': Mr, 'NCA': Ni,
    'NCL': Nc, 'NIC': Ni, 'NIR': GbWls, 'NIU': Nu, 'NRU': Nr, 'OMA': Om, 'PLW': Pw, 'ROC': RocFlag, 'RWF': null, 'SCO': GbSct,
    'SEN': Sn, 'SEY': Sc, 'SLE': Sl, 'SLO': Si, 'SOL': Sb, 'SRI': Lk, 'SWZ': Sz, 'SYR': Sy, 'TAH': Pf, 'TCA': Tc,
    'TLS': Tl, 'TTO': Tt, 'TUV': Tv, 'VIN': Vc, 'WAL': GbWls, 'WLF': Wf, 'YEM': Ye, 'ZAM': Zm, 'ZAN': Tz,
    // Also support ISO 2-letter codes directly
    'AD': Ad, 'AE': Ae, 'AF': Af, 'AG': Ag, 'AI': Ai, 'AL': Al, 'AM': Am, 'AO': Ao, 'AQ': Aq, 'AR': Ar, 'AS': As, 'AT': At,
    'AU': Au, 'AW': Aw, 'AX': Ax, 'AZ': Az, 'BA': Ba, 'BB': Bb, 'BD': Bd, 'BE': Be, 'BF': Bf, 'BG': Bg, 'BH': Bh, 'BI': Bi,
    'BJ': Bj, 'BL': Bl, 'BM': Bm, 'BN': Bn, 'BO': Bo, 'BQ': Bq, 'BR': Br, 'BS': Bs, 'BT': Bt, 'BV': Bv, 'BW': Bw, 'BY': By,
    'BZ': Bz, 'CA': Ca, 'CC': Cc, 'CD': Cd, 'CF': Cf, 'CG': Cg, 'CH': Ch, 'CI': Ci, 'CK': Ck, 'CL': Cl, 'CM': Cm, 'CN': Cn,
    'CO': Co, 'CR': Cr, 'CU': Cu, 'CV': Cv, 'CW': Cw, 'CX': Cx, 'CY': Cy, 'CZ': Cz, 'DE': De, 'DJ': Dj, 'DK': Dk, 'DM': Dm,
    'DO': Do, 'DZ': Dz, 'EC': Ec, 'EE': Ee, 'EG': Eg, 'ER': Er, 'ES': Es, 'ET': Et, 'FI': Fi, 'FJ': Fj, 'FK': Fk,
    'FM': Fm, 'FO': Fo, 'FR': Fr, 'GA': Ga, 'GB': Gb, 'GD': Gd, 'GE': Ge, 'GF': Gf, 'GG': Gg, 'GH': Gh, 'GI': Gi, 'GL': Gl,
    'GM': Gm, 'GN': Gn, 'GP': Gp, 'GQ': Gq, 'GR': Gr, 'GS': Gs, 'GT': Gt, 'GU': Gu, 'GW': Gw, 'GY': Gy, 'HK': Hk, 'HM': Hm,
    'HN': Hn, 'HR': Hr, 'HT': Ht, 'HU': Hu, 'ID': Id, 'IE': Ie, 'IL': IsraelFlag, 'IM': Im, 'IN': In, 'IO': Io, 'IQ': Iq, 'IR': Ir,
    'IS': Is, 'IT': It, 'JE': Je, 'JM': Jm, 'JO': Jo, 'JP': Jp, 'KE': Ke, 'KG': Kg, 'KH': Kh, 'KI': Ki, 'KM': Km, 'KN': Kn,
    'KP': Kp, 'KR': Kr, 'KW': Kw, 'KY': Ky, 'KZ': Kz, 'XK': Xk, 'LA': La, 'LB': Lb, 'LC': Lc, 'LI': Li, 'LK': Lk, 'LR': Lr, 'LS': Ls,
    'LT': Lt, 'LU': Lu, 'LV': Lv, 'LY': Ly, 'MA': Ma, 'MC': Mc, 'MD': Md, 'ME': Me, 'MF': Mf, 'MG': Mg, 'MH': Mh, 'MK': Mk,
    'ML': Ml, 'MM': Mm, 'MN': Mn, 'MO': Mo, 'MP': Mp, 'MQ': Mq, 'MR': Mr, 'MS': Ms, 'MT': Mt, 'MU': Mu, 'MV': Mv, 'MW': Mw,
    'MX': Mx, 'MY': My, 'MZ': Mz, 'NA': Na, 'NC': Nc, 'NE': Ne, 'NF': Nf, 'NG': Ng, 'NI': Ni, 'NL': Nl, 'NO': No, 'NP': Np,
    'NR': Nr, 'NU': Nu, 'NZ': Nz, 'OM': Om, 'PA': Pa, 'PE': Pe, 'PF': Pf, 'PG': Pg, 'PH': Ph, 'PK': Pk, 'PL': Pl, 'PM': Pm,
    'PN': Pn, 'PR': Pr, 'PS': Ps, 'PT': Pt, 'PW': Pw, 'PY': Py, 'QA': Qa, 'RE': Re, 'RO': Ro, 'RS': Rs, 'RU': Ru, 'RW': Rw,
    'SA': Sa, 'SB': Sb, 'SC': Sc, 'SD': Sd, 'SE': Se, 'SG': Sg, 'SH': Sh, 'SI': Si, 'SJ': Sj, 'SK': Sk, 'SL': Sl, 'SM': Sm,
    'SN': Sn, 'SO': So, 'SR': Sr, 'SS': Ss, 'ST': St, 'SV': Sv, 'SX': Sx, 'SY': Sy, 'SZ': Sz, 'TC': Tc, 'TD': Td, 'TF': Tf,
    'TG': Tg, 'TH': Th, 'TJ': Tj, 'TK': Tk, 'TL': Tl, 'TM': Tm, 'TN': Tn, 'TO': To, 'TR': Tr, 'TT': Tt, 'TV': Tv, 'TW': Tw,
    'TZ': Tz, 'UA': Ua, 'UG': Ug, 'UM': Um, 'US': Us, 'UY': Uy, 'UZ': Uz, 'VA': Va, 'VC': Vc, 'VE': Ve, 'VG': Vg, 'VI': Vi,
    'VN': Vn, 'VU': Vu, 'WF': Wf, 'WS': Ws, 'YE': Ye, 'YT': Yt, 'ZA': Za, 'ZM': Zm, 'ZW': Zw,
    'GbEng': GbEng, 'GbSct': GbSct, 'GbWls': GbWls,
  };

  const normalized = code.toUpperCase().trim();
  const component = iocMap[normalized] || null;
  if (!component && normalized !== '') {
    console.log('DEBUG: No flag component found for code:', `"${code}"`, 'normalized:', `"${normalized}"`);
  }
  return component;
};



const SortIcon = ({ column, sortConfig, division }: {
  column: string;
  sortConfig: { division: string; key: keyof MeetResult | 'place'; direction: 'asc' | 'desc' } | null;
  division: string;
}) => {
  // If no sort is active and this is the "place" column, show it as the default sort (asc)
  if (!sortConfig || sortConfig.division !== division) {
    if (column === 'place') {
      return <span className="text-accent-primary ml-1">↑</span>;
    }
    return <span className="text-app-disabled ml-1">↕</span>;
  }

  if (sortConfig.key !== column) {
    return <span className="text-app-disabled ml-1">↕</span>;
  }

  return (
    <span className="text-accent-primary ml-1">
      {sortConfig.direction === 'asc' ? '↑' : '↓'}
    </span>
  );
};

export default function MeetPage({ params }: { params: Promise<{ id: string }> }) {
  const router = useRouter();
  const [meet, setMeet] = useState<Meet | null>(null);
  const [results, setResults] = useState<MeetResult[]>([]);
  const [linkedOwlcmsMeets, setLinkedOwlcmsMeets] = useState<LinkedOwlcmsMeet[]>([]);
  const [linkedFederationMeets, setLinkedFederationMeets] = useState<LinkedFederationMeet[]>([]);
  const [owlcmsSessions, setOwlcmsSessions] = useState<OwlcmsSessionsMap>({});
  const [enrichmentViewMode, setEnrichmentViewMode] = useState<MeetEnrichmentViewMode>('standard');
  const [expandedEnrichedRows, setExpandedEnrichedRows] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [resolvedParams, setResolvedParams] = useState<{ id: string } | null>(null);
  const [sortConfig, setSortConfig] = useState<{
    division: string;
    key: keyof MeetResult | 'place';
    direction: 'asc' | 'desc';
  } | null>(null);

  useEffect(() => {
    if (meet?.meet_name) {
      document.title = `${meet.meet_name} | IWF | OWLanalytics`;
    }
  }, [meet]);
  /* Updated to match new section titles */
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(new Set(["Men's Results by Division", "Women's Results by Division"]));
  // Weight class cards, All Ages rows, and subcategory rows start collapsed.
  // Keys added when user explicitly opens them (inverted logic = no seeding needed).
  const [expandedSubrows, setExpandedSubrows] = useState<Set<string>>(new Set());
  const [showMenSummary, setShowMenSummary] = useState(false);
  const [showWomenSummary, setShowWomenSummary] = useState(false);
  const [showGamxSummary, setShowGamxSummary] = useState(false);
  const [gamxSortConfig, setGamxSortConfig] = useState<{ key: string; direction: 'asc' | 'desc' }>({ key: 'gamx_total', direction: 'desc' });
  const [menSortConfig, setMenSortConfig] = useState<{
    key: keyof MeetResult | 'rank';
    direction: 'asc' | 'desc';
  } | null>(null);
  const [womenSortConfig, setWomenSortConfig] = useState<{
    key: keyof MeetResult | 'rank';
    direction: 'asc' | 'desc';
  } | null>(null);

  // Hook to fetch country/spoke data for the map
  const { spokes, loading: mapLoading, error: mapError } = useMeetCountryLocations(meet?.db_meet_id ?? null);
  const { isReportingMode, getRowProps } = useFlaggableRowProps();
  const { pageBanners, resultBadges } = useMeetAnnotations('iwf', resolvedParams?.id ?? null);

  useRegisterReportingPage(
    meet && resolvedParams?.id
      ? {
          page_data_source: 'iwf',
          page_entity_type: 'meet',
          page_entity_id: resolvedParams.id,
          page_url: `/meet/iwf/${resolvedParams.id}`,
          page_title: meet.meet_name,
          official_url: meet.iwf_url ?? null,
        }
      : null
  );

  useEffect(() => {
    const resolveParams = async () => {
      const resolved = await params;
      setResolvedParams(resolved);
    };
    resolveParams();
  }, [params]);

  useEffect(() => {
    if (!resolvedParams) return;

    const fetchMeetData = async () => {
      try {
        setLoading(true);

        const res = await fetch(`/api/meet/iwf/${resolvedParams.id}`);
        if (!res.ok) {
          const errorData = await res.json().catch(() => ({}));
          throw new Error(errorData.error || `Failed to fetch international meet data (Status: ${res.status})`);
        }

        const {
          meet: meetData,
          locations: locationData,
          results: rawIWFResults,
          linked_owlcms_meets: linkedOwlcmsData,
          linked_federation_meets: linkedFederationData,
          owlcms_sessions: owlcmsSessionsData,
        } = await res.json();
        setLinkedOwlcmsMeets(Array.isArray(linkedOwlcmsData) ? linkedOwlcmsData : []);
        setLinkedFederationMeets(Array.isArray(linkedFederationData) ? linkedFederationData : []);
        setOwlcmsSessions(
          owlcmsSessionsData && typeof owlcmsSessionsData === 'object' ? owlcmsSessionsData : {}
        );

        // Build location string from available data
        let locationStr = 'Location TBD';
        if (locationData && locationData.length > 0) {
          const loc = locationData[0]; // Take the first location record

          // Prefer location_text if available, then build from components
          if (loc.location_text) {
            locationStr = loc.location_text;
          } else if (loc.venue_name && loc.city && loc.country) {
            locationStr = `${loc.venue_name}, ${loc.city}, ${loc.country}`;
          } else if (loc.city && loc.country) {
            locationStr = `${loc.city}, ${loc.country}`;
          } else if (loc.address) {
            locationStr = loc.address;
          } else if (loc.country) {
            locationStr = loc.country;
          }
        }

        setMeet({
          db_meet_id: meetData.db_meet_id,
          meet_name: meetData.meet || 'Unknown Meet',
          date: meetData.date || 'Unknown Date',
          location: locationStr,
          level: meetData.level || 'International',
          elevation: null, // elevation_meters not available in IWF location data
          iwf_url: meetData.url || null,
          latitude: locationData && locationData.length > 0 ? locationData[0].latitude : null,
          longitude: locationData && locationData.length > 0 ? locationData[0].longitude : null
        });

        // Ensure type compatibility and merge meet data
        const meetYear = meetData?.date ? new Date(meetData.date).getFullYear() : undefined;
        const mergedResults = (rawIWFResults as any[]).map(result => {
          const compAge = result.competition_age ?? (result.birth_year && meetYear ? meetYear - Number(result.birth_year) : null);
          return {
            ...result,
            competition_age: compAge,
            db_result_id: result.db_result_id || 0,
            db_lifter_id: result.db_lifter_id || 0,
            db_meet_id: meetData.db_meet_id,
            lifter_name: result.lifter_name || '',
            meet_name: meetData?.meet || '',
            date: meetData?.date || '',
            level: meetData?.level || 'International',
            birth_year: result.birth_year || 0,
            manual_override: result.manual_override || false
          };
        }) as IWFMeetResult[];

        // Apply adapter to transform IWF results to USAW-compatible structure
        const adaptedResults = adaptIWFResults(mergedResults);
        setResults(adaptedResults as MeetResult[]);

        // Initial sort for GAMX summary: Most populous category
        if (adaptedResults && adaptedResults.length > 0) {
          const counts: Record<string, number> = {
            gamx_total: 0,
            gamx_s: 0,
            gamx_j: 0,
            gamx_u: 0,
            gamx_a: 0,
            gamx_masters: 0,
            gamx_sm: 0,
            gamx_jm: 0
          };

          adaptedResults.forEach((r: any) => {
            if ((r.gamx_total || 0) > 0) counts.gamx_total++;
            if ((r.gamx_s || 0) > 0) counts.gamx_s++;
            if ((r.gamx_j || 0) > 0) counts.gamx_j++;
            if ((r.gamx_u || 0) > 0) counts.gamx_u++;
            if ((r.gamx_a || 0) > 0) counts.gamx_a++;
            if ((r.gamx_masters || 0) > 0) counts.gamx_masters++;
            if ((r.gamx_sm || 0) > 0) counts.gamx_sm++;
            if ((r.gamx_jm || 0) > 0) counts.gamx_jm++;
          });

          const dominant = Object.entries(counts).reduce((a, b) => (b[1] > a[1] ? b : a))[0];
          setGamxSortConfig({ key: dominant, direction: 'desc' });
        }

      } catch (err) {
        console.error('[IWF MEET PAGE FETCH ERROR]:', err);
        setError(err instanceof Error ? err.message : 'An unexpected error occurred');
      } finally {
        setLoading(false);
      }
    };

    fetchMeetData();
  }, [resolvedParams]);

  const getAgeAppropriateDivision = (result: MeetResult, officialWeightClass: string): string | null => {
    if (!result.competition_age || !officialWeightClass) return null;

    const age = result.competition_age;
    const weightClass = officialWeightClass; // Use the same weight class as official division

    // Better gender detection - check for "Women's" first, then fallback to gender field or assume male
    let isMale = true;
    if (result.age_category?.toLowerCase().includes("women's")) {
      isMale = false;
    } else if (result.gender === 'F') {
      isMale = false;
    }

    const genderPrefix = isMale ? "Men's" : "Women's";

    // Youth (13-17) - ONLY show youth division, don't compete against adults
    if (age <= 17) {
      if (age >= 16 && age <= 17) return `${genderPrefix} 16-17 Age Group ${weightClass}`;
      if (age >= 14 && age <= 15) return `${genderPrefix} 14-15 Age Group ${weightClass}`;
      if (age <= 13) return `${genderPrefix} 13 Under Age Group ${weightClass}`;
    }

    // Masters (35+) - additional division for masters athletes competing in Open
    if (age >= 35) {
      if (age >= 35 && age <= 39) return `${genderPrefix} Masters (35-39) ${weightClass}`;
      if (age >= 40 && age <= 44) return `${genderPrefix} Masters (40-44) ${weightClass}`;
      if (age >= 45 && age <= 49) return `${genderPrefix} Masters (45-49) ${weightClass}`;
      if (age >= 50 && age <= 54) return `${genderPrefix} Masters (50-54) ${weightClass}`;
      if (age >= 55 && age <= 59) return `${genderPrefix} Masters (55-59) ${weightClass}`;
      if (age >= 60 && age <= 64) return `${genderPrefix} Masters (60-64) ${weightClass}`;
      if (age >= 65 && age <= 69) return `${genderPrefix} Masters (65-69) ${weightClass}`;
      if (age >= 70 && age <= 74) return `${genderPrefix} Masters (70-74) ${weightClass}`;
      if (age >= 75 && age <= 79) return `${genderPrefix} Masters (75-79) ${weightClass}`;
      if (age >= 80) return `${genderPrefix} Masters (80+) ${weightClass}`;
    }

    // Junior (15-20) - additional division for junior athletes competing in Open
    if (age >= 15 && age <= 20) return `Junior ${genderPrefix} ${weightClass}`;

    // Open/Senior (18+) - primary category, no additional division needed
    return null;
  };

  const groupResultsByDivision = (results: MeetResult[]) => {
    const uniqueCategories = [...new Set(results.map(r => r.age_category))];
    const isMastersOnlyMeet = uniqueCategories.every(cat => cat?.includes('Masters'));

    if (isMastersOnlyMeet) {
      // For Masters-only meets, create synthetic Open divisions as parents
      const syntheticOpenGroups: Record<string, MeetResult[]> = {};
      const mastersDivisions: Record<string, MeetResult[]> = {};

      results.forEach(result => {
        const weightClass = result.weight_class || 'Unknown';
        const isFemale = result.age_category?.toLowerCase().includes("women's") || result.gender === 'F';
        const syntheticOpenKey = `Open ${isFemale ? "Women's" : "Men's"} ${weightClass}`;

        // Add to synthetic open division
        if (!syntheticOpenGroups[syntheticOpenKey]) {
          syntheticOpenGroups[syntheticOpenKey] = [];
        }
        syntheticOpenGroups[syntheticOpenKey].push(result);

        // Also track the original Masters division as a sub-division
        const originalKey = `${result.age_category} ${weightClass}`;
        if (!mastersDivisions[originalKey]) {
          mastersDivisions[originalKey] = [];
        }
        mastersDivisions[originalKey].push({
          ...result,
          isDuplicateForAge: true,
          ageAppropriateDivisionName: originalKey
        });
      });

      // Create ordered structure: Open division + its Masters sub-divisions
      const orderedGroups: Record<string, MeetResult[]> = {};

      Object.entries(syntheticOpenGroups).forEach(([openKey, openResults]) => {
        // Add synthetic open division
        orderedGroups[openKey] = openResults;

        // Find and add corresponding Masters divisions
        Object.entries(mastersDivisions).forEach(([mastersKey, mastersResults]) => {
          const mastersWeightClass = mastersKey.split(' ').pop();
          const openWeightClass = openKey.split(' ').pop();
          const mastersGender = mastersKey.toLowerCase().includes("women's") ? "women" : "men";
          const openGender = openKey.toLowerCase().includes("women's") ? "women" : "men";

          if (mastersWeightClass === openWeightClass && mastersGender === openGender) {
            orderedGroups[mastersKey] = mastersResults;
          }
        });
      });

      // Sort athletes within each division by total (highest first)  
      Object.keys(orderedGroups).forEach(divisionKey => {
        orderedGroups[divisionKey].sort((a, b) => {
          const aTotal = parseFloat(a.total || '0');
          const bTotal = parseFloat(b.total || '0');

          // If totals are equal, use bodyweight as tiebreaker (lighter wins)
          if (aTotal === bTotal) {
            const aBodyweight = parseFloat(a.body_weight_kg || '999');
            const bBodyweight = parseFloat(b.body_weight_kg || '999');
            return aBodyweight - bBodyweight;
          }

          return bTotal - aTotal; // Higher total first
        });
      });

      // Sort the ordered groups by gender and weight class
      return sortDivisionsByPattern(orderedGroups);
    }

    // New logic: Establish proper Open parent → child hierarchy
    const allGroups: Record<string, MeetResult[]> = {};
    const ageAppropriateGroups: Record<string, MeetResult[]> = {};

    // Helper function to determine age-appropriate division from age
    const getDefaultDivisionFromAge = (age: number | null, gender: string): string => {
      if (!age) return 'Open'; // Default to Open if no age

      const genderPrefix = gender === 'F' ? "Women's" : "Men's";

      // Youth categories
      if (age <= 13) return `${genderPrefix} 13 Under Age Group`;
      if (age >= 14 && age <= 15) return `${genderPrefix} 14-15 Age Group`;
      if (age >= 16 && age <= 17) return `${genderPrefix} 16-17 Age Group`;

      // Junior (15-20)
      if (age >= 15 && age <= 20) return `Junior ${genderPrefix}`;

      // Masters (35+)
      if (age >= 35) {
        if (age >= 35 && age <= 39) return `${genderPrefix} Masters (35-39)`;
        if (age >= 40 && age <= 44) return `${genderPrefix} Masters (40-44)`;
        if (age >= 45 && age <= 49) return `${genderPrefix} Masters (45-49)`;
        if (age >= 50 && age <= 54) return `${genderPrefix} Masters (50-54)`;
        if (age >= 55 && age <= 59) return `${genderPrefix} Masters (55-59)`;
        if (age >= 60 && age <= 64) return `${genderPrefix} Masters (60-64)`;
        if (age >= 65 && age <= 69) return `${genderPrefix} Masters (65-69)`;
        if (age >= 70 && age <= 74) return `${genderPrefix} Masters (70-74)`;
        if (age >= 75 && age <= 79) return `${genderPrefix} Masters (75-79)`;
        if (age >= 80) return `${genderPrefix} Masters (80+)`;
      }

      // Default to Open for adults
      return `Open ${genderPrefix}`;
    };

    // First pass: collect all divisions with data completion
    results.forEach(result => {
      let officialCategory = result.age_category?.trim();
      let weightClass = result.weight_class?.trim();

      // Debug Grant specifically


      // Fill in missing data using age-appropriate defaults
      let updatedResult = { ...result };

      // Check for invalid age_category values
      if (!officialCategory || officialCategory === 'Unknown' || officialCategory === '-' || officialCategory === 'null') {
        const defaultCategory = getDefaultDivisionFromAge(result.competition_age, result.gender);
        officialCategory = defaultCategory;
        updatedResult.age_category = defaultCategory; // Update the result object

      }

      // Check for invalid weight_class values  
      if (!weightClass || weightClass === 'Unknown' || weightClass === '-' || weightClass === 'null') {
        // For now, use a default weight class - could be improved with body weight logic
        weightClass = result.gender === 'F' ? '63kg' : '77kg'; // Common middle weight classes
        updatedResult.weight_class = weightClass; // Update the result object

      }

      const officialKey = `${officialCategory} ${weightClass}`;

      if (!allGroups[officialKey]) {
        allGroups[officialKey] = [];
      }
      allGroups[officialKey].push(updatedResult); // Use updated result

      // Create age-appropriate divisions for athletes competing in Open
      const ageAppropriateDivision = getAgeAppropriateDivision(updatedResult, weightClass);

      if (ageAppropriateDivision && ageAppropriateDivision !== officialKey) {
        if (!ageAppropriateGroups[ageAppropriateDivision]) {
          ageAppropriateGroups[ageAppropriateDivision] = [];
        }
        ageAppropriateGroups[ageAppropriateDivision].push({
          ...updatedResult,
          isDuplicateForAge: true,
          ageAppropriateDivisionName: ageAppropriateDivision
        });
      }
    });

    // Second pass: Establish parent-child relationships
    const combinedGroups: Record<string, MeetResult[]> = {};
    const processedWeightClasses = new Set<string>();

    // Extract weight class from division key and normalize for comparison
    const getWeightClassFromDivision = (divisionKey: string): string => {
      const weightMatch = divisionKey.match(/(\+?\d+\+?)\s*[Kk]g$/i);
      if (weightMatch) {
        // Normalize: convert to lowercase and ensure consistent spacing
        return weightMatch[0].toLowerCase().replace(/\s+/g, ' ').trim();
      }
      return 'Unknown';
    };

    // Find all weight classes that have Open/Senior divisions
    const openDivisions = new Set<string>();
    Object.keys(allGroups).forEach(divisionKey => {
      if (divisionKey.includes('Open') || divisionKey.includes('Senior')) {
        const weightClass = getWeightClassFromDivision(divisionKey);
        openDivisions.add(weightClass);
      }
    });

    // Helper function to check if lifters from one division also appear in another
    const getDivisionLifterIds = (divisionKey: string): Set<number> => {
      const division = allGroups[divisionKey];
      return new Set(division ? division.map(result => result.lifter_id) : []);
    };

    // Process in two phases: 1) Open parents and their eligible children, 2) Standalone divisions
    const assignedAsChildren = new Set<string>();

    // Phase 1: Process ONLY Open/Senior divisions first (force priority)
    const openDivisionKeys = Object.keys(allGroups).filter(key => key.includes('Open') || key.includes('Senior'));

    openDivisionKeys.forEach(divisionKey => {
      const results = allGroups[divisionKey];
      // Open divisions are always parents
      combinedGroups[divisionKey] = results;
      const weightClass = getWeightClassFromDivision(divisionKey);
      processedWeightClasses.add(weightClass);



      // Find all OTHER divisions with same weight class and check for lifter overlap
      Object.entries(allGroups).forEach(([otherDivisionKey, otherResults]) => {
        if (otherDivisionKey !== divisionKey &&
          !(otherDivisionKey.includes('Open') || otherDivisionKey.includes('Senior')) && // Don't process other Open/Senior divisions as children
          getWeightClassFromDivision(otherDivisionKey) === weightClass &&
          !assignedAsChildren.has(otherDivisionKey)) { // Don't reassign already assigned children

          const openLifterIds = getDivisionLifterIds(divisionKey);
          const otherLifterIds = getDivisionLifterIds(otherDivisionKey);

          // Check if any lifters appear in both divisions
          const hasOverlap = [...otherLifterIds].some(id => openLifterIds.has(id));

          if (hasOverlap) {
            // Some lifters competed in both - this becomes a child of the Open division

            combinedGroups[otherDivisionKey] = otherResults.map(result => ({
              ...result,
              isDuplicateForAge: true,
              ageAppropriateDivisionName: otherDivisionKey
            }));
            assignedAsChildren.add(otherDivisionKey);
          } else {

          }
        }
      });
    });

    // Phase 2: Process remaining divisions as standalone parents (no children allowed)
    Object.entries(allGroups).forEach(([divisionKey, results]) => {
      if (!divisionKey.includes('Open') && !divisionKey.includes('Senior') && !assignedAsChildren.has(divisionKey)) {
        // Non-Open divisions become standalone parents but can never have children
        // Make sure they are NOT marked as age-appropriate (which would make them children)
        combinedGroups[divisionKey] = results;

      }
    });

    // Add age-appropriate groups - but ONLY if they're not already processed
    Object.entries(ageAppropriateGroups).forEach(([divisionKey, results]) => {
      if (!combinedGroups[divisionKey]) {
        combinedGroups[divisionKey] = results;

      }
    });




    // Sort athletes within each division by total (highest first)
    Object.keys(combinedGroups).forEach(divisionKey => {
      combinedGroups[divisionKey].sort((a, b) => {
        const aTotal = parseFloat(a.total || '0');
        const bTotal = parseFloat(b.total || '0');

        // If totals are equal, use bodyweight as tiebreaker (lighter wins)
        if (aTotal === bTotal) {
          const aBodyweight = parseFloat(a.body_weight_kg || '999');
          const bBodyweight = parseFloat(b.body_weight_kg || '999');
          return aBodyweight - bBodyweight;
        }

        return bTotal - aTotal; // Higher total first
      });
    });

    // Don't use sortDivisionsByPattern as it destroys parent-child relationships
    // Instead, we already have the correct structure from our grouping logic
    const orderedGroups: Record<string, MeetResult[]> = combinedGroups;

    // Sort the division keys manually while preserving parent-child relationships
    const parentDivisions: string[] = [];
    const childDivisions: Record<string, string[]> = {}; // parent -> children mapping

    // Identify parents and children
    Object.keys(orderedGroups).forEach(divisionKey => {
      try {
        const results = orderedGroups[divisionKey];
        const hasChildrenMarked = results && results.some && results.some(result => result && result.isDuplicateForAge);



        if (hasChildrenMarked) {
          // This is a child division
          // Find its parent (should be an Open/Senior division with same weight class AND gender)
          const weightClass = getWeightClassFromDivision(divisionKey);
          const isFemaleChild = divisionKey.toLowerCase().includes("women's");
          const parentKey = Object.keys(orderedGroups).find(key => {
            const isOpen = key.includes('Open') || key.includes('Senior');
            const sameWeightClass = getWeightClassFromDivision(key) === weightClass;
            const isFemaleParent = key.toLowerCase().includes("women's");
            const sameGender = isFemaleChild === isFemaleParent;
            return isOpen && sameWeightClass && sameGender;
          });



          if (parentKey) {
            if (!childDivisions[parentKey]) {
              childDivisions[parentKey] = [];
            }
            childDivisions[parentKey].push(divisionKey);
          }
        } else {
          // This is a parent division

          parentDivisions.push(divisionKey);
        }
      } catch (error) {

        // Default to parent if there's an error
        parentDivisions.push(divisionKey);
      }
    });

    // Sort parents by weight class and gender (simplified sorting)
    const sortedParents = parentDivisions.sort((a, b) => {
      // Extract basic sorting info without getSortKey
      const aFemale = a.toLowerCase().includes("women's");
      const bFemale = b.toLowerCase().includes("women's");

      // Gender first (men before women)
      if (aFemale !== bFemale) {
        return aFemale ? 1 : -1;
      }

      // Then by weight class (heaviest first)
      const aWeightMatch = a.match(/(\+?\d+\+?)\s*[Kk]g$/i);
      const bWeightMatch = b.match(/(\+?\d+\+?)\s*[Kk]g$/i);

      if (aWeightMatch && bWeightMatch) {
        const aWeight = parseFloat(aWeightMatch[1].replace('+', '')) + (aWeightMatch[0].includes('+') ? 0.1 : 0);
        const bWeight = parseFloat(bWeightMatch[1].replace('+', '')) + (bWeightMatch[0].includes('+') ? 0.1 : 0);
        return bWeight - aWeight; // Descending (heaviest first)
      }

      return 0;
    });

    // Rebuild ordered structure: parent followed by its children
    const finalOrderedGroups: Record<string, MeetResult[]> = {};

    sortedParents.forEach(parentKey => {
      // Add parent
      finalOrderedGroups[parentKey] = orderedGroups[parentKey];

      // Add its children (if any) in sorted order
      if (childDivisions[parentKey]) {
        const sortedChildren = childDivisions[parentKey].sort((a, b) => {
          // Simple comparison for children
          if (a < b) return -1;
          if (a > b) return 1;
          return 0;
        });

        sortedChildren.forEach(childKey => {
          finalOrderedGroups[childKey] = orderedGroups[childKey];
        });
      }
    });




    return finalOrderedGroups;
  };

  const sortDivisionsByPattern = (groups: Record<string, MeetResult[]>): Record<string, MeetResult[]> => {


    // Parse weight class to numeric value for sorting (heaviest to lightest)
    const parseWeightClass = (weightClass: string): number => {
      // Handle plus symbol - these are always the heaviest (unlimited) weight classes
      if (weightClass.startsWith('+')) {
        const weight = parseFloat(weightClass.substring(1).replace('kg', ''));
        return weight + 1000; // Add 1000 to ensure plus classes sort first (heaviest)
      }

      // Handle regular weight classes - extract numeric value
      const weight = parseFloat(weightClass.replace('kg', ''));
      return isNaN(weight) ? -1 : weight; // Unknown weights go to end
    };

    const getWeightClassValue = (weightClass: string): number => {
      const weight = parseWeightClass(weightClass);

      return weight === -1 ? 9999 : -weight; // Negative for descending sort (heaviest first), unknown at end
    };

    const getSortKey = (divisionKey: string) => {
      const isFemale = divisionKey.toLowerCase().includes("women's");

      // Extract weight class - handle all variations: 63+kg, 110+kg, +58 Kg, +105 kg, +87kg, etc.
      const weightMatch = divisionKey.match(/(\+?\d+\+?)\s*[Kk]g$/i);
      const weightClass = weightMatch ? weightMatch[0] : 'Unknown';

      // Parse weight class directly for sorting
      let weightValue = 0;
      if (weightClass !== 'Unknown') {
        // Extract just the numeric part and check for plus signs
        const numericPart = weightClass.match(/(\d+)/);
        const hasPlus = weightClass.includes('+');

        if (numericPart) {
          const baseWeight = parseFloat(numericPart[1]);
          // Plus classes are slightly heavier than their base weight
          weightValue = hasPlus ? baseWeight + 0.1 : baseWeight;
        }
      }

      // Determine division type priority: Open < Junior < Masters age groups
      let divisionPriority = 0;
      let ageGroup = 0;

      if (divisionKey.includes('Open') || (!divisionKey.includes('Masters') && !divisionKey.includes('Junior'))) {
        divisionPriority = 0; // Open/main divisions first
      } else if (divisionKey.includes('Junior')) {
        divisionPriority = 1; // Junior second
      } else if (divisionKey.includes('Masters')) {
        divisionPriority = 2; // Masters last
        // Extract age range for Masters sorting (oldest first)
        if (divisionKey.includes('(80+)')) ageGroup = 0;
        else if (divisionKey.includes('(75-79)')) ageGroup = 1;
        else if (divisionKey.includes('(70-74)')) ageGroup = 2;
        else if (divisionKey.includes('(65-69)')) ageGroup = 3;
        else if (divisionKey.includes('(60-64)')) ageGroup = 4;
        else if (divisionKey.includes('(55-59)')) ageGroup = 5;
        else if (divisionKey.includes('(50-54)')) ageGroup = 6;
        else if (divisionKey.includes('(45-49)')) ageGroup = 7;
        else if (divisionKey.includes('(40-44)')) ageGroup = 8;
        else if (divisionKey.includes('(35-39)')) ageGroup = 9;
      }

      const sortKey = {
        gender: isFemale ? 1 : 0, // Men first (0), then Women (1)
        weight: -weightValue, // Negative for descending sort (heaviest first)
        divisionType: divisionPriority, // Open, then Junior, then Masters
        ageGroup: ageGroup // For Masters: oldest to youngest
      };


      return sortKey;
    };

    // Sort division keys according to pattern
    const sortedKeys = Object.keys(groups).sort((a, b) => {
      const aKey = getSortKey(a);
      const bKey = getSortKey(b);

      // First sort by gender (men first)
      if (aKey.gender !== bKey.gender) {
        return aKey.gender - bKey.gender;
      }

      // Then by weight class (heaviest first)
      if (aKey.weight !== bKey.weight) {
        return aKey.weight - bKey.weight;
      }

      // Then by division type (Open, Junior, Masters)
      if (aKey.divisionType !== bKey.divisionType) {
        return aKey.divisionType - bKey.divisionType;
      }

      // Finally by age group for Masters (oldest to youngest)
      return aKey.ageGroup - bKey.ageGroup;
    });

    // Rebuild the ordered object
    const sortedGroups: Record<string, MeetResult[]> = {};
    sortedKeys.forEach(key => {
      sortedGroups[key] = groups[key];
    });

    return sortedGroups;
  };

  const toggleSection = (sectionId: string) => {
    const newCollapsed = new Set(collapsedSections);
    if (newCollapsed.has(sectionId)) {
      newCollapsed.delete(sectionId);
    } else {
      newCollapsed.add(sectionId);
    }
    setCollapsedSections(newCollapsed);
  };

  const groupResultsByGenderAndDivision = (orderedGroups: Record<string, MeetResult[]>) => {
    // Use ordered objects to preserve the sort order established by sortDivisionsByPattern
    const mensResults: [string, MeetResult[]][] = [];
    const womensResults: [string, MeetResult[]][] = [];

    // Maintain the order by iterating through the already-sorted orderedGroups
    Object.entries(orderedGroups).forEach(([division, results]) => {
      // Check the actual gender field of the results, not just the division name
      const isFemale = results.length > 0 && results[0].gender === 'F';
      if (isFemale) {
        womensResults.push([division, results]);
      } else {
        mensResults.push([division, results]);
      }
    });

    // Convert back to objects while preserving order
    const genderSections: Record<string, Record<string, MeetResult[]>> = {
      "Men's Results by Division": Object.fromEntries(mensResults),
      "Women's Results by Division": Object.fromEntries(womensResults)
    };

    return genderSections;
  };

  const getAthleteUrl = (result: MeetResult) => {
    // IWF results use iwf_lifter_id for athlete pages
    return `/athlete/iwf/${result.iwf_lifter_id}`;
  };

  const handleSort = (division: string, key: keyof MeetResult | 'place') => {
    let direction: 'asc' | 'desc' = 'asc';

    if (sortConfig && sortConfig.division === division && sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }

    setSortConfig({ division, key, direction });
  };

  const getSortedResults = (divisionResults: MeetResult[], division: string) => {
    if (!sortConfig || sortConfig.division !== division) {
      return divisionResults;
    }

    return [...divisionResults].sort((a, b) => {
      let aValue: any;
      let bValue: any;

      if (sortConfig.key === 'place') {
        const aOfficial = a._officialTotalRank;
        const bOfficial = b._officialTotalRank;
        if (
          typeof aOfficial === 'number' &&
          aOfficial > 0 &&
          typeof bOfficial === 'number' &&
          bOfficial > 0
        ) {
          aValue = aOfficial;
          bValue = bOfficial;
        } else {
          // Calculate place based on position in division array (ignore database rank which may be incorrect)
          aValue = divisionResults.indexOf(a) + 1;
          bValue = divisionResults.indexOf(b) + 1;
        }
      } else if (sortConfig.key === 'lifter_name') {
        aValue = a.lifter_name.toLowerCase();
        bValue = b.lifter_name.toLowerCase();
      } else if (sortConfig.key === 'club_name') {
        aValue = (a.club_name || '').toLowerCase();
        bValue = (b.club_name || '').toLowerCase();
      } else if (sortConfig.key === 'best_snatch' || sortConfig.key === 'best_cj' || sortConfig.key === 'total' || sortConfig.key === 'body_weight_kg' || sortConfig.key === 'competition_age') {
        aValue = parseFloat(String(a[sortConfig.key] || '').replace(/[^0-9.-]/g, '')) || 0;
        bValue = parseFloat(String(b[sortConfig.key] || '').replace(/[^0-9.-]/g, '')) || 0;
      } else {
        aValue = String(a[sortConfig.key] || '').toLowerCase();
        bValue = String(b[sortConfig.key] || '').toLowerCase();
      }

      if (aValue < bValue) {
        return sortConfig.direction === 'asc' ? -1 : 1;
      }
      if (aValue > bValue) {
        return sortConfig.direction === 'asc' ? 1 : -1;
      }
      return 0;
    });
  };


  if (loading) {
    return (
      <div className="min-h-screen bg-app-gradient flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-16 w-16 border-b-2 border-blue-400 mx-auto mb-4"></div>
          <p className="text-lg text-app-secondary">Loading meet results...</p>
        </div>
      </div>
    );
  }

  if (error || !meet) {
    return (
      <div className="min-h-screen bg-app-gradient flex items-center justify-center">
        <div className="text-center">
          <h1 className="text-2xl font-bold text-app-primary mb-4">Error Loading Meet</h1>
          <p className="text-app-secondary mb-4">{error || 'Meet not found'}</p>
          <button
            onClick={() => navigateBackOrHome(router)}
            className="bg-accent-primary hover:bg-accent-primary-hover text-app-primary px-6 py-2 rounded-lg transition-colors"
          >
            Go Back
          </button>
        </div>
      </div>
    );
  }

  // Helper: Get dominant category (most populated)
  const getDominantCategory = (list: MeetResult[]) => {
    let youthCount = 0;
    let openCount = 0;
    let mastersCount = 0;

    list.forEach(r => {
      if ((r.q_youth ?? 0) > 0) youthCount++;
      if ((r.qpoints ?? 0) > 0) openCount++;
      if ((r.q_masters ?? 0) > 0) mastersCount++;
    });

    if (youthCount >= openCount && youthCount >= mastersCount && youthCount > 0) return 'q_youth';
    if (mastersCount >= openCount && mastersCount > 0) return 'q_masters';
    return 'qpoints'; // Default to open/standard Q-points
  };

  // Split results by gender for overall rankings, deduplicating strictly by distinct scorecard ID (result_id)
  const splitByGender = () => {
    const seenMen = new Set<number>();
    const men = results.filter(r => {
      if (r.gender !== 'M' && r.gender !== 'Men') return false;
      if (seenMen.has(r.result_id)) return false;
      seenMen.add(r.result_id);
      return true;
    });

    const seenWomen = new Set<number>();
    const women = results.filter(r => {
      if (r.gender !== 'F' && r.gender !== 'Women') return false;
      if (seenWomen.has(r.result_id)) return false;
      seenWomen.add(r.result_id);
      return true;
    });

    return { men, women };
  };

  const { men, women } = splitByGender();

  // Initialize default sort if not set
  const getEffectiveSort = (gender: 'men' | 'women', list: MeetResult[]) => {
    const config = gender === 'men' ? menSortConfig : womenSortConfig;
    if (config) return config;

    // Default: dominant category, desc
    const dom = getDominantCategory(list);
    return { key: dom as any, direction: 'desc' as const };
  };

  const handleSummarySort = (gender: 'men' | 'women', key: keyof MeetResult | 'rank') => {
    const currentConfig = gender === 'men' ? menSortConfig : womenSortConfig;
    // Determine default direction for this new key if switching
    let nextDirection: 'asc' | 'desc' = 'desc'; // Default to desc for stats
    if (key === 'lifter_name' || key === 'weight_class' || key === 'competition_age' || key === 'age_category' || key === 'country_name' || key === 'club_name' || key === 'country_code') {
      nextDirection = 'asc';
    }

    if (currentConfig && currentConfig.key === key) {
      // Toggle
      nextDirection = currentConfig.direction === 'asc' ? 'desc' : 'asc';
    }

    if (gender === 'men') setMenSortConfig({ key, direction: nextDirection });
    else setWomenSortConfig({ key, direction: nextDirection });
  };

  const renderSummaryTable = (title: string, data: MeetResult[], gender: 'men' | 'women', show: boolean, toggle: () => void) => {
    if (data.length === 0) return null;

    const sortConfig = getEffectiveSort(gender, data);

    // Sort data
    const sortedData = [...data].sort((a, b) => {
      const key = sortConfig.key;

      // Helper to get value
      const getVal = (item: MeetResult, k: any) => {
        if (k === 'qpoints') return item.qpoints ?? 0;
        if (k === 'q_youth') return item.q_youth ?? 0;
        if (k === 'q_masters') return item.q_masters ?? 0;
        return item[k as keyof MeetResult];
      };

      const valA = getVal(a, key);
      const valB = getVal(b, key);

      // Special handling for Q-stats: 0/null goes to bottom
      const isQStat = ['qpoints', 'q_youth', 'q_masters'].includes(key as string);
      if (isQStat) {
        const aZero = !valA || valA === 0;
        const bZero = !valB || valB === 0;
        if (aZero && !bZero) return 1; // a bottom
        if (!aZero && bZero) return -1; // b bottom
        if (aZero && bZero) {
          // Both zero, sort alphabetically
          return a.lifter_name.localeCompare(b.lifter_name);
        }
      }

      if (key === 'lifter_name' || key === 'club_name' || key === 'country_name' || key === 'country_code' || key === 'age_category') {
        const strA = String(valA || '').trim().toLowerCase();
        const strB = String(valB || '').trim().toLowerCase();
        const cmp = strA.localeCompare(strB);
        return sortConfig.direction === 'asc' ? cmp : -cmp;
      }

      if (key === 'weight_class') {
        const parseWc = (w: any) => {
          const m = String(w || '').match(/(\d+(?:\.\d+)?)/);
          const base = m ? parseFloat(m[1]) : 0;
          return String(w || '').includes('+') ? base + 1000 : base;
        };
        const wcA = parseWc(valA);
        const wcB = parseWc(valB);
        if (wcA !== wcB) {
          return sortConfig.direction === 'asc' ? wcA - wcB : wcB - wcA;
        }
        return a.lifter_name.localeCompare(b.lifter_name);
      }

      // Numeric fields: best_snatch, best_cj, total, body_weight_kg, competition_age, qpoints, q_youth, q_masters, rank
      const numA = typeof valA === 'number' ? valA : parseFloat(String(valA || '').replace(/[^0-9.-]/g, '')) || 0;
      const numB = typeof valB === 'number' ? valB : parseFloat(String(valB || '').replace(/[^0-9.-]/g, '')) || 0;

      const isScoreOrRank = ['qpoints', 'q_youth', 'q_masters', 'total', 'best_snatch', 'best_cj'].includes(key as string);
      if (isScoreOrRank) {
        if (numA === 0 && numB !== 0) return 1;
        if (numA !== 0 && numB === 0) return -1;
        if (numA === 0 && numB === 0) return a.lifter_name.localeCompare(b.lifter_name);
      }

      return sortConfig.direction === 'asc' ? numA - numB : numB - numA;
    });

    // Assign ranks dynamically
    // Rank is index+1 OF THE SORTED LIST if sorting by a Q-stat/Total and value > 0
    const isRankingSort = ['qpoints', 'q_youth', 'q_masters', 'total'].includes(sortConfig.key as string);

    const dataWithDisplayRank = sortedData.map((item, idx) => {
      let displayRank: string | number = '-';
      if (isRankingSort) {
        const val = (item as any)[sortConfig.key];
        if (val && val > 0) {
          displayRank = idx + 1;
        }
      }
      return { ...item, displayRank };
    });

    const SortIndicator = ({ col }: { col: any }) => {
      if (sortConfig.key !== col) {
        return <span className="text-app-disabled ml-1">↕</span>;
      }
      return <span className="text-accent-primary ml-1">{sortConfig.direction === 'asc' ? '↑' : '↓'}</span>;
    };

    const headerClass = "px-2 py-1 text-left text-xs font-medium text-gray-900 dark:text-gray-200 uppercase tracking-wider cursor-pointer hover:bg-app-surface transition-colors select-none";
    const qHeaderClass = (col: string) => `px-2 py-1 text-left text-xs font-medium uppercase tracking-wider cursor-pointer hover:bg-app-surface transition-colors select-none ${sortConfig.key === col ? 'text-accent-primary font-bold' : 'text-gray-900 dark:text-gray-200'}`;

    return (
      <div className="mb-4">
        <div className="mb-3">
          <button
            onClick={toggle}
            className="flex items-center space-x-2 text-app-primary hover:text-accent-primary transition-colors mb-2 text-left"
          >
            {show ? <ChevronDown className="h-5 w-5" /> : <ChevronRight className="h-5 w-5" />}
            <h2 className="text-2xl font-bold">
              {title}
            </h2>
            <span className="text-sm text-app-muted ml-2">
              ({data.length} athletes)
            </span>
          </button>
        </div>

        {show && (
          <div className="card-primary mb-8">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-gray-300 dark:!bg-gray-700 dark:!text-gray-200">
                  <tr>
                    <th className={headerClass} onClick={() => handleSummarySort(gender, 'rank')}>Rank <SortIndicator col="rank" /></th>
                    <th className={headerClass} onClick={() => handleSummarySort(gender, 'lifter_name')}>Name <SortIndicator col="lifter_name" /></th>
                    <th className={headerClass} onClick={() => handleSummarySort(gender, 'country_name')}>Country <SortIndicator col="country_name" /></th>
                    <th className={headerClass} onClick={() => handleSummarySort(gender, 'competition_age')}>Age <SortIndicator col="competition_age" /></th>
                    <th className={headerClass} onClick={() => handleSummarySort(gender, 'body_weight_kg')}>Bwt <SortIndicator col="body_weight_kg" /></th>
                    <th className={headerClass} onClick={() => handleSummarySort(gender, 'weight_class')}>Wt. Class <SortIndicator col="weight_class" /></th>
                    <th className={headerClass} onClick={() => handleSummarySort(gender, 'age_category')}>Division <SortIndicator col="age_category" /></th>
                    <th className={headerClass} onClick={() => handleSummarySort(gender, 'best_snatch')}>BEST<br />SNATCH <SortIndicator col="best_snatch" /></th>
                    <th className={headerClass} onClick={() => handleSummarySort(gender, 'best_cj')}>BEST<br />C&J <SortIndicator col="best_cj" /></th>
                    <th className={headerClass} onClick={() => handleSummarySort(gender, 'total')}>Total <SortIndicator col="total" /></th>

                    {/* Three Q Columns */}
                    <th className={qHeaderClass('q_youth')} onClick={() => handleSummarySort(gender, 'q_youth')}>Q-Youth <SortIndicator col="q_youth" /></th>
                    <th className={qHeaderClass('qpoints')} onClick={() => handleSummarySort(gender, 'qpoints')}>Q-Points <SortIndicator col="qpoints" /></th>
                    <th className={qHeaderClass('q_masters')} onClick={() => handleSummarySort(gender, 'q_masters')}>Q-Masters <SortIndicator col="q_masters" /></th>
                  </tr>
                </thead>
                <tbody>
                  {dataWithDisplayRank.map(r => {
                    const rowBadges = resultBadges[`iwf:${r.result_id}`];
                    const flagProps = getRowProps({
                      key: `result:iwf:${r.result_id}`,
                      target_data_source: 'iwf',
                      target_entity_type: 'competition_result',
                      target_entity_id: String(r.result_id),
                      label: `${r.lifter_name} — ${r.weight_class || r.age_category || 'Overall'}`,
                      sub_label: [
                        r.best_snatch ? `Sn ${r.best_snatch}kg` : null,
                        r.best_cj ? `CJ ${r.best_cj}kg` : null,
                        r.total ? `Total ${r.total}kg` : null,
                      ]
                        .filter(Boolean)
                        .join(' • '),
                      target_snapshot: {
                        meet_id: resolvedParams?.id || null,
                        meet_name: meet?.meet_name ?? null,
                        date: meet?.date ?? null,
                        lifter_name: r.lifter_name,
                        iwf_lifter_id: r.iwf_lifter_id ?? null,
                        weight_class: r.weight_class,
                        age_category: r.age_category,
                        body_weight_kg: r.body_weight_kg,
                        best_snatch: r.best_snatch,
                        best_cj: r.best_cj,
                        total: r.total,
                      },
                      issue_category: 'incorrect_result_data',
                    });
                    return (
                    <tr
                      key={r.result_id}
                      onClickCapture={flagProps.onClickCapture}
                      className={`border-t first:border-t-0 dark:even:bg-gray-600/15 even:bg-gray-400/10 hover:bg-app-hover transition-colors group ${flagProps.rowClassName}`}
                      style={{ borderTopColor: 'var(--border-secondary)' }}
                    >
                      <td className="px-2 py-2 text-sm font-semibold">{r.displayRank}</td>
                      <td className="px-2 py-2 text-sm max-w-[240px]" title={r.lifter_name}>
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Link href={getAthleteUrl(r)} className="text-accent-primary hover:text-accent-primary-hover hover:underline flex items-center space-x-1 min-w-0">
                            <span className="truncate">{r.lifter_name}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" />
                          </Link>
                          <PublicAnnotationBadge annotations={rowBadges} />
                          {isReportingMode && (
                            <FlaggableRowPill selected={flagProps.isSelected} />
                          )}
                        </div>
                      </td>
                      <td className="px-2 py-2 text-sm">
                        <div className="flex items-center gap-2">
                          {(() => {
                            const FlagComponent = getCountryFlagComponent(r.country_code || r.wso);
                            if (!FlagComponent) return null;
                            if (FlagComponent === AnaFlag && meet) {
                              const meetYear = new Date(meet.date).getFullYear();
                              return <FlagComponent style={{ width: '18px', height: '18px' }} year={meetYear} />;
                            }
                            return <FlagComponent style={{ width: '18px', height: '18px' }} />;
                          })()}
                          <span className="text-sm">{r.country_name || r.club_name || r.country_code || '-'}</span>
                        </div>
                      </td>
                      <td className="px-2 py-2 text-sm">{r.competition_age ?? '-'}</td>
                      <td className="px-2 py-2 text-sm">{r.body_weight_kg ? `${r.body_weight_kg}kg` : '-'}</td>
                      <td className="px-2 py-2 text-sm">{r.weight_class}</td>
                      <td className="px-2 py-2 text-sm max-w-[120px] leading-tight" style={{ fontSize: '0.75rem', whiteSpace: 'normal', wordBreak: 'break-word' }} title={r.age_category}>{r.age_category}</td>
                      <td className="px-2 py-2 text-sm" style={{ color: 'var(--chart-snatch)' }}>{r.best_snatch ? `${r.best_snatch}kg` : '-'}</td>
                      <td className="px-2 py-2 text-sm" style={{ color: 'var(--chart-cleanjerk)' }}>{r.best_cj ? `${r.best_cj}kg` : '-'}</td>
                      <td className="px-2 py-2 text-sm font-bold" style={{ color: 'var(--chart-total)' }}>{r.total ? `${r.total}kg` : '-'}</td>
                      <td className="px-2 py-2 text-sm font-medium" style={{ color: (r.q_youth || 0) > 0 ? 'var(--chart-qyouth)' : 'inherit' }}>
                        {(r.q_youth && r.q_youth > 0) ? r.q_youth.toFixed(2) : '-'}
                      </td>
                      <td className="px-2 py-2 text-sm font-medium" style={{ color: (r.qpoints || 0) > 0 ? 'var(--chart-qpoints)' : 'inherit' }}>
                        {(r.qpoints && r.qpoints > 0) ? r.qpoints.toFixed(2) : '-'}
                      </td>
                      <td className="px-2 py-2 text-sm font-medium" style={{ color: (r.q_masters || 0) > 0 ? 'var(--chart-qmasters)' : 'inherit' }}>
                        {(r.q_masters && r.q_masters > 0) ? r.q_masters.toFixed(2) : '-'}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    );
  };

  const hasLinkedOwlcmsDivisions = hasOwlcmsParticipations(results);
  const groupedResults = hasLinkedOwlcmsDivisions ? {} : groupResultsByDivision(results);
  const genderGroupedResults = hasLinkedOwlcmsDivisions
    ? buildOwlcmsParticipationGroups(results)
    : groupResultsByGenderAndDivision(groupedResults);
  const { latitude: mapLatitude, longitude: mapLongitude } = getLinkedMeetCoordinates(
    meet,
    linkedOwlcmsMeets
  );

  return (

    <div className="min-h-screen bg-app-gradient">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Meet Header */}
        <div className="card-primary mb-8">
          <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 lg:flex-wrap">
            <FlaggableTarget
              target={{
                key: `meet_metadata:iwf:${resolvedParams?.id || ''}`,
                target_data_source: 'iwf',
                target_entity_type: 'meet_metadata',
                target_entity_id: resolvedParams?.id || null,
                label: `Meet Details: ${meet.meet_name}`,
                sub_label: `${meet.date} • ${meet.location}`,
                target_snapshot: {
                  meet_id: resolvedParams?.id || null,
                  meet_name: meet.meet_name,
                  date: meet.date,
                  location: meet.location,
                  level: meet.level,
                },
                issue_category: 'incorrect_result_data',
              }}
            >
              <div>
                <h1 className="text-2xl sm:text-3xl font-bold text-app-primary mb-2 leading-tight">
                  {meet.meet_name}
                </h1>
                <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-app-secondary">
                  <div className="flex items-center space-x-2">
                    <Calendar className="h-4 w-4 shrink-0" />
                    <span>{new Date(meet.date).toLocaleDateString('en-US', {
                      year: 'numeric',
                      month: 'long',
                      day: 'numeric'
                    })}</span>
                  </div>
                  <div className="flex items-center space-x-2">
                    <MapPin className="h-4 w-4 shrink-0" />
                    <span>{meet.location}</span>
                  </div>
                  {meet.elevation && (
                    <div className="flex items-center space-x-2">
                      <Mountain className="h-4 w-4 shrink-0" />
                      <span>{meet.elevation.toLocaleString()}m elevation</span>
                    </div>
                  )}
                  <div className="flex items-center space-x-2">
                    <Trophy className="h-4 w-4 shrink-0" />
                    <span>{meet.level}</span>
                  </div>
                  <div className="flex items-center space-x-2">
                    <Users className="h-4 w-4 shrink-0" />
                    <span>{results.length} Athletes</span>
                  </div>
                </div>
                {results.some(r => Boolean(r.owlcms_enrichment)) && (
                  <OwlcmsViewToggle
                    viewMode={enrichmentViewMode}
                    onChange={setEnrichmentViewMode}
                  />
                )}
              </div>
            </FlaggableTarget>

            {/* Internal & External Links */}
            {(meet.iwf_url ||
              linkedFederationMeets.some(
                l => l.relationship_type === 'full_1_to_1' || l.relationship_type === 'subset_overlap'
              ) ||
              linkedOwlcmsMeets.some(
                l => l.relationship_type === 'full_1_to_1' || l.relationship_type === 'subset_overlap'
              )) && (
              <div className="flex flex-col sm:flex-row items-start gap-4 sm:gap-6 w-full lg:w-auto lg:shrink-0 lg:ml-auto pt-4 border-t border-app-secondary/40 lg:pt-0 lg:border-t-0">
                {linkedFederationMeets.length > 0 ? (
                  <LinkedFederationMeetLinks links={linkedFederationMeets} />
                ) : (
                  <LinkedOwlcmsMeetLinks links={linkedOwlcmsMeets} />
                )}
                {meet.iwf_url && (
                  <div className="flex flex-col w-full lg:w-auto lg:shrink-0 lg:items-end">
                    <div className="flex flex-col gap-2 w-full lg:w-auto lg:items-end">
                      <p className="text-xs font-semibold text-app-secondary border-b border-app-secondary pb-0.5 mb-1 self-stretch lg:text-right whitespace-nowrap">
                        External Links
                      </p>
                      <div className="flex flex-wrap gap-2 lg:flex-col lg:items-end">
                        <a
                          href={meet.iwf_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center space-x-2 px-3 py-1.5 lg:px-0 lg:py-0 border border-app-secondary lg:border-0 rounded-md lg:rounded-none hover:bg-app-tertiary lg:hover:bg-transparent text-app-secondary lg:text-app-tertiary hover:text-app-primary lg:hover:text-accent-primary transition-colors text-sm whitespace-nowrap"
                        >
                          <ExternalLink className="h-3.5 w-3.5 lg:h-4 lg:w-4 shrink-0" />
                          <span>IWF Official Results</span>
                        </a>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        <PublicAnnotationBanner banners={pageBanners} className="mb-8" />
        {/* Hub and Spoke Map */}
        {mapLatitude !== null && mapLongitude !== null && (
          <div className="card-primary mb-8">
            <MeetHubSpokeMap
              meetLat={mapLatitude}
              meetLng={mapLongitude}
              spokes={spokes}
              type="country"
              loading={mapLoading}
              error={mapError}
            />
          </div>
        )}

        {/* Overall Rankings by GAMX */}
        {(() => {
          // Rule: No filter. We show all athletes, but non-scored ones go to bottom.
          const handleGamxSort = (key: string) => {
            setGamxSortConfig(prev =>
              prev.key === key
                ? { key, direction: prev.direction === 'asc' ? 'desc' : 'asc' }
                : { key, direction: 'desc' }
            );
          };

          const sortedGamx = [...results].sort((a, b) => {
            const key = gamxSortConfig.key;
            const aRaw = (a as any)[key];
            const bRaw = (b as any)[key];

            if (key === 'lifter_name' || key === 'gender' || key === 'age_category') {
              const strA = String(aRaw || '').trim().toLowerCase();
              const strB = String(bRaw || '').trim().toLowerCase();
              const cmp = strA.localeCompare(strB);
              return gamxSortConfig.direction === 'asc' ? cmp : -cmp;
            }

            if (key === 'weight_class') {
              const parseWc = (w: any) => {
                const m = String(w || '').match(/(\d+(?:\.\d+)?)/);
                const base = m ? parseFloat(m[1]) : 0;
                return String(w || '').includes('+') ? base + 1000 : base;
              };
              const wcA = parseWc(aRaw);
              const wcB = parseWc(bRaw);
              if (wcA !== wcB) {
                return gamxSortConfig.direction === 'asc' ? wcA - wcB : wcB - wcA;
              }
              return a.lifter_name.localeCompare(b.lifter_name);
            }

            // Numeric fields: best_snatch, best_cj, total, body_weight_kg, competition_age, gamx_*, rank
            const numA = typeof aRaw === 'number' ? aRaw : parseFloat(String(aRaw || '').replace(/[^0-9.-]/g, '')) || 0;
            const numB = typeof bRaw === 'number' ? bRaw : parseFloat(String(bRaw || '').replace(/[^0-9.-]/g, '')) || 0;

            if (numA === 0 && numB !== 0) return 1;
            if (numA !== 0 && numB === 0) return -1;
            if (numA === 0 && numB === 0) {
              return a.lifter_name.localeCompare(b.lifter_name);
            }

            return gamxSortConfig.direction === 'asc' ? numA - numB : numB - numA;
          });

          const GamxSortIndicator = ({ col }: { col: string }) => {
            if (gamxSortConfig.key !== col) return <span className="text-app-disabled ml-1">↕</span>;
            return <span className="text-accent-primary ml-1">{gamxSortConfig.direction === 'asc' ? '↑' : '↓'}</span>;
          };

          const hClass = "px-1 py-1 text-left text-xs font-medium text-gray-900 dark:text-gray-200 uppercase tracking-wider cursor-pointer hover:bg-app-surface transition-colors select-none";
          const qHClass = (col: string) =>
            `px-1 py-1 text-left text-xs font-medium uppercase cursor-pointer hover:bg-app-surface transition-colors select-none whitespace-nowrap ${gamxSortConfig.key === col ? 'text-accent-primary font-bold' : 'text-gray-900 dark:text-gray-200'
            }`;

          return (
            <div className="mb-4">
              <div className="mb-3">
                <button onClick={() => setShowGamxSummary(!showGamxSummary)} className="flex items-center space-x-2 text-app-primary hover:text-accent-primary transition-colors mb-2 text-left">
                  {showGamxSummary ? <ChevronDown className="h-5 w-5" /> : <ChevronRight className="h-5 w-5" />}
                  <h2 className="text-2xl font-bold"><GamxMeetHeading /></h2>
                  <span className="text-sm text-app-muted ml-2">({sortedGamx.length} athletes ranked)</span>
                </button>
              </div>
              {showGamxSummary && (
                <div className="card-primary mb-8">
                  <div className="overflow-x-auto">
                    <table className="border-separate" style={{ borderSpacing: 0, width: '100%' }}>
                      <thead className="bg-gray-300 dark:!bg-gray-700 dark:!text-gray-200">
                        <tr>
                          <th rowSpan={2} className={hClass} onClick={() => handleGamxSort('rank')}>Rank <GamxSortIndicator col="rank" /></th>
                          <th rowSpan={2} className={hClass} onClick={() => handleGamxSort('lifter_name')}>Name <GamxSortIndicator col="lifter_name" /></th>
                          <th rowSpan={2} className={`${hClass} hidden sm:table-cell`}>Country</th>
                          <th rowSpan={2} className={hClass} onClick={() => handleGamxSort('gender')}>Sex <GamxSortIndicator col="gender" /></th>
                          <th rowSpan={2} className={hClass} onClick={() => handleGamxSort('competition_age')}>Age <GamxSortIndicator col="competition_age" /></th>
                          <th rowSpan={2} className={hClass} onClick={() => handleGamxSort('body_weight_kg')}>Bwt <GamxSortIndicator col="body_weight_kg" /></th>
                          <th rowSpan={2} className={hClass} onClick={() => handleGamxSort('weight_class')}>Wt. Class <GamxSortIndicator col="weight_class" /></th>
                          <th rowSpan={2} className={hClass} onClick={() => handleGamxSort('age_category')}>Division <GamxSortIndicator col="age_category" /></th>
                          <th rowSpan={2} className={hClass} onClick={() => handleGamxSort('best_snatch')}>BEST<br />SNATCH <GamxSortIndicator col="best_snatch" /></th>
                          <th rowSpan={2} className={hClass} onClick={() => handleGamxSort('best_cj')}>BEST<br />C&J <GamxSortIndicator col="best_cj" /></th>
                          <th rowSpan={2} className={hClass} onClick={() => handleGamxSort('total')}>Total <GamxSortIndicator col="total" /></th>
                          <th colSpan={8} className="px-1 py-1 text-center text-xs font-semibold uppercase tracking-wider border-b border-gray-400/60 dark:border-gray-500/60 text-gray-900 dark:text-gray-200">GAMX</th>
                        </tr>
                        <tr className="border-b-2 border-gray-400 dark:border-gray-500">
                          <th className={qHClass('gamx_total')} onClick={() => handleGamxSort('gamx_total')}><GamxMeetColumnTooltip metric="total">Total</GamxMeetColumnTooltip> <GamxSortIndicator col="gamx_total" /></th>
                          <th className={qHClass('gamx_s')} onClick={() => handleGamxSort('gamx_s')}><GamxMeetColumnTooltip metric="s">S</GamxMeetColumnTooltip> <GamxSortIndicator col="gamx_s" /></th>
                          <th className={qHClass('gamx_j')} onClick={() => handleGamxSort('gamx_j')}><GamxMeetColumnTooltip metric="j">J</GamxMeetColumnTooltip> <GamxSortIndicator col="gamx_j" /></th>
                          <th className={qHClass('gamx_u')} onClick={() => handleGamxSort('gamx_u')}><GamxMeetColumnTooltip metric="u">U</GamxMeetColumnTooltip> <GamxSortIndicator col="gamx_u" /></th>
                          <th className={qHClass('gamx_a')} onClick={() => handleGamxSort('gamx_a')}><GamxMeetColumnTooltip metric="a">A</GamxMeetColumnTooltip> <GamxSortIndicator col="gamx_a" /></th>
                          <th className={qHClass('gamx_masters')} onClick={() => handleGamxSort('gamx_masters')}><GamxMeetColumnTooltip metric="masters">M</GamxMeetColumnTooltip> <GamxSortIndicator col="gamx_masters" /></th>
                          <th className={qHClass('gamx_sm')} onClick={() => handleGamxSort('gamx_sm')}><GamxMeetColumnTooltip metric="sm">MS</GamxMeetColumnTooltip> <GamxSortIndicator col="gamx_sm" /></th>
                          <th className={qHClass('gamx_jm')} onClick={() => handleGamxSort('gamx_jm')}><GamxMeetColumnTooltip metric="jm">MJ</GamxMeetColumnTooltip> <GamxSortIndicator col="gamx_jm" /></th>
                        </tr>
                      </thead>
                      <tbody>
                        {sortedGamx.map((r, idx) => {
                          const FlagComponent = getCountryFlagComponent((r as any).country_code || r.wso);
                          const rowBadges = resultBadges[`iwf:${r.result_id}`];
                          const flagProps = getRowProps({
                            key: `result:iwf:${r.result_id}`,
                            target_data_source: 'iwf',
                            target_entity_type: 'competition_result',
                            target_entity_id: String(r.result_id),
                            label: `${r.lifter_name} — ${r.weight_class || r.age_category || 'Overall'}`,
                            sub_label: [
                              r.best_snatch ? `Sn ${r.best_snatch}kg` : null,
                              r.best_cj ? `CJ ${r.best_cj}kg` : null,
                              r.total ? `Total ${r.total}kg` : null,
                            ]
                              .filter(Boolean)
                              .join(' • '),
                            target_snapshot: {
                              meet_id: resolvedParams?.id || null,
                              meet_name: meet.meet_name,
                              date: meet.date,
                              lifter_name: r.lifter_name,
                              iwf_lifter_id: r.iwf_lifter_id ?? null,
                              weight_class: r.weight_class,
                              age_category: r.age_category,
                              body_weight_kg: r.body_weight_kg,
                              best_snatch: r.best_snatch,
                              best_cj: r.best_cj,
                              total: r.total,
                            },
                            issue_category: 'incorrect_result_data',
                          });
                          return (
                            <tr
                              key={`gamx-${r.result_id}-${idx}`}
                              onClickCapture={flagProps.onClickCapture}
                              className={`border-t first:border-t-0 dark:even:bg-gray-600/15 even:bg-gray-400/10 hover:bg-app-hover transition-colors group ${flagProps.rowClassName}`}
                              style={{ borderTopColor: 'var(--border-secondary)' }}
                            >
                              <td className="px-1 py-1.5 whitespace-nowrap text-sm font-medium text-app-primary">
                                <div className="flex items-center gap-1">
                                  <span>{((r as any)[gamxSortConfig.key] || 0) > 0 ? (idx + 1) : '-'}</span>
                                  {idx === 0 && ((r as any)[gamxSortConfig.key] || 0) > 0 && <Medal className="h-4 w-4" style={{ color: '#FFD700' }} />}
                                  {idx === 1 && ((r as any)[gamxSortConfig.key] || 0) > 0 && <Medal className="h-4 w-4" style={{ color: '#C0C0C0' }} />}
                                  {idx === 2 && ((r as any)[gamxSortConfig.key] || 0) > 0 && <Medal className="h-4 w-4" style={{ color: '#CD7F32' }} />}
                                </div>
                              </td>
                              <td className="px-1 py-1.5 max-w-[200px]" title={r.lifter_name}>
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <Link href={getAthleteUrl(r)} className="text-accent-primary hover:text-accent-primary-hover hover:underline flex items-center space-x-1 min-w-0">
                                    <span className="font-medium text-sm truncate">{r.lifter_name}</span>
                                    <ExternalLink className="h-3 w-3 shrink-0" />
                                  </Link>
                                  <PublicAnnotationBadge annotations={rowBadges} />
                                  {isReportingMode && (
                                    <FlaggableRowPill selected={flagProps.isSelected} />
                                  )}
                                </div>
                              </td>
                              <td className="px-1 py-1.5 text-sm hidden sm:table-cell max-w-[140px]">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  {FlagComponent && <FlagComponent className="shrink-0" style={{ width: '18px', height: '18px' }} />}
                                  <span className="truncate">{(r as any).country_name || (r as any).country_code || '-'}</span>
                                </div>
                              </td>
                              <td className="px-1 py-1.5 text-sm whitespace-nowrap">{r.gender === 'F' || r.gender === 'Women' || r.age_category?.toLowerCase().includes("women's") ? 'Female' : 'Male'}</td>
                              <td className="px-1 py-1.5 text-sm">{r.competition_age ?? '-'}</td>
                              <td className="px-1 py-1.5 text-sm">{(r as any).body_weight_kg ? `${(r as any).body_weight_kg}kg` : '-'}</td>
                              <td className="px-1 py-1.5 text-sm">{r.weight_class}</td>
                              <td className="px-1 py-1.5 text-sm max-w-[120px] leading-tight" style={{ fontSize: '0.75rem', whiteSpace: 'normal', wordBreak: 'break-word' }} title={r.age_category}>{r.age_category}</td>
                              <td className="px-1 py-1.5 text-sm" style={{ color: 'var(--chart-snatch)' }}>{(r as any).best_snatch ? `${(r as any).best_snatch}kg` : '-'}</td>
                              <td className="px-1 py-1.5 text-sm" style={{ color: 'var(--chart-cleanjerk)' }}>{(r as any).best_cj ? `${(r as any).best_cj}kg` : '-'}</td>
                              <td className="px-1 py-1.5 text-sm font-bold" style={{ color: 'var(--chart-total)' }}>{(r as any).total ? `${(r as any).total}kg` : '-'}</td>
                              <td className="px-1 py-1.5 text-sm font-medium" style={{ color: (r as any).gamx_total > 0 ? 'var(--chart-gamx-total)' : 'inherit' }}>{(r as any).gamx_total ? (r as any).gamx_total.toFixed(0) : '-'}</td>
                              <td className="px-1 py-1.5 text-sm font-medium" style={{ color: (r as any).gamx_s > 0 ? 'var(--chart-qpoints)' : 'inherit' }}>{(r as any).gamx_s ? (r as any).gamx_s.toFixed(0) : '-'}</td>
                              <td className="px-1 py-1.5 text-sm font-medium" style={{ color: (r as any).gamx_j > 0 ? 'var(--chart-qyouth)' : 'inherit' }}>{(r as any).gamx_j ? (r as any).gamx_j.toFixed(0) : '-'}</td>
                              <td className="px-1 py-1.5 text-sm font-medium" style={{ color: (r as any).gamx_u > 0 ? 'var(--chart-qpoints)' : 'inherit' }}>{(r as any).gamx_u ? (r as any).gamx_u.toFixed(0) : '-'}</td>
                              <td className="px-1 py-1.5 text-sm font-medium" style={{ color: (r as any).gamx_a > 0 ? 'var(--chart-qmasters)' : 'inherit' }}>{(r as any).gamx_a ? (r as any).gamx_a.toFixed(0) : '-'}</td>
                              <td className="px-1 py-1.5 text-sm font-medium" style={{ color: (r as any).gamx_masters > 0 ? 'var(--chart-qmasters)' : 'inherit' }}>{(r as any).gamx_masters ? (r as any).gamx_masters.toFixed(0) : '-'}</td>
                              <td className="px-1 py-1.5 text-sm font-medium" style={{ color: (r as any).gamx_sm > 0 ? 'var(--chart-gamx-sm)' : 'inherit' }}>{(r as any).gamx_sm ? (r as any).gamx_sm.toFixed(0) : '-'}</td>
                              <td className="px-1 py-1.5 text-sm font-medium" style={{ color: (r as any).gamx_jm > 0 ? 'var(--chart-gamx-jm)' : 'inherit' }}>{(r as any).gamx_jm ? (r as any).gamx_jm.toFixed(0) : '-'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* Results by Gender Section */}
        {renderSummaryTable("Men's Overall Rankings by Q-Points", men, 'men', showMenSummary, () => setShowMenSummary(!showMenSummary))}
        {renderSummaryTable("Women's Overall Rankings by Q-Points", women, 'women', showWomenSummary, () => setShowWomenSummary(!showWomenSummary))}
        {Object.entries(genderGroupedResults).map(([genderSection, divisionsInSection]) => {
          const isCollapsed = collapsedSections.has(genderSection);
          const hasDivisions = Object.keys(divisionsInSection).length > 0;
          if (!hasDivisions) return null;

          // Group divisions by weight class
          const extractWeightClass = (divKey: string) => {
            const m = divKey.match(/(\+?\d+(?:\.\d+)?\+?)\s*[Kk]g/i);
            return m ? m[0] : '__unknown__';
          };

          const isAgeSpecific = (divName: string) =>
            /junior|masters?|youth|under|age[\s_]?group|\(\d/i.test(divName);

          const cleanSubLabel = (divName: string, wc: string) => {
            const escaped = wc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            let label = divName
              .replace(new RegExp(escaped, 'i'), '')
              .replace(/\b(women'?s?|men'?s?)\b/gi, '')
              .replace(/\s+/g, ' ')
              .trim();
            return label || divName;
          };

          const divsByWc: Record<string, { div: string; results: MeetResult[] }[]> = {};
          Object.entries(divisionsInSection).forEach(([div, divResults]) => {
            const wc = extractWeightClass(div);
            if (!divsByWc[wc]) divsByWc[wc] = [];
            divsByWc[wc].push({ div, results: divResults });
          });

          const sortWcNum = (wc: string) => {
            const hasPlus = wc.includes('+');
            const num = parseFloat(wc.replace(/[^0-9.]/g, ''));
            return isNaN(num) ? -1 : num + (hasPlus ? 0.1 : 0);
          };

          const wcGroups: { wcKey: string; wcLabel: string; allAgesResults: MeetResult[]; children: { label: string; divKey: string; results: MeetResult[] }[] }[] = [];

          Object.entries(divsByWc)
            .sort(([a], [b]) => sortWcNum(b) - sortWcNum(a))
            .forEach(([wc, divisions]) => {
              const seenIds = new Set<number>();
              const allAgesResults: MeetResult[] = [];
              divisions.forEach(({ results }) => {
                results.forEach(r => {
                  if (!seenIds.has(r.result_id)) {
                    seenIds.add(r.result_id);
                    allAgesResults.push(r);
                  }
                });
              });

              // Sort All Ages results by total descending, then bodyweight ascending
              allAgesResults.sort((a, b) => {
                const aTotal = parseFloat((a as any).total || '0');
                const bTotal = parseFloat((b as any).total || '0');
                if (aTotal !== bTotal) return bTotal - aTotal;
                return parseFloat((a as any).body_weight_kg || '999') - parseFloat((b as any).body_weight_kg || '999');
              });

              const sortSubcategory = (label: string) => {
                if (/junior/i.test(label)) return 0;
                if (/youth/i.test(label) || /under/i.test(label)) return 1;
                const m = label.match(/\((\d+)/);
                return m ? parseInt(m[1]) : 99;
              };
              const children = divisions
                .filter(({ div }) => hasLinkedOwlcmsDivisions || isAgeSpecific(div))
                .map(({ div, results }) => ({
                  label:
                    hasLinkedOwlcmsDivisions && results[0]?._officialDivisionLabel
                      ? results[0]._officialDivisionLabel
                      : cleanSubLabel(div, wc),
                  divKey: div,
                  results,
                }))
                .sort((a, b) => sortSubcategory(a.label) - sortSubcategory(b.label));

              wcGroups.push({ wcKey: `${genderSection}-${wc}`, wcLabel: wc, allAgesResults, children });
            });


          // Render sortable IWF results table (with Country + Group columns)
          const singleAthleteOwlcmsMeetIds = new Set(
            linkedOwlcmsMeets
              .filter(link => link.relationship_type === 'single_athlete_overlap')
              .map(link => link.owlcms_meet_id)
          );
          const showEnrichedDetails =
            enrichmentViewMode === 'enriched' && results.some(r => Boolean(r.owlcms_enrichment));
          const toggleEnrichedRow = (resultId: number) => {
            setExpandedEnrichedRows(prev => {
              const next = new Set(prev);
              if (next.has(resultId)) next.delete(resultId);
              else next.add(resultId);
              return next;
            });
          };

          const renderDivisionTable = (divResults: MeetResult[], divKey: string) => (
            <div className="border-t border-app-primary overflow-x-auto">
              <table className="border-separate" style={{ borderSpacing: 0, width: 'auto' }}>
                <thead className="bg-gray-300 dark:!bg-gray-700 dark:!text-gray-200">
                  <tr className="border-b-2 border-gray-400 dark:border-gray-500">
                    <th onClick={() => handleSort(divKey, 'place')} className="px-2 py-1 text-left text-xs font-medium text-gray-900 dark:text-gray-200 uppercase tracking-wider cursor-pointer hover:bg-app-surface transition-colors select-none" style={{ width: '60px' }}>
                      <div className="flex items-center justify-start space-x-1"><span>Place</span><SortIcon column="place" sortConfig={sortConfig} division={divKey} /></div>
                    </th>
                    <th onClick={() => handleSort(divKey, 'lifter_name')} className="px-2 py-1 text-left text-xs font-medium text-gray-900 dark:text-gray-200 uppercase tracking-wider cursor-pointer hover:bg-app-surface transition-colors select-none" style={{ minWidth: '200px' }}>
                      <div className="flex items-center justify-start space-x-1"><span>Athlete</span><SortIcon column="lifter_name" sortConfig={sortConfig} division={divKey} /></div>
                    </th>
                    <th className="px-2 py-1 text-left text-xs font-medium text-gray-900 dark:text-gray-200 uppercase tracking-wider select-none" style={{ minWidth: '80px' }}>
                      <div className="flex items-center justify-start space-x-1"><span>Group</span></div>
                    </th>
                    <th onClick={() => handleSort(divKey, 'club_name')} className="px-2 py-1 text-left text-xs font-medium text-gray-900 dark:text-gray-200 uppercase tracking-wider cursor-pointer hover:bg-app-surface transition-colors select-none" style={{ minWidth: '120px' }}>
                      <div className="flex items-center justify-start space-x-1"><span>Country</span><SortIcon column="club_name" sortConfig={sortConfig} division={divKey} /></div>
                    </th>
                    <th onClick={() => handleSort(divKey, 'body_weight_kg')} className="px-2 py-1 text-left text-xs font-medium text-gray-900 dark:text-gray-200 uppercase tracking-wider cursor-pointer hover:bg-app-surface transition-colors select-none">
                      <div className="flex items-center justify-start space-x-1"><span>Bwt</span><SortIcon column="body_weight_kg" sortConfig={sortConfig} division={divKey} /></div>
                    </th>
                    <th className="w-full"></th>
                    <th onClick={() => handleSort(divKey, 'best_snatch')} className="px-2 py-1 text-right text-xs font-medium text-gray-900 dark:text-gray-200 uppercase tracking-wider cursor-pointer hover:bg-app-surface transition-colors select-none" style={{ width: '80px' }}>
                      <div className="flex items-center justify-end space-x-1"><span>Snatch</span><SortIcon column="best_snatch" sortConfig={sortConfig} division={divKey} /></div>
                    </th>
                    <th onClick={() => handleSort(divKey, 'best_cj')} className="px-2 py-1 text-right text-xs font-medium text-gray-900 dark:text-gray-200 uppercase tracking-wider cursor-pointer hover:bg-app-surface transition-colors select-none" style={{ width: '80px' }}>
                      <div className="flex items-center justify-end space-x-1"><span>C&J</span><SortIcon column="best_cj" sortConfig={sortConfig} division={divKey} /></div>
                    </th>
                    <th onClick={() => handleSort(divKey, 'total')} className="px-2 py-1 text-right text-xs font-medium text-gray-900 dark:text-gray-200 uppercase tracking-wider cursor-pointer hover:bg-app-surface transition-colors select-none" style={{ width: '80px' }}>
                      <div className="flex items-center justify-end space-x-1"><span>Total</span><SortIcon column="total" sortConfig={sortConfig} division={divKey} /></div>
                    </th>
                    {showEnrichedDetails && (
                      <th className="px-2 py-1 text-center text-xs font-medium text-gray-900 dark:text-gray-200 uppercase tracking-wider select-none" style={{ width: '40px' }}>
                        <span className="sr-only">Timing details</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {getSortedResults(divResults, divKey).map((result) => {
                    // Prefer authoritative full-field rank from linked OWLCMS participation when available
                    const displayPlace =
                      typeof result._officialTotalRank === 'number' && result._officialTotalRank > 0
                        ? result._officialTotalRank
                        : divResults.indexOf(result) + 1;
                    const rowBadges = resultBadges[`iwf:${result.result_id}`];
                    const enrichment = result.owlcms_enrichment;
                    const sessionMeta =
                      enrichment?.owlcms_meet_id != null && enrichment?.session_name
                        ? owlcmsSessions[String(enrichment.owlcms_meet_id)]?.[enrichment.session_name] ?? null
                        : null;
                    const isSingleOverlapRow = Boolean(
                      enrichment && singleAthleteOwlcmsMeetIds.has(enrichment.owlcms_meet_id)
                    );
                    const isEnrichedExpanded = Boolean(
                      showEnrichedDetails && enrichment && expandedEnrichedRows.has(result.result_id)
                    );
                    const flagProps = getRowProps({
                      key: `result:iwf:${result.result_id}`,
                      target_data_source: 'iwf',
                      target_entity_type: 'competition_result',
                      target_entity_id: String(result.result_id),
                      label: `${result.lifter_name} — ${result.weight_class || divKey}`,
                      sub_label: [
                        result.best_snatch ? `Sn ${result.best_snatch}kg` : null,
                        result.best_cj ? `CJ ${result.best_cj}kg` : null,
                        result.total ? `Total ${result.total}kg` : null,
                      ]
                        .filter(Boolean)
                        .join(' • '),
                      target_snapshot: {
                        meet_id: resolvedParams?.id || null,
                        meet_name: meet.meet_name,
                        date: meet.date,
                        lifter_name: result.lifter_name,
                        iwf_lifter_id: result.iwf_lifter_id ?? null,
                        weight_class: result.weight_class,
                        age_category: result.age_category,
                        body_weight_kg: result.body_weight_kg,
                        best_snatch: result.best_snatch,
                        best_cj: result.best_cj,
                        total: result.total,
                      },
                      issue_category: 'incorrect_result_data',
                    });
                    return (
                      <React.Fragment key={result.result_id}>
                      <tr
                        onClickCapture={flagProps.onClickCapture}
                        onClick={() => {
                          if (!isReportingMode && showEnrichedDetails && enrichment) {
                            toggleEnrichedRow(result.result_id);
                          }
                        }}
                        className={`border-t first:border-t-0 dark:even:bg-gray-600/15 even:bg-gray-400/10 hover:bg-app-hover transition-colors group ${
                          showEnrichedDetails && enrichment && !isReportingMode ? 'cursor-pointer' : ''
                        } ${flagProps.rowClassName}`}
                        style={{ borderTopColor: 'var(--border-secondary)' }}
                      >
                        <td className="px-2 py-1 whitespace-nowrap text-sm font-medium text-app-primary">
                          <div className="flex items-center gap-1">
                            <span>{displayPlace}</span>
                            {displayPlace === 1 && <Medal className="h-4 w-4" style={{ color: '#FFD700' }} />}
                            {displayPlace === 2 && <Medal className="h-4 w-4" style={{ color: '#C0C0C0' }} />}
                            {displayPlace === 3 && <Medal className="h-4 w-4" style={{ color: '#CD7F32' }} />}
                          </div>
                        </td>
                        <td className="px-2 py-1 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <Link href={getAthleteUrl(result)} className="flex items-center space-x-1 text-accent-primary group-hover:text-accent-primary-hover transition-colors hover:underline">
                              <span className="font-medium text-sm">{result.lifter_name}</span>
                              <ExternalLink className="h-3 w-3" />
                            </Link>
                            {isSingleOverlapRow && enrichment && (
                              <OwlcmsSingleAthleteBadge enrichment={enrichment} />
                            )}
                            <PublicAnnotationBadge annotations={rowBadges} />
                            {isReportingMode && (
                              <FlaggableRowPill selected={flagProps.isSelected} />
                            )}
                          </div>
                          <div className="text-xs text-app-muted">
                            {result.competition_age && `Age ${result.competition_age}`}
                            {result.iwf_lifter_id && result.competition_age && ' \u2022 '}
                            {result.iwf_lifter_id && `#${result.iwf_lifter_id}`}
                          </div>
                          {showEnrichedDetails && enrichment && (
                            <OwlcmsInlineMetadata enrichment={enrichment} sessionMeta={sessionMeta} />
                          )}
                        </td>
                        <td className="px-2 py-1 whitespace-nowrap text-sm text-app-secondary">
                          {result.competition_group ? (
                            <span className="inline-block px-2 py-0.5 bg-accent-primary/20 text-accent-primary rounded font-semibold text-xs">{result.competition_group}</span>
                          ) : <span className="text-app-muted">-</span>}
                        </td>
                        <td className="px-2 py-1 whitespace-nowrap text-sm text-app-secondary">
                          <div className="flex items-center gap-2">
                            {(() => {
                              const FlagComponent = getCountryFlagComponent(result.wso);
                              if (!FlagComponent) return null;
                              if (FlagComponent === AnaFlag && meet) {
                                const meetYear = new Date(meet.date).getFullYear();
                                return <FlagComponent style={{ width: '18px', height: '18px' }} year={meetYear} />;
                              }
                              return <FlagComponent style={{ width: '18px', height: '18px' }} />;
                            })()}
                            <span className="text-sm">{result.club_name || '-'}</span>
                          </div>
                        </td>
                        <td className="px-2 py-1 whitespace-nowrap text-sm text-app-secondary text-left">
                          <div>{result.body_weight_kg ? `${result.body_weight_kg}kg` : '-'}</div>
                          {showEnrichedDetails &&
                            enrichment?.scale_weight_kg !== null &&
                            enrichment?.scale_weight_kg !== undefined &&
                            Number(enrichment.scale_weight_kg) !== Number(result.body_weight_kg) && (
                              <div className="text-[10px] text-app-muted">scale: {enrichment.scale_weight_kg}kg</div>
                            )}
                        </td>
                        <td></td>
                        <td className="px-2 py-1 whitespace-nowrap text-sm text-left" style={{ color: 'var(--chart-snatch)' }}>
                          <div className="font-medium">
                            {result.best_snatch ? `${result.best_snatch}kg` : '-'}
                            {typeof result._officialSnatchRank === 'number' && result._officialSnatchRank > 0 && (
                              <span className="text-[11px] font-normal text-app-muted ml-1">(#{result._officialSnatchRank})</span>
                            )}
                          </div>
                          <div className="text-xs text-app-muted">
                            {[result.snatch_lift_1, result.snatch_lift_2, result.snatch_lift_3].filter(a => a && a !== '0').map((attempt, i) => {
                              const w = parseInt(attempt!);
                              return <span key={i} className={w > 0 ? '' : 'text-red-500'} style={w > 0 ? { color: 'var(--chart-snatch)' } : {}}>{Math.abs(w)}{i < 2 ? '/' : ''}</span>;
                            })}
                          </div>
                        </td>
                        <td className="px-2 py-1 whitespace-nowrap text-sm text-left" style={{ color: 'var(--chart-cleanjerk)' }}>
                          <div className="font-medium">
                            {result.best_cj ? `${result.best_cj}kg` : '-'}
                            {typeof result._officialCleanJerkRank === 'number' && result._officialCleanJerkRank > 0 && (
                              <span className="text-[11px] font-normal text-app-muted ml-1">(#{result._officialCleanJerkRank})</span>
                            )}
                          </div>
                          <div className="text-xs text-app-muted">
                            {[result.cj_lift_1, result.cj_lift_2, result.cj_lift_3].filter(a => a && a !== '0').map((attempt, i) => {
                              const w = parseInt(attempt!);
                              return <span key={i} className={w > 0 ? '' : 'text-red-500'} style={w > 0 ? { color: 'var(--chart-cleanjerk)' } : {}}>{Math.abs(w)}{i < 2 ? '/' : ''}</span>;
                            })}
                          </div>
                        </td>
                        <td className="px-2 py-1 whitespace-nowrap text-sm font-bold text-left" style={{ color: 'var(--chart-total)' }}>{result.total ? `${result.total}kg` : '-'}</td>
                        {showEnrichedDetails && (
                          <td className="px-2 py-1 text-center">
                            {enrichment ? (
                              <button
                                type="button"
                                aria-label={isEnrichedExpanded ? 'Collapse OWLCMS timing details' : 'Expand OWLCMS timing details'}
                                className="p-1 rounded-md text-app-muted hover:text-accent-primary hover:bg-app-hover transition-colors inline-flex items-center justify-center"
                              >
                                {isEnrichedExpanded ? <ChevronDown className="h-4 w-4 text-accent-primary" /> : <ChevronRight className="h-4 w-4" />}
                              </button>
                            ) : null}
                          </td>
                        )}
                      </tr>
                      {isEnrichedExpanded && enrichment && (
                        <tr className="border-l-4 border-accent-primary bg-app-surface/40">
                          <td colSpan={10} className="p-4 border-b border-app-primary">
                            <OwlcmsEnrichmentDrawer
                              athleteName={result.lifter_name}
                              bodyWeightKg={result.body_weight_kg}
                              bestSnatch={result.best_snatch}
                              bestCj={result.best_cj}
                              snatchAttempts={[result.snatch_lift_1, result.snatch_lift_2, result.snatch_lift_3]}
                              cjAttempts={[result.cj_lift_1, result.cj_lift_2, result.cj_lift_3]}
                              enrichment={enrichment}
                              sessionMeta={sessionMeta}
                            />
                          </td>
                        </tr>
                      )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );

          const totalAthletes = Object.values(divisionsInSection).reduce((sum, arr) => sum + arr.filter(r => !r.isDuplicateForAge).length, 0);

          return (
            <div key={genderSection} className={isCollapsed ? 'mb-2' : 'mb-6'}>
              <div className="mb-3">
                <button onClick={() => toggleSection(genderSection)} className="flex items-center space-x-2 text-app-primary hover:text-accent-primary transition-colors mb-2 text-left">
                  {isCollapsed ? <ChevronRight className="h-5 w-5" /> : <ChevronDown className="h-5 w-5" />}
                  <h2 className="text-2xl font-bold">{genderSection}</h2>
                  <span className="ml-2 text-sm font-normal text-app-muted">({totalAthletes} athletes)</span>
                </button>
              </div>

              {!isCollapsed && wcGroups.map(({ wcKey, wcLabel, allAgesResults, children }) => {
                const isWcCollapsed = !expandedSubrows.has(wcKey);
                const allAgesKey = `${wcKey}-All Ages`;
                const isAllAgesCollapsed = !expandedSubrows.has(allAgesKey);

                return (
                  <div key={wcKey} className="card-primary p-0 mb-1 max-w-[1150px] ml-7">
                    <div onClick={() => { setExpandedSubrows(prev => { const n = new Set(prev); n.has(wcKey) ? n.delete(wcKey) : n.add(wcKey); return n; }); }} className="cursor-pointer hover:bg-app-hover transition-colors rounded-t-lg">
                      <h3 className="text-xl font-bold px-3 py-1 flex items-center text-app-primary">
                        {isWcCollapsed ? <ChevronRight className="h-5 w-5 mr-2" /> : <ChevronDown className="h-5 w-5 mr-2" />}
                        <span>{wcLabel}</span>
                        <span className="ml-auto text-sm text-app-muted">{allAgesResults.length} total athletes</span>
                      </h3>
                    </div>
                    {!isWcCollapsed && (
                      <div className="border-t border-app-primary px-3 pb-3">
                        <div className="mt-4 mb-2 space-y-2">
                          {!hasLinkedOwlcmsDivisions && (
                          <div className="ml-8 border-l-4 border-accent-secondary rounded-r-lg mr-2">
                            <div onClick={() => { setExpandedSubrows(prev => { const n = new Set(prev); n.has(allAgesKey) ? n.delete(allAgesKey) : n.add(allAgesKey); return n; }); }} className="cursor-pointer hover:bg-app-hover transition-colors rounded-tr-lg">
                              <h4 className="text-base font-bold p-2 flex items-center text-app-primary">
                                {isAllAgesCollapsed ? <ChevronRight className="h-4 w-4 mr-2 text-gray-400" /> : <ChevronDown className="h-4 w-4 mr-2 text-gray-400" />}
                                <span className="mr-2 text-app-muted">↳</span>
                                <span>All Ages</span>
                                <span className="ml-2 text-sm font-normal text-app-muted">(Overall Rankings)</span>
                                <span className="ml-auto text-sm text-app-muted">{allAgesResults.length} athletes</span>
                              </h4>
                            </div>
                            {!isAllAgesCollapsed && renderDivisionTable(allAgesResults, `${wcKey}-all-ages`)}
                          </div>
                          )}
                          {children.map(({ label, divKey, results: childResults }) => {
                            const childKey = `${wcKey}-${label}`;
                            const isChildCollapsed = !expandedSubrows.has(childKey);
                            const officialOwlcmsMeetId = childResults[0]?._officialOwlcmsMeetId;
                            return (
                              <div key={label} className="ml-8 border-l-4 border-accent-primary rounded-r-lg mr-2">
                                <div onClick={() => { setExpandedSubrows(prev => { const n = new Set(prev); n.has(childKey) ? n.delete(childKey) : n.add(childKey); return n; }); }} className="cursor-pointer hover:bg-app-hover transition-colors rounded-tr-lg">
                                  <h4 className="text-base font-bold p-2 flex flex-wrap items-center gap-x-2 text-app-primary">
                                    {isChildCollapsed ? <ChevronRight className="h-4 w-4 text-gray-400" /> : <ChevronDown className="h-4 w-4 text-gray-400" />}
                                    <span className="text-app-muted">↳</span>
                                    <span>{label}</span>
                                    {hasLinkedOwlcmsDivisions && officialOwlcmsMeetId != null && (
                                      <Link
                                        href={`/meet/owlcms/${officialOwlcmsMeetId}`}
                                        onClick={(e) => e.stopPropagation()}
                                        className="text-xs font-normal text-accent-primary hover:underline"
                                        title="View full competition field and official rankings across all delegations"
                                      >
                                        IWF athletes only • Full field →
                                      </Link>
                                    )}
                                    <span className="ml-auto text-sm text-app-muted">{childResults.length} athletes</span>
                                  </h4>
                                </div>
                                {!isChildCollapsed && renderDivisionTable(childResults, divKey)}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

