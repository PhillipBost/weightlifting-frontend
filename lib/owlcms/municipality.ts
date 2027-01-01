import type { UploaderSelections } from '../../types/federation'

// Static country aliases from owlcms-geocoder.js and the 2026 member roster.
// Keep the browser and both publication routes independent of geocoder clients.
const isoCodes: Record<string, string> = {
  AF: "AFG", AL: "ALB", DZ: "ALG", AD: "AND", AO: "ANG", AN: "ANT", AR: "ARG", AM: "ARM",
  AW: "ARU", AS: "ASA", AU: "AUS", AT: "AUT", AZ: "AZE", BS: "BAH", BD: "BAN", BB: "BAR",
  BI: "BDI", BE: "BEL", BJ: "BEN", BM: "BER", BT: "BHU", BA: "BIH", BZ: "BIZ", BY: "BLR",
  BO: "BOL", BW: "BOT", BR: "BRA", BH: "BRN", BN: "BRU", BG: "BUL", BF: "BUR", CF: "CAF",
  KH: "CAM", CA: "CAN", KY: "CAY", CG: "CGO", TD: "CHA", CL: "CHI", CN: "CHN", CI: "CIV",
  CM: "CMR", CD: "COD", CK: "COK", CO: "COL", KM: "COM", CV: "CPV", CR: "CRC", HR: "CRO",
  CU: "CUB", CY: "CYP", CZ: "CZE", DK: "DEN", DJ: "DJI", DM: "DMA", DO: "DOM", EC: "ECU",
  EG: "EGY", ER: "ERI", SV: "ESA", ES: "ESP", EE: "EST", ET: "ETH", FJ: "FIJ", FI: "FIN",
  FR: "FRA", FM: "FSM", GA: "GAB", GM: "GAM", GB: "GBR", GW: "GBS", GE: "GEO", GQ: "GEQ",
  DE: "GER", GH: "GHA", GR: "GRE", GD: "GRN", GT: "GUA", GN: "GUI", GU: "GUM", GY: "GUY",
  HT: "HAI", HK: "HKG", HN: "HON", HU: "HUN", ID: "INA", IN: "IND", IR: "IRI", IE: "IRL",
  IQ: "IRQ", IS: "ISL", IL: "ISR", VI: "ISV", IT: "ITA", VG: "IVB", JM: "JAM", JO: "JOR",
  JP: "JPN", KZ: "KAZ", KE: "KEN", KG: "KGZ", KI: "KIR", KR: "KOR", SA: "KSA", KW: "KUW",
  LA: "LAO", LV: "LAT", LY: "LBA", LB: "LBN", LR: "LBR", LC: "LCA", LS: "LES", LI: "LIE",
  LT: "LTU", LU: "LUX", MG: "MAD", MA: "MAR", MY: "MAS", MW: "MAW", MD: "MDA", MV: "MDV",
  MX: "MEX", MN: "MGL", MH: "MHL", MK: "MKD", ML: "MLI", MT: "MLT", ME: "MNE", MC: "MON",
  MZ: "MOZ", MU: "MRI", MR: "MTN", MM: "MYA", NA: "NAM", NI: "NCA", NL: "NED", NP: "NEP",
  NG: "NGR", NE: "NIG", NO: "NOR", NR: "NRU", NZ: "NZL", OM: "OMA", PK: "PAK", PA: "PAN",
  PY: "PAR", PE: "PER", PH: "PHI", PS: "PLE", PW: "PLW", PG: "PNG", PL: "POL", PT: "POR",
  KP: "PRK", PR: "PUR", QA: "QAT", RO: "ROU", ZA: "RSA", RU: "RUS", RW: "RWA", WS: "SAM",
  SN: "SEN", SC: "SEY", SG: "SGP", KN: "SKN", SL: "SLE", SI: "SLO", SM: "SMR", SB: "SOL",
  SO: "SOM", RS: "SRB", LK: "SRI", SS: "SSD", ST: "STP", SD: "SUD", CH: "SUI", SR: "SUR",
  SK: "SVK", SE: "SWE", SZ: "SWZ", SY: "SYR", TZ: "TAN", TO: "TGA", TH: "THA", TJ: "TJK",
  TM: "TKM", TL: "TLS", TG: "TOG", TW: "TPE", TT: "TTO", TN: "TUN", TR: "TUR", TV: "TUV",
  AE: "UAE", UG: "UGA", UA: "UKR", UY: "URU", US: "USA", UZ: "UZB", VU: "VAN", VE: "VEN",
  VN: "VIE", VC: "VIN", YE: "YEM", ZM: "ZAM", ZW: "ZIM"
}
const countries = new Set(Object.values(isoCodes))
const countryNames: Record<string, string> = {
  "argentina": "ARG", "aruba": "ARU", "australia": "AUS", "austria": "AUT",
  "bahrain": "BRN", "belarus": "BLR", "belgium": "BEL", "bolivia": "BOL",
  "brazil": "BRA", "brasil": "BRA", "bulgaria": "BUL", "canada": "CAN",
  "chile": "CHI", "china": "CHN", "colombia": "COL", "costa rica": "CRC",
  "croatia": "CRO", "cuba": "CUB", "czech republic": "CZE", "czechia": "CZE",
  "denmark": "DEN", "dominican republic": "DOM", "republica dominicana": "DOM", "ecuador": "ECU",
  "egypt": "EGY", "el salvador": "ESA", "estonia": "EST", "fiji": "FIJ",
  "finland": "FIN", "france": "FRA", "georgia": "GEO", "germany": "GER",
  "great britain": "GBR", "greece": "GRE", "guatemala": "GUA", "honduras": "HON",
  "hungary": "HUN", "iceland": "ISL", "india": "IND", "indonesia": "INA",
  "iran": "IRI", "iraq": "IRQ", "ireland": "IRL", "israel": "ISR",
  "italy": "ITA", "jamaica": "JAM", "japan": "JPN", "kazakhstan": "KAZ",
  "kenya": "KEN", "kuwait": "KUW", "latvia": "LAT", "lithuania": "LTU",
  "malaysia": "MAS", "mexico": "MEX", "méxico": "MEX", "moldova": "MDA",
  "mongolia": "MGL", "nauru": "NRU", "netherlands": "NED", "new zealand": "NZL",
  "nicaragua": "NCA", "nigeria": "NGR", "norway": "NOR", "panama": "PAN",
  "panamá": "PAN", "papua new guinea": "PNG", "paraguay": "PAR", "peru": "PER",
  "perú": "PER", "philippines": "PHI", "poland": "POL", "portugal": "POR",
  "puerto rico": "PUR", "qatar": "QAT", "romania": "ROU", "russia": "RUS",
  "saudi arabia": "KSA", "serbia": "SRB", "singapore": "SGP", "slovakia": "SVK",
  "south africa": "RSA", "south korea": "KOR", "korea": "KOR", "spain": "ESP",
  "sweden": "SWE", "switzerland": "SUI", "taiwan": "TPE", "chinese taipei": "TPE",
  "thailand": "THA", "tunisia": "TUN", "turkey": "TUR", "türkiye": "TUR",
  "ukraine": "UKR", "united arab emirates": "UAE", "united kingdom": "GBR", "united states": "USA",
  "united states of america": "USA", "uruguay": "URU", "uzbekistan": "UZB", "venezuela": "VEN",
  "vietnam": "VIE", "armenia": "ARM", "azerbaijan": "AZE", "islamic republic of iran": "IRI",
  "pakistan": "PAK", "democratic people's republic of korea": "PRK", "turkmenistan": "TKM", "albania": "ALB",
  "kyrgyzstan": "KGZ", "republic of korea": "KOR", "libya": "LBA", "madagascar": "MAD",
  "mauritius": "MRI", "seychelles": "SEY", "afghanistan": "AFG", "algeria": "ALG",
  "antigua and barbuda": "ANT", "american samoa": "ASA", "bahamas": "BAH", "bangladesh": "BAN",
  "barbados": "BAR", "burundi": "BDI", "bhutan": "BHU", "bosnia and herzegovina": "BIH",
  "belize": "BIZ", "botswana": "BOT", "brunei": "BRU", "cambodia": "CAM",
  "cayman islands": "CAY", "congo": "CGO", "cameroon": "CMR", "democratic republic of the congo": "COD",
  "cook islands": "COK", "comoros": "COM", "cape verde": "CPV", "curacao": "CUR",
  "cyprus": "CYP", "ethiopia": "ETH", "faroe islands": "FRO", "federated states of micronesia": "FSM",
  "gambia": "GAM", "equatorial guinea": "GEQ", "ghana": "GHA", "guinea": "GUI",
  "guam": "GUM", "guyana": "GUY", "haiti": "HAI", "hong kong, china": "HKG",
  "u.s. virgin islands": "ISV", "jordan": "JOR", "kiribati": "KIR", "kosovo": "KOS",
  "laos": "LAO", "lebanon": "LBN", "liberia": "LBR", "lesotho": "LES",
  "luxembourg": "LUX", "macau": "MAC", "morocco": "MAR", "malawi": "MAW",
  "maldives": "MDV", "marshall islands": "MHL", "north macedonia": "MKD", "mali": "MLI",
  "malta": "MLT", "monaco": "MON", "mauritania": "MTN", "myanmar": "MYA",
  "new caledonia": "NCL", "nepal": "NEP", "niue": "NIU", "northern marianas": "NMI",
  "norfolk island": "NRF", "oman": "OMA", "palestine": "PLE", "palau": "PLW",
  "rwanda": "RWA", "samoa": "SAM", "senegal": "SEN", "sierra leone": "SLE",
  "slovenia": "SLO", "san marino": "SMR", "solomon islands": "SOL", "somalia": "SOM",
  "sri lanka": "SRI", "sudan": "SUD", "suriname": "SUR", "eswatini": "SWZ",
  "syria": "SYR", "tahiti": "TAH", "tanzania": "TAN", "turks & caicos islands": "TCA",
  "tonga": "TGA", "tajikistan": "TJK", "east timor": "TLS", "trinidad and tobago": "TTO",
  "tuvalu": "TUV", "uganda": "UGA", "vanuatu": "VAN", "saint vincent and the grenadines": "VIN",
  "wallis and futuna": "WLF", "yemen": "YEM", "zambia": "ZAM", "zanzibar": "ZAN",
  "zimbabwe": "ZIM"
}

