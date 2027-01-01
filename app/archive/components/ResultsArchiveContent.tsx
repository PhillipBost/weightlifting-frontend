'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { cityKey, cityLabel, cityOptions, archiveCountry, reconcileGeography, subdivisionOptions } from '../geography';
import {
    Loader2,
    Search,
    Filter,
    RefreshCw,
    AlertTriangle,
    MapPin,
    Calendar,
    ExternalLink,
    Trophy,
    Users,
    Mountain,
    Archive,
    ChevronLeft,
    ChevronRight,
    Download,
    Printer,
    FileSpreadsheet,
    X,
    ChevronDown
} from 'lucide-react';
import Link from 'next/link';
import { SearchableDropdown } from '../../components/SearchableDropdown';
import { getCountryFlagComponent } from '../../utils/countryFlags';

// Types
export interface Meet {
    id: string;
    datasetId: string | number; // original ID
    name: string;
    date: string;
    location: string;
    federation: 'USAW' | 'IWF' | 'OWLCMS';
    url?: string;
    meetType?: string;
    athleteCount?: number;
    elevation?: number; // For USAW meets
    national?: string;
    international?: string;
    continental?: string;
    organizer?: string;
    city?: string;
    wso?: string; // stored as wso_geography in DB
    state?: string;
    country?: string;
    level?: string;
}

interface FilterState {
    searchTerm: string;
    selectedSources: string[]; // 'USAW', 'IWF'
    selectedYears: number[];
    metadata: Partial<Record<typeof extraKeys[number], string[]>>;
    selectedWSO: string[];
    selectedStates: string[];
    selectedCountries: string[];
    selectedLevels: string[];
    startDate?: string;
    endDate?: string;
}

const ARCHIVE_STORAGE_KEY = 'owlanalytics_archive_state_v1';

const DEFAULT_FILTERS: FilterState = {
    searchTerm: '',
    selectedSources: [],
    selectedYears: [],
    metadata: {},
    selectedWSO: [],
    selectedStates: [],
    selectedCountries: [],
    selectedLevels: [],
    startDate: '',
    endDate: ''
};

const extraColumns = [
    { key: 'national', label: 'National Federation' },
    { key: 'international', label: 'International Federation' },
    { key: 'continental', label: 'Continental Federation' },
    { key: 'organizer', label: 'Event Organizer' },
    { key: 'city', label: 'City' }
] as const;
const extraKeys = extraColumns.map(column => column.key);
const extraDefaults = { national: true, international: false, continental: false, organizer: false, city: false, country: false };
const metadataColumns = [...extraColumns, { key: 'country', label: 'Country' } as const];

const DEFAULT_VISIBLE_COLUMNS = {
    date: true,
    name: true,
    location: true,
    federation: true,
    ...extraDefaults,
    state: true,
    wso: true,
    level: true,
    athleteCount: true,
    link: false
};

const ARCHIVE_URL_KEYS = [
    ...extraKeys,
    'organization',
    'q',
    'sources',
    'years',
    'wso',
    'states',
    'countries',
    'levels',
    'start',
    'end',
    'sort',
    'dir',
    'page',
    'limit',
    'filters'
] as const;

const VALID_SORT_KEYS = new Set<keyof Meet>([
    'date',
    'name',
    'location',
    ...extraKeys,
    'country',
    'federation',
    'state',
    'wso',
    'level',
    'athleteCount'
]);

const VALID_PAGE_SIZES = new Set([25, 50, 100, 200]);

function parseCsvList(raw: string | null): string[] {
    if (!raw) return [];
    return raw
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
}

function selectedFirst<T>(options: T[], selected: T[]) {
    if (!selected.length) return options;
    const pinned = new Set(selected);
    return [...options.filter(value => pinned.has(value)), ...options.filter(value => !pinned.has(value))];
}

const filterControl = 'w-full min-w-0 h-8 bg-app-tertiary border border-app-primary rounded-lg text-sm text-app-primary focus:outline-none focus:ring-2 focus:ring-blue-500';
const filterTrigger = filterControl + ' flex items-center justify-between px-2';

function FilterGroup({ title, children, gridClass = 'max-md:[&>*:first-child]:col-span-full' }: {
    title: string;
    children: React.ReactNode;
    gridClass?: string;
}) {
    return (
        <fieldset className="min-w-0 py-1.5 border-b border-app-primary">
            <legend className="float-left w-full mb-1 text-sm font-semibold text-app-primary">{title}</legend>
            <div className={`clear-both grid grid-cols-1 min-[380px]:grid-cols-2 md:grid-cols-3 items-end gap-2 text-sm [&>*]:min-w-0 ${gridClass}`}>
                {children}
            </div>
        </fieldset>
    );
}