export function hostCountryCode(value: unknown, allowIso2 = true): string | null {
  if (typeof value !== 'string') return null
  const code = value.trim().toUpperCase()
  if (countries.has(code)) return code
  if (allowIso2 && Object.hasOwn(isoCodes, code)) return isoCodes[code]
  const name = value.trim().toLowerCase()
  return Object.hasOwn(countryNames, name) ? countryNames[name] : null
}

const regions: Record<string, Record<string, string>> = {
    CAN: { AB:'Alberta', BC:'British Columbia', MB:'Manitoba', NB:'New Brunswick',
        NL:'Newfoundland and Labrador', NS:'Nova Scotia', NT:'Northwest Territories',
        NU:'Nunavut', ON:'Ontario', PE:'Prince Edward Island', QC:'Québec', SK:'Saskatchewan', YT:'Yukon' },
    AUS: { ACT:'Australian Capital Territory', NSW:'New South Wales', NT:'Northern Territory',
        QLD:'Queensland', SA:'South Australia', TAS:'Tasmania', VIC:'Victoria', WA:'Western Australia' },
    USA: { AL:'Alabama', AK:'Alaska', AZ:'Arizona', AR:'Arkansas', CA:'California', CO:'Colorado',
        CT:'Connecticut', DE:'Delaware', DC:'District of Columbia', FL:'Florida', GA:'Georgia',
        HI:'Hawaii', ID:'Idaho', IL:'Illinois', IN:'Indiana', IA:'Iowa', KS:'Kansas', KY:'Kentucky',
        LA:'Louisiana', ME:'Maine', MD:'Maryland', MA:'Massachusetts', MI:'Michigan', MN:'Minnesota',
        MS:'Mississippi', MO:'Missouri', MT:'Montana', NE:'Nebraska', NV:'Nevada', NH:'New Hampshire',
        NJ:'New Jersey', NM:'New Mexico', NY:'New York', NC:'North Carolina', ND:'North Dakota',
        OH:'Ohio', OK:'Oklahoma', OR:'Oregon', PA:'Pennsylvania', RI:'Rhode Island', SC:'South Carolina',
        SD:'South Dakota', TN:'Tennessee', TX:'Texas', UT:'Utah', VT:'Vermont', VA:'Virginia',
        WA:'Washington', WV:'West Virginia', WI:'Wisconsin', WY:'Wyoming' }
};

const clean = (value: unknown) => typeof value === 'string' ? value.trim() : ''
const fold = (value: string) => clean(value).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

// Mirror addressRegions in owlcms-host-subdivision.js. These tokens are used
// only to validate the address, never to populate a subdivision.
function addressRegions(city: string, venue: string, country: string) {
  const names = regions[country] ?? {}
  const matches = new Set<string>()
  for (const [field, text] of Object.entries({ city, venue })) {
    const parts = text.split(',').map(clean)
    if (!parts[0]) continue
    for (let i = 1; i < parts.length; i++) {
      if (!parts[i - 1]) continue
      if (field === 'venue' && i === 1 && !/\d/.test(parts[0]) && fold(parts[0]) !== fold(city)) continue
      const token = parts[i].replace(/\s+(?:\d{4,5}(?:-\d{4})?|[A-Z]\d[A-Z]\s?\d[A-Z]\d)$/i, '').replace(/\.$/, '')
      for (const [code, name] of Object.entries(names)) {
        if (token.toUpperCase() === code || fold(token) === fold(name)) matches.add(code)
      }
    }
  }
  const suffix = country === 'AUS' ? city.match(/^.+\s([A-Z]{2,3})\.?$/)
    : country === 'CAN' ? city.match(/\s([A-Z]{2})\s+[A-Z]\d[A-Z]\s?\d[A-Z]\d$/i) : null
  if (suffix && Object.hasOwn(names, suffix[1].toUpperCase())) matches.add(suffix[1].toUpperCase())
  return matches
}