export function ResultsArchiveContent({ initialMeets = [] }: { initialMeets?: Meet[] }) {
    const [hasHydrated, setHasHydrated] = useState(false);

    // State
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [meets, setMeets] = useState<Meet[]>(initialMeets);

    const metadataOptions = useMemo(() => Object.fromEntries(extraKeys.filter(key => key !== 'city').map(key => [
        key, Array.from(new Set(meets.flatMap(meet => meet[key] ? [meet[key]] : []))).sort()
    ])), [meets]);

    // Filter Options
    const [wsoOptions, setWsoOptions] = useState<string[]>([]);
    const [countryOptions, setCountryOptions] = useState<string[]>([]);

    // Filters
    const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);
    const stateOptions = useMemo(
        () => subdivisionOptions(meets, filters.selectedCountries, filters.selectedSources),
        [meets, filters.selectedCountries, filters.selectedSources]
    );

    const { selectedCountries, selectedStates, selectedSources } = filters;
    const cities = useMemo(() => {
        const options = cityOptions(meets, { selectedCountries, selectedStates, selectedSources });
        return [...options.keys()].sort((a, b) => a.localeCompare(b));
    }, [meets, selectedCountries, selectedStates, selectedSources]);
    const selectedCities = filters.metadata.city || [];
    const visibleCities = [...cities, ...selectedCities.filter(key => !cities.includes(key))];

    const [showFilters, setShowFilters] = useState(false);
    const [showYearDropdown, setShowYearDropdown] = useState(false);

    // Pagination
    const [currentPage, setCurrentPage] = useState(1);
    const [itemsPerPage, setItemsPerPage] = useState(50);

    // Sorting State
    const [sortConfig, setSortConfig] = useState<{ key: keyof Meet; direction: 'asc' | 'desc' }>({ key: 'date', direction: 'desc' });

    // Column Visibility State
    const [showColumnVisibility, setShowColumnVisibility] = useState(false);
    const [visibleColumns, setVisibleColumns] = useState(DEFAULT_VISIBLE_COLUMNS);

    // Hydrate persisted state from URL query params (priority) or localStorage fallback
    useEffect(() => {
        if (typeof window === 'undefined') return;

        let savedState: any = null;
        try {
            const raw = window.localStorage.getItem(ARCHIVE_STORAGE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && typeof parsed === 'object') {
                    savedState = parsed;
                }
            }
        } catch {
            // Ignore storage read errors (e.g. private browsing)
        }

        // Always restore column visibility preferences from localStorage if present
        if (savedState?.visibleColumns && typeof savedState.visibleColumns === 'object') {
            setVisibleColumns({
                ...DEFAULT_VISIBLE_COLUMNS,
                ...savedState.visibleColumns
            });
        }

        const params = new URLSearchParams(window.location.search);
        const hasArchiveUrlParams = ARCHIVE_URL_KEYS.some(key => params.has(key));

        if (hasArchiveUrlParams) {
            const parsedYears = parseCsvList(params.get('years'))
                .map(y => Number(y))
                .filter(y => Number.isInteger(y) && y > 1900 && y < 2200);

            setFilters(reconcileGeography(meets, {
                searchTerm: params.get('q') || '',
                selectedSources: parseCsvList(params.get('sources')),
                selectedYears: parsedYears,
                metadata: Object.fromEntries(extraKeys.map(key => [key, params.getAll(key)])),
                selectedWSO: params.has('organization') ? params.getAll('organization') : parseCsvList(params.get('wso')),
                selectedStates: parseCsvList(params.get('states')),
                selectedCountries: parseCsvList(params.get('countries')),
                selectedLevels: parseCsvList(params.get('levels')),
                startDate: params.get('start') || '',
                endDate: params.get('end') || ''
            }, true));

            if (params.get('filters') === '1') {
                setShowFilters(true);
            }

            const sortKey = params.get('sort') as keyof Meet | null;
            const sortDir = params.get('dir');
            if (sortKey && VALID_SORT_KEYS.has(sortKey)) {
                setSortConfig({
                    key: sortKey,
                    direction: sortDir === 'asc' ? 'asc' : 'desc'
                });
            } else if (sortDir === 'asc' || sortDir === 'desc') {
                setSortConfig({ key: 'date', direction: sortDir });
            }

            const parsedPage = Number(params.get('page'));
            if (Number.isInteger(parsedPage) && parsedPage >= 1) {
                setCurrentPage(parsedPage);
            }

            const parsedLimit = Number(params.get('limit'));
            if (VALID_PAGE_SIZES.has(parsedLimit)) {
                setItemsPerPage(parsedLimit);
            }
        } else if (savedState) {
            if (savedState.filters && typeof savedState.filters === 'object') {
                setFilters(reconcileGeography(meets, {
                    ...DEFAULT_FILTERS,
                    ...savedState.filters,
                    selectedSources: Array.isArray(savedState.filters.selectedSources) ? savedState.filters.selectedSources : [],
                    selectedYears: Array.isArray(savedState.filters.selectedYears) ? savedState.filters.selectedYears : [],
                    selectedWSO: Array.isArray(savedState.filters.selectedWSO) ? savedState.filters.selectedWSO : [],
                    selectedStates: Array.isArray(savedState.filters.selectedStates) ? savedState.filters.selectedStates : [],
                    selectedCountries: Array.isArray(savedState.filters.selectedCountries) ? savedState.filters.selectedCountries : [],
                    selectedLevels: Array.isArray(savedState.filters.selectedLevels) ? savedState.filters.selectedLevels : []
                }, true));
            }
            if (typeof savedState.showFilters === 'boolean') {
                setShowFilters(savedState.showFilters);
            }
            if (
                savedState.sortConfig &&
                typeof savedState.sortConfig === 'object' &&
                VALID_SORT_KEYS.has(savedState.sortConfig.key)
            ) {
                setSortConfig({
                    key: savedState.sortConfig.key,
                    direction: savedState.sortConfig.direction === 'asc' ? 'asc' : 'desc'
                });
            }
            if (Number.isInteger(savedState.currentPage) && savedState.currentPage >= 1) {
                setCurrentPage(savedState.currentPage);
            }
            if (VALID_PAGE_SIZES.has(savedState.itemsPerPage)) {
                setItemsPerPage(savedState.itemsPerPage);
            }
        }

        setHasHydrated(true);
    }, []);

    // Persist state to localStorage and sync non-default values to URL query params
    useEffect(() => {
        if (!hasHydrated || typeof window === 'undefined') return;

        try {
            window.localStorage.setItem(
                ARCHIVE_STORAGE_KEY,
                JSON.stringify({
                    filters,
                    showFilters,
                    sortConfig,
                    currentPage,
                    itemsPerPage,
                    visibleColumns
                })
            );
        } catch {
            // Ignore storage write errors
        }

        const params = new URLSearchParams(window.location.search);
        ARCHIVE_URL_KEYS.forEach(key => params.delete(key));

        if (filters.searchTerm.trim()) params.set('q', filters.searchTerm.trim());
        if (filters.selectedSources.length > 0) params.set('sources', filters.selectedSources.join(','));
        if (filters.selectedYears.length > 0) params.set('years', filters.selectedYears.join(','));
        for (const key of extraKeys) {
            for (const value of filters.metadata[key] || []) params.append(key, value);
        }
        for (const value of filters.selectedWSO) params.append('organization', value);
        if (filters.selectedStates.length > 0) params.set('states', filters.selectedStates.join(','));
        if (filters.selectedCountries.length > 0) params.set('countries', filters.selectedCountries.join(','));
        if (filters.selectedLevels.length > 0) params.set('levels', filters.selectedLevels.join(','));
        if (filters.startDate) params.set('start', filters.startDate);
        if (filters.endDate) params.set('end', filters.endDate);
        if (sortConfig.key !== 'date') params.set('sort', String(sortConfig.key));
        if (sortConfig.direction !== 'desc') params.set('dir', sortConfig.direction);
        if (currentPage > 1) params.set('page', String(currentPage));
        if (itemsPerPage !== 50) params.set('limit', String(itemsPerPage));
        if (showFilters) params.set('filters', '1');

        const queryString = params.toString();
        const nextUrl = `${window.location.pathname}${queryString ? `?${queryString}` : ''}${window.location.hash}`;
        const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
        if (nextUrl !== currentUrl) {
            window.history.replaceState(null, '', nextUrl);
        }
    }, [hasHydrated, filters, showFilters, sortConfig, currentPage, itemsPerPage, visibleColumns]);

    // Extract filter options when meets data changes
    useEffect(() => {
        if (!meets.length) return;

        // Extract State / Provincial Organization Options
        const wsos = Array.from(new Set(
            meets
                .filter(m => m.federation === 'USAW' || m.federation === 'OWLCMS')
                .map(m => m.wso)
                .filter(Boolean) as string[]
        )).sort();
        setWsoOptions(wsos);

        // Extract Country Options
        const countries = Array.from(new Set(
            meets.flatMap(m => m.country ? [archiveCountry(m.country)] : [])
        )).sort();
        setCountryOptions(countries);
    }, [meets]);

    // Handlers
    const handleFilterChange = (key: keyof FilterState, value: any) => {
        setFilters(prev => {
            const newState = { ...prev, [key]: value };
            // Interaction logic
            if (key === 'selectedSources') {
                if (value.length === 1 && value.includes('IWF')) {
                    newState.selectedWSO = [];
                }
            }
            return key === 'selectedCountries' || key === 'selectedSources' || key === 'selectedStates'
                ? reconcileGeography(meets, newState)
                : newState;
        });
        setCurrentPage(1); // Reset page on filter change
    };

    const clearFilters = () => {
        setFilters(DEFAULT_FILTERS);
        setCurrentPage(1);
    };

    // Filter Logic
    const filteredMeets = useMemo(() => {
        const citySelection = new Set(filters.metadata.city);
        return meets.filter(meet => {
            if (citySelection.size && !citySelection.has(cityKey(meet))) return false;
            // 1. Search Term
            if (filters.searchTerm) {
                const term = filters.searchTerm.toLowerCase();
                const fields = [meet.name, meet.location, meet.wso, meet.state, meet.country, ...extraKeys.map(key => meet[key])];
                if (!fields.some(value => value?.toLowerCase().includes(term))) {
                    return false;
                }
            }

            // 2. Date Range
            if (filters.startDate) {
                const meetDate = new Date(meet.date).getTime();
                const startDate = new Date(filters.startDate).getTime();
                if (meetDate < startDate) return false;
            }
            if (filters.endDate) {
                const meetDate = new Date(meet.date).getTime();
                const endDate = new Date(filters.endDate).getTime();
                if (meetDate > endDate) return false;
            }

            // 3. Source (Federation)
            if (filters.selectedSources.length > 0) {
                if (!filters.selectedSources.includes(meet.federation)) return false;
            }

            // 3. Year
            if (filters.selectedYears.length > 0) {
                const meetYear = new Date(meet.date).getFullYear();
                if (!filters.selectedYears.includes(meetYear)) return false;
            }

            for (const key of extraKeys) {
                if (key === 'city') continue;
                const values = filters.metadata[key];
                if (values?.length && !values.includes(meet[key] || '')) return false;
            }

            // 4. State / Provincial Organization
            if (filters.selectedWSO.length > 0) {
                if (!meet.wso || !filters.selectedWSO.includes(meet.wso)) return false;
            }

            // 5. State / Province
            if (filters.selectedStates.length > 0) {
                if (!meet.state || !filters.selectedStates.includes(meet.state)) return false;
            }

            // 6. Country
            if (filters.selectedCountries.length > 0) {
                if (!meet.country || !filters.selectedCountries.includes(archiveCountry(meet.country))) return false;
            }

            // 7. Level
            if (filters.selectedLevels.length > 0) {
                if (!meet.level || !filters.selectedLevels.includes(meet.level)) return false;
            }

            return true;
        });
    }, [meets, filters]);

    // Sort Handler
    const handleSort = (key: keyof Meet) => {
        let direction: 'asc' | 'desc' = 'asc';
        if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') {
            direction = 'desc';
        }
        setSortConfig({ key, direction });
    };

    // Sort Logic Application
    const sortedFilteredMeets = useMemo(() => {
        let sortableItems = [...filteredMeets];
        sortableItems.sort((a, b) => {
            const aValue = a[sortConfig.key];
            const bValue = b[sortConfig.key];

            // Special handling for date sorting
            if (sortConfig.key === 'date') {
                const dateA = new Date(a.date).getTime();
                const dateB = new Date(b.date).getTime();
                return sortConfig.direction === 'asc' ? dateA - dateB : dateB - dateA;
            }

            if (aValue === undefined && bValue === undefined) return 0;
            if (aValue === undefined) return 1;
            if (bValue === undefined) return -1;

            if (aValue < bValue) return sortConfig.direction === 'asc' ? -1 : 1;
            if (aValue > bValue) return sortConfig.direction === 'asc' ? 1 : -1;
            return 0;
        });
        return sortableItems;
    }, [filteredMeets, sortConfig]);

    // Pagination
    const totalPages = Math.ceil(filteredMeets.length / itemsPerPage);
    const paginatedMeets = useMemo(() => {
        const start = (currentPage - 1) * itemsPerPage;
        return sortedFilteredMeets.slice(start, start + itemsPerPage);
    }, [sortedFilteredMeets, currentPage, itemsPerPage]);

    // Derived Lists for Dropdowns
    const yearOptions = useMemo(() => {
        const currentYear = new Date().getFullYear();
        const years = [];
        for (let y = currentYear; y >= 1998; y--) {
            years.push(y);
        }
        return years;
    }, []);

    // Helper for Sort Icon
    const getSortIcon = (columnName: keyof Meet) => {
        if (sortConfig.key !== columnName) {
            return <span className="ml-1 text-gray-400 opacity-0 group-hover:opacity-100 transition-opacity">↕</span>;
        }
        return sortConfig.direction === 'asc' ? (
            <span className="ml-1 text-accent-primary">↑</span>
        ) : (
            <span className="ml-1 text-accent-primary">↓</span>
        );
    };

    const metadataFilter = (key: Exclude<typeof extraKeys[number], 'city'>) => {
        const { label } = extraColumns.find(column => column.key === key)!;
        return (
            <SearchableDropdown
                triggerClassName={filterTrigger}
                key={key}
                label={label}
                options={selectedFirst<string>(metadataOptions[key], filters.metadata[key] || [])}
                selected={filters.metadata[key] || []}
                onSelect={(values: string[]) => handleFilterChange('metadata', { ...filters.metadata, [key]: values })}
                placeholder={key === 'organizer' ? 'All Organizers' : 'All Federations'}
                getValue={(value: string) => value}
                getLabel={(value: string) => value}
            />
        );
    };

    const activeFilters = [
        ['Search', filters.searchTerm],
        ['Source', filters.selectedSources.join(', ')],
        ['Competition Level', filters.selectedLevels.join(', ')],
        ['Year', [...filters.selectedYears].sort((a, b) => b - a).join(', ')],
        ['Start Date', filters.startDate],
        ['End Date', filters.endDate],
        ['Country', filters.selectedCountries.join(', ')],
        ['State / Province', filters.selectedStates.join(', ')],
        ...extraColumns.map(({ key, label }) => [
            label, key === 'city' ? selectedCities.map(cityLabel).join(' ? ') : filters.metadata[key]?.join(', ')
        ]),
        ['State / Provincial Organization', filters.selectedWSO.join(', ')]
    ];

    return (
        <div className="space-y-6">
            <div className={`card-primary transition-opacity duration-200 ${loading ? 'pointer-events-none opacity-60' : ''}`}>
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex min-w-0 items-start space-x-4">
                        <div className="bg-gray-700 rounded-2xl p-3 flex items-center justify-center">
                            <Archive className="h-7 w-7 text-accent-primary" />
                        </div>
                        <div className="min-w-0">
                            <h1 className="text-3xl font-bold text-app-primary">Results Archive</h1>
                            <p className="text-sm text-app-secondary mt-1">
                                Explore national and international meets filtered by federation, year, location, and more.
                            </p>
                            <div className="mt-3 flex flex-wrap gap-2 text-[10px]">
                                <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-app-tertiary text-app-secondary">
                                    {filteredMeets.length.toLocaleString()} meets
                                </span>

                                {activeFilters.map(([label, value]) => value && (
                                    <span key={label} className="inline-flex max-w-full break-words px-2.5 py-1 rounded-full bg-app-tertiary text-app-secondary">
                                        {label}: {value}
                                    </span>
                                ))}

                                <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-app-tertiary text-app-secondary">
                                    Sorted by: {sortConfig.key === 'date' ? 'Date' :
                                        sortConfig.key === 'name' ? 'Name' :
                                            sortConfig.key === 'location' ? 'Location' :
                                                sortConfig.key === 'federation' ? 'Source' :
                                                    sortConfig.key === 'athleteCount' ? 'Athlete Count' :
                                                        (metadataColumns.find(c => c.key === sortConfig.key)?.label || (sortConfig.key === 'wso' ? 'State / Provincial Organization' : sortConfig.key))} ({sortConfig.direction === 'asc' ? 'Asc' : 'Desc'})
                                </span>

                                <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-app-tertiary text-app-muted">
                                    Last updated: {new Date().toLocaleDateString()}
                                </span>
                            </div>
                        </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <button
                            aria-expanded={showFilters}
                            onClick={() => setShowFilters(!showFilters)}
                            className="flex items-center space-x-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors"
                        >
                            <Filter className="h-4 w-4" />
                            <span>{showFilters ? 'Hide Filters' : 'Show Filters'}</span>
                        </button>

                        <div className="relative">
                            <button
                                onClick={() => setShowColumnVisibility(!showColumnVisibility)}
                                className="flex items-center space-x-2 bg-purple-600 hover:bg-purple-700 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors"
                            >
                                <ChevronDown className="h-4 w-4" />
                                <span>Columns</span>
                            </button>

                            {showColumnVisibility && (
                                <div className="absolute right-0 mt-2 w-56 bg-gray-800 border border-gray-700 rounded-lg shadow-lg z-20 max-h-96 overflow-y-auto">
                                    <div className="p-3">
                                        <div className="flex items-center justify-between mb-2">
                                            <span className="text-xs font-semibold text-gray-300">Column Visibility</span>
                                            <button
                                                onClick={() => setVisibleColumns(DEFAULT_VISIBLE_COLUMNS)}
                                                className="text-xs text-blue-400 hover:text-blue-300"
                                            >
                                                Reset Columns
                                            </button>
                                            <button
                                                onClick={() => setVisibleColumns({
                                                    ...DEFAULT_VISIBLE_COLUMNS,
                                                    international: true, continental: true, organizer: true,
                                                    city: true, country: true, link: true
                                                })}
                                                className="text-xs text-blue-400 hover:text-blue-300"
                                            >
                                                Show All
                                            </button>
                                        </div>
                                        {[
                                            { key: 'date', label: 'Date' },
                                            { key: 'name', label: 'Meet Name' },
                                            { key: 'location', label: 'Location' },
                                            { key: 'federation', label: 'Source' },
                                            ...metadataColumns,
                                            { key: 'state', label: 'State / Province' },
                                            { key: 'wso', label: 'State / Provincial Organization' },
                                            { key: 'level', label: 'Competition Level' },
                                            { key: 'athleteCount', label: 'Athletes' },
                                            { key: 'link', label: 'Ext. Link' },
                                        ].map(({ key, label }) => (
                                            <label key={key} className="flex items-center space-x-2 py-1.5 hover:bg-gray-700/50 px-2 rounded cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={visibleColumns[key as keyof typeof visibleColumns]}
                                                    onChange={(e) => setVisibleColumns(prev => ({ ...prev, [key]: e.target.checked }))}
                                                    className="rounded border-gray-600 bg-gray-700 text-blue-600 focus:ring-blue-500 focus:ring-offset-gray-800"
                                                />
                                                <span className="text-xs text-gray-300">{label}</span>
                                            </label>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {showColumnVisibility && (
                                <div className="fixed inset-0 z-10" onClick={() => setShowColumnVisibility(false)} />
                            )}
                        </div>
                    </div>
                </div>

                {showFilters && (
                    <div className="mt-2 border-t border-app-primary">
                        <div className="grid xl:grid-cols-2 xl:gap-x-4">
                            <FilterGroup title="Competition">
                                {/* Search */}
                                <div>
                                    <label htmlFor="archive-search" className="block text-sm font-medium text-app-tertiary mb-1">
                                        Search Meets
                                    </label>
                                    <div className="relative">
                                        <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-4 h-4 text-app-tertiary" />
                                        <input
                                            type="text"
                                            id="archive-search"
                                            placeholder="Search meets..."
                                            value={filters.searchTerm}
                                            onChange={(e) => handleFilterChange('searchTerm', e.target.value)}
                                            className={filterControl + ' pl-8 pr-2 placeholder:text-app-tertiary'}
                                        />
                                    </div>
                                </div>
                                {/* Source */}
                                <div>
                                    <SearchableDropdown
                                        triggerClassName={filterTrigger}
                                        label="Source"
                                        options={selectedFirst(['USAW', 'IWF', 'OWLCMS'], filters.selectedSources)}
                                        selected={filters.selectedSources}
                                        onSelect={(s: string[]) => handleFilterChange('selectedSources', s)}
                                        placeholder="All Sources"
                                        getValue={(opt: string) => opt}
                                        getLabel={(opt: string) => opt}
                                        disableSearch={true}
                                    />
                                </div>
                                {/* Level */}
                                <div>
                                    <SearchableDropdown
                                        triggerClassName={filterTrigger}
                                        label="Competition Level"
                                        options={selectedFirst(['Local', 'State/Provincial', 'Provincial', 'Regional', 'National', 'Continental', 'International'], filters.selectedLevels)}
                                        selected={filters.selectedLevels}
                                        onSelect={(s: string[]) => handleFilterChange('selectedLevels', s)}
                                        placeholder="All Levels"
                                        getValue={(opt: string) => opt}
                                        getLabel={(opt: string) => opt}
                                        disableSearch={true}
                                    />
                                </div>
                            </FilterGroup>
                            <FilterGroup title="Date">
                                <div className="relative">
                                    <label className="block text-sm font-medium text-app-tertiary mb-1">
                                        Year
                                    </label>
                                    <button
                                        type="button"
                                        aria-expanded={showYearDropdown}
                                        onClick={() => setShowYearDropdown((prev) => !prev)}
                                        className={filterTrigger}
                                    >
                                        <span className="truncate">
                                            {filters.selectedYears.length > 0
                                                ? `${filters.selectedYears.length} selected`
                                                : "All Years"}
                                        </span>
                                        <span className="ml-2 text-xs text-app-tertiary flex-shrink-0">
                                            {showYearDropdown ? <ChevronDown className="h-4 w-4 rotate-180 transition-transform" /> : <ChevronDown className="h-4 w-4 transition-transform" />}
                                        </span>
                                    </button>

                                    {showYearDropdown && (
                                        <>
                                            <div className="fixed inset-0 z-10" onClick={() => setShowYearDropdown(false)} />
                                            <div className="absolute z-20 mt-1 w-full max-h-64 overflow-y-auto bg-app-surface border border-app-primary rounded-xl shadow-lg p-2">
                                                <div className="flex justify-between items-center mb-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            const allYears = yearOptions;
                                                            handleFilterChange('selectedYears', allYears);
                                                        }}
                                                        className="px-2 py-1 bg-app-tertiary rounded hover:bg-app-hover text-xs text-app-secondary"
                                                    >
                                                        Select All
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleFilterChange('selectedYears', [])}
                                                        className="px-2 py-1 bg-app-tertiary rounded hover:bg-app-hover text-xs text-app-secondary"
                                                    >
                                                        Clear
                                                    </button>
                                                </div>
                                                <div className="grid grid-cols-3 gap-1">
                                                    {selectedFirst(yearOptions, filters.selectedYears).map((year) => {
                                                        const checked = filters.selectedYears.includes(year);
                                                        return (
                                                            <label
                                                                key={year}
                                                                className="flex items-center space-x-2 text-sm p-1 rounded transition-colors text-app-secondary cursor-pointer hover:bg-app-hover"
                                                            >
                                                                <input
                                                                    type="checkbox"
                                                                    checked={checked}
                                                                    onChange={(e) => {
                                                                        const newSelected = e.target.checked
                                                                            ? [...filters.selectedYears, year]
                                                                            : filters.selectedYears.filter(y => y !== year);
                                                                        handleFilterChange('selectedYears', newSelected);
                                                                    }}
                                                                    className="accent-blue-500"
                                                                />
                                                                <span>{year}</span>
                                                            </label>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        </>
                                    )}
                                </div>

                                {(['startDate', 'endDate'] as const).map(key => (
                                    <label key={key} className="block">
                                        <span className="block font-medium text-app-tertiary mb-1">
                                            {key === 'startDate' ? 'Start Date' : 'End Date'}
                                        </span>
                                        <input
                                            type="date"
                                            value={filters[key]}
                                            onChange={e => handleFilterChange(key, e.target.value)}
                                            className={filterControl + ' px-2'}
                                        />
                                    </label>
                                ))}
                            </FilterGroup>
                        </div>
                        <FilterGroup title="Host Location" gridClass="max-md:[&>*:last-child]:col-span-full">
                            {/* Country */}
                            <div>
                                <SearchableDropdown
                                    triggerClassName={filterTrigger}
                                    label="Country"
                                    options={selectedFirst(countryOptions, filters.selectedCountries)}
                                    selected={filters.selectedCountries}
                                    onSelect={(s: string[]) => handleFilterChange('selectedCountries', s)}
                                    placeholder="All Countries"
                                    getValue={(opt: string) => opt}
                                    getLabel={(opt: string) => opt}
                                />
                            </div>
                            {/* State */}
                            <div>
                                <SearchableDropdown
                                    triggerClassName={filterTrigger}
                                    label="State / Province"
                                    options={selectedFirst(stateOptions, filters.selectedStates)}
                                    selected={filters.selectedStates}
                                    onSelect={(s: string[]) => handleFilterChange('selectedStates', s)}
                                    placeholder="All States & Provinces"
                                    disabled={stateOptions.length === 0}
                                    getValue={(opt: string) => opt}
                                    getLabel={(opt: string) => opt}
                                />
                            </div>
                            <SearchableDropdown
                                triggerClassName={filterTrigger}
                                label="City"
                                options={selectedFirst(visibleCities, selectedCities)}
                                selected={selectedCities}
                                onSelect={city => handleFilterChange('metadata', { ...filters.metadata, city })}
                                placeholder="All Cities"
                                disabled={!visibleCities.length}
                                getValue={key => key}
                                getLabel={cityLabel}
                                renderOption={key => <span className="block whitespace-normal break-words">{cityLabel(key)}</span>}
                            />
                        </FilterGroup>
                        <FilterGroup title="Federations &amp; Organizations" gridClass="max-md:[&>*:last-child]:col-span-full xl:grid-cols-5">
                            {metadataFilter('international')}
                            {metadataFilter('continental')}
                            {metadataFilter('national')}
                            <div>
                                <SearchableDropdown
                                    triggerClassName={filterTrigger}
                                    label="State / Provincial Organization"
                                    options={selectedFirst(wsoOptions, filters.selectedWSO)}
                                    selected={filters.selectedWSO}
                                    onSelect={(s: string[]) => handleFilterChange('selectedWSO', s)}
                                    placeholder="All Organizations"
                                    disabled={filters.selectedSources.length === 1 && filters.selectedSources[0] === 'IWF'}
                                    getValue={(opt: string) => opt}
                                    getLabel={(opt: string) => opt}
                                />
                            </div>
                            {metadataFilter('organizer')}
                        </FilterGroup>
                        <div className="flex justify-end pt-1.5">
                            <button
                                onClick={clearFilters}
                                className="text-sm text-app-secondary hover:text-accent-primary flex items-center gap-1 transition-colors"
                            >
                                <X className="w-3 h-3" />
                                Clear Filters
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {/* Results Table - Strictly Aligned with Rankings */}
            <div className="card-results results-table mb-8">
                <div className="p-6">
                    {loading ? (
                        <div className="flex flex-col items-center justify-center py-20">
                            <Loader2 className="h-8 w-8 animate-spin text-accent-primary mb-4" />
                            <p className="text-sm text-app-tertiary">Loading archive data...</p>
                        </div>
                    ) : filteredMeets.length > 0 ? (
                        <div className="overflow-x-auto">
                            <table className="w-full text-left">
                                <thead className="bg-gray-300 dark:!bg-gray-700 dark:!text-gray-200">
                                    <tr>
                                        {visibleColumns.date && (
                                            <th className="px-2 py-1 text-left text-xs font-medium text-gray-900 dark:text-gray-200 uppercase tracking-wider cursor-pointer hover:bg-app-surface transition-colors select-none group whitespace-normal" onClick={() => handleSort('date')}>
                                                Date {getSortIcon('date')}
                                            </th>
                                        )}
                                        {visibleColumns.name && (
                                            <th className="px-2 py-1 text-left text-xs font-medium text-gray-900 dark:text-gray-200 uppercase tracking-wider cursor-pointer hover:bg-app-surface transition-colors select-none group whitespace-normal" onClick={() => handleSort('name')}>
                                                Meet Name {getSortIcon('name')}
                                            </th>
                                        )}
                                        {visibleColumns.location && (
                                            <th className="px-2 py-1 text-left text-xs font-medium text-gray-900 dark:text-gray-200 uppercase tracking-wider cursor-pointer hover:bg-app-surface transition-colors select-none group whitespace-normal" onClick={() => handleSort('location')}>
                                                Location {getSortIcon('location')}
                                            </th>
                                        )}
                                        {visibleColumns.federation && (
                                            <th className="px-2 py-1 text-left text-xs font-medium text-gray-900 dark:text-gray-200 uppercase tracking-wider cursor-pointer hover:bg-app-surface transition-colors select-none group whitespace-normal" onClick={() => handleSort('federation')}>
                                                SOURCE {getSortIcon('federation')}
                                            </th>
                                        )}
                                        {/* State - Hidden if IWF selected AND no USAW */}
                                        {visibleColumns.state && !(filters.selectedSources.length === 1 && filters.selectedSources[0] === 'IWF') && (
                                            <th className="px-2 py-1 text-left text-xs font-medium text-gray-900 dark:text-gray-200 uppercase tracking-wider cursor-pointer hover:bg-app-surface transition-colors select-none group whitespace-normal" onClick={() => handleSort('state')}>
                                                State / Province {getSortIcon('state')}
                                            </th>
                                        )}
                                        {/* Regional organization - Hidden if IWF selected AND no USAW */}
                                        {visibleColumns.wso && !(filters.selectedSources.length === 1 && filters.selectedSources[0] === 'IWF') && (
                                            <th className="px-2 py-1 text-left text-xs font-medium text-gray-900 dark:text-gray-200 uppercase tracking-wider cursor-pointer hover:bg-app-surface transition-colors select-none group whitespace-normal" onClick={() => handleSort('wso')}>
                                                State / Provincial Organization {getSortIcon('wso')}
                                            </th>
                                        )}
                                        {metadataColumns.map(({ key, label }) => visibleColumns[key] && (
                                            <th key={key} className="px-2 py-1 text-left text-xs font-medium uppercase tracking-wider cursor-pointer whitespace-normal" onClick={() => handleSort(key)}>
                                                {label} {getSortIcon(key)}
                                            </th>
                                        ))}
                                        {visibleColumns.level && (
                                            <th className="px-2 py-1 text-left text-xs font-medium text-gray-900 dark:text-gray-200 uppercase tracking-wider cursor-pointer hover:bg-app-surface transition-colors select-none group whitespace-normal" onClick={() => handleSort('level')}>
                                                Competition Level {getSortIcon('level')}
                                            </th>
                                        )}
                                        {visibleColumns.athleteCount && (
                                            <th className="px-2 py-1 text-left text-xs font-medium text-gray-900 dark:text-gray-200 uppercase tracking-wider cursor-pointer hover:bg-app-surface transition-colors select-none group whitespace-normal" onClick={() => handleSort('athleteCount')}>
                                                Athletes {getSortIcon('athleteCount')}
                                            </th>
                                        )}
                                        {visibleColumns.link && (
                                            <th className="px-2 py-1 text-right text-xs font-medium text-gray-900 dark:text-gray-200 uppercase tracking-wider whitespace-normal">
                                                Ext. Link
                                            </th>
                                        )}
                                    </tr>
                                </thead>
                                <tbody className="text-sm">
                                    {paginatedMeets.map((meet) => {
                                        const destinationUrl = meet.federation === 'USAW'
                                            ? `/meet/${meet.datasetId}`
                                            : meet.federation === 'OWLCMS'
                                                ? `/meet/owlcms/${meet.datasetId}`
                                                : `/meet/iwf/${meet.datasetId}`;

                                        return (
                                            <tr
                                                key={meet.id}
                                                className="border-t first:border-t-0 dark:even:bg-gray-600/15 even:bg-gray-400/10 hover:bg-app-hover transition-colors"
                                                style={{ borderTopColor: 'var(--border-secondary)' }}
                                            >
                                                {visibleColumns.date && (
                                                    <td className="px-2 py-1 whitespace-nowrap text-xs">
                                                        {new Date(meet.date).toLocaleDateString(undefined, {
                                                            year: 'numeric',
                                                            month: 'numeric',
                                                            day: 'numeric'
                                                        })}
                                                    </td>
                                                )}
                                                {visibleColumns.name && (
                                                    <td className="px-2 py-1 font-medium text-xs leading-snug min-w-[200px] max-w-[360px]">
                                                        <Link
                                                             href={destinationUrl}
                                                            className="text-blue-400 hover:text-blue-300 hover:underline break-words"
                                                        >
                                                            {meet.name}
                                                        </Link>
                                                    </td>
                                                )}
                                                {visibleColumns.location && (
                                                    <td className="px-2 py-1 text-xs max-w-[180px] truncate" title={meet.location}>
                                                        {meet.location}
                                                    </td>
                                                )}
                                                {visibleColumns.federation && (
                                                    <td className="px-2 py-1 whitespace-nowrap">
                                                        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border uppercase tracking-wider ${
                                                            meet.federation === 'OWLCMS'
                                                                ? 'bg-amber-100 text-amber-800 border-amber-200'
                                                                : meet.federation === 'IWF'
                                                                    ? 'bg-green-100 text-green-800 border-green-200'
                                                                    : 'bg-blue-100 text-blue-800 border-blue-200'
                                                            }`}>
                                                            {meet.federation}
                                                        </span>
                                                    </td>
                                                )}
                                                {/* State - Hidden if IWF selected AND no USAW */}
                                                {visibleColumns.state && !(filters.selectedSources.length === 1 && filters.selectedSources[0] === 'IWF') && (
                                                    <td className="px-2 py-1 text-xs whitespace-nowrap">
                                                        {meet.state || (meet.federation === 'OWLCMS' ? null : '-')}
                                                    </td>
                                                )}
                                                {/* Regional organization - Hidden if IWF selected AND no USAW */}
                                                {visibleColumns.wso && !(filters.selectedSources.length === 1 && filters.selectedSources[0] === 'IWF') && (
                                                    <td className="px-2 py-1 text-xs max-w-[180px] truncate" title={meet.wso || undefined}>
                                                        {meet.wso ? (
                                                            meet.federation === 'USAW' ? (
                                                                <Link
                                                                    href={`/WSO/${meet.wso.toLowerCase().replace(/[^a-z0-9\s-]/g, '').replace(/\s+/g, '-').trim()}`}
                                                                    className="text-blue-400 hover:text-blue-300 hover:underline"
                                                                >
                                                                    {meet.wso}
                                                                </Link>
                                                            ) : (
                                                                meet.wso
                                                            )
                                                        ) : '-'}
                                                    </td>
                                                )}
                                                {metadataColumns.map(({ key }) => visibleColumns[key] && (
                                                    <td key={key} className="px-2 py-1 text-xs max-w-[180px] truncate" title={meet[key]}>
                                                        {meet[key] || '—'}
                                                    </td>
                                                ))}
                                                {visibleColumns.level && (
                                                    <td className="px-2 py-1 text-xs whitespace-nowrap">
                                                        {meet.level || '-'}
                                                    </td>
                                                )}
                                                {visibleColumns.athleteCount && (
                                                    <td className="px-2 py-1 text-xs">
                                                        {meet.athleteCount?.toLocaleString() ?? '—'}
                                                    </td>
                                                )}
                                                {visibleColumns.link && (
                                                    <td className="px-2 py-1 text-right">
                                                        {meet.url ? (
                                                            <Link
                                                                href={meet.url}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                className="inline-flex items-center justify-center text-gray-400 hover:text-blue-400 transition-colors"
                                                                title="View External Results"
                                                                aria-label={`View external results for ${meet.name}`}
                                                            >
                                                                <ExternalLink className="w-4 h-4 ml-1" />
                                                            </Link>
                                                        ) : (
                                                            <span className="text-gray-300">-</span>
                                                        )}
                                                    </td>
                                                )}
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    ) : (
                        <div className="flex flex-col items-center justify-center py-20 text-app-tertiary">
                            <Archive className="h-12 w-12 mb-4 opacity-20" />
                            <p className="font-medium">No results found</p>
                            <p className="text-sm">Try adjusting your filters</p>
                        </div>
                    )}

                    {/* Pagination Controls */}
                    <div className="flex flex-col sm:flex-row justify-between items-center gap-4 mt-4 pt-4 border-t border-app-primary">
                        {/* Items Per Page Selector */}
                        <div className="flex items-center gap-2 text-sm text-app-secondary">
                            <span>Show:</span>
                            <select
                                value={itemsPerPage}
                                onChange={(e) => {
                                    setItemsPerPage(Number(e.target.value));
                                    setCurrentPage(1); // Reset to page 1
                                }}
                                className="bg-app-tertiary border border-app-primary rounded px-2 py-1 focus:outline-none focus:ring-2 focus:ring-accent-primary"
                            >
                                <option value={10}>10</option>
                                <option value={20}>20</option>
                                <option value={50}>50</option>
                                <option value={100}>100</option>
                            </select>
                            <span>per page</span>
                        </div>

                        {/* Page Navigation */}
                        {totalPages > 1 && (
                            <div className="flex items-center gap-2">
                                <button
                                    onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                                    disabled={currentPage === 1}
                                    className="p-2 rounded hover:bg-app-hover disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                                    aria-label="Previous Page"
                                >
                                    <ChevronLeft className="w-4 h-4" />
                                </button>
                                <span className="text-sm font-medium text-app-secondary">
                                    Page {currentPage} of {totalPages}
                                </span>
                                <button
                                    onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                                    disabled={currentPage === totalPages}
                                    className="p-2 rounded hover:bg-app-hover disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                                    aria-label="Next Page"
                                >
                                    <ChevronRight className="w-4 h-4" />
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