type Source = {
  competition?: { competitionCity?: unknown; competitionSite?: unknown; country?: unknown }
  city?: unknown
  country?: unknown
  venue?: unknown
}
type Selections = { host_country_code?: unknown; cleared?: string[] }
type Municipality = { city: string | null; warning: string | null }

const ambiguous = 'The address does not identify a single city. Check the city and host country. You can continue with the city blank.'

// Match the backend importer's hostMunicipality contract for new uploads.
// Only the derived city is written. The source also serves as the archive copy.
export function parseMunicipality(payload: Source, selections?: Selections | null): Municipality {
  const comp = payload.competition ?? {}
  const cleared = selections?.cleared ?? []
  const raw = comp.competitionCity || payload.city
  if (cleared.includes('city') || raw == null || raw === '') return { city: null, warning: null }
  if (typeof raw !== 'string') return { city: null, warning: ambiguous }
  const sourceCountry = cleared.includes('country') ? '' : clean(comp.country || payload.country)
  const selected = cleared.includes('host_country_code') ? null : hostCountryCode(selections?.host_country_code)
  const supplied = hostCountryCode(sourceCountry)
  if (selected && supplied && selected !== supplied) {
    return { city: null, warning: 'The selected host country conflicts with the country in the file. Check both countries. The city will stay blank while they disagree.' }
  }
  const country = selected || supplied || ''
  const hints = addressRegions(raw.trim(), cleared.includes('venue') ? '' : clean(comp.competitionSite || payload.venue), country)
  if (hints.size > 1) {
    return { city: null, warning: 'The location fields list conflicting states or provinces. Check the city and venue in the file. You can continue with the city blank.' }
  }

  let value = raw.trim().replace(/\s+/g, ' ')
  if (!value) return { city: null, warning: null }
  const postal = country === 'CAN' ? value.match(/(?:,\s*|\s+)[A-Z]\d[A-Z]\s?\d[A-Z]\d$/i)
    : country === 'USA' && hints.size ? value.match(/\s+\d{5}(?:-\d{4})?$/) : null
  if (postal) value = value.slice(0, postal.index)
  if (country === 'AUS' && hints.size) value = value.replace(/\s+[A-Z]{2,3}\.?$/, '')
  const parts = value.split(',').map(clean)
  const last = parts[parts.length - 1]
  if (parts.length > 1 && ((hints.size && addressRegions('City, ' + last, '', country).size) ||
      (country && hostCountryCode(last) === country))) parts.pop()
  if ((country === 'CAN' || country === 'USA') && parts.length === 2 &&
      /^\d+\s+\D/.test(parts[0]) && (postal || hints.size)) {
    parts.shift()
    if (country === 'CAN') parts[0] = parts[0].replace(/\s+(QC|ON|BC|AB|MB|NB|NL|NS|NT|NU|PE|SK|YT)$/i, '')
  }
  if (parts.length !== 1) return { city: null, warning: ambiguous }
  let city = parts[0]
  const pair = city.match(/^(.+?)\s*-\s+(.+)$/)
  if (pair && country && hostCountryCode(pair[2]) === country) city = pair[1]
  if (!city || /[\d;|]|^(?:unknown|none|n\/a|tbd|null)$/i.test(city) ||
      (country && hostCountryCode(city, false) === country) || fold(city) === fold(sourceCountry)) {
    return { city: null, warning: ambiguous }
  }
  if (country === 'CAN') {
    if (/^la\s?prairie$/i.test(city)) city = 'La Prairie'
    if (/^st[.]?[- ]hyacinthe$/i.test(city)) city = 'Saint-Hyacinthe'
    if (/^(?:st|saint)-michel-des-saints$/i.test(city)) city = 'Saint-Michel-des-Saints'
  }
  return { city, warning: null }
}

/** Shared by direct uploads, dry runs and separate-meet staging. */
export function publicationFields(payload: Source, selections: UploaderSelections | null = null) {
  const { city, warning } = parseMunicipality(payload, selections)
  const cleared = new Set(selections?.cleared)
  const country = cleared.has('country') ? null : clean(payload.competition?.country || payload.country) || null
  const venue = cleared.has('venue') ? null : clean(payload.competition?.competitionSite || payload.venue) || null
  return {
    cityWarning: warning,
    fields: {
      city, venue, country,
      host_country_code: cleared.has('host_country_code') ? null : selections?.host_country_code || hostCountryCode(country),
      organizer_federation_id: cleared.has('organizer_id') ? null : selections?.organizer_id ?? null,
      competition_scope: cleared.has('competition_scope') ? null : selections?.competition_scope ?? null,
      uploader_selections: selections
    }
  }
}
