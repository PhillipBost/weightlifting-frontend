interface Host {
    federation: string;
    city?: string;
    country?: string;
    state?: string;
}

interface GeographyFilters {
    metadata?: { city?: string[] };
    selectedSources: string[];
    selectedCountries: string[];
    selectedStates: string[];
}

export function cityKey(host: Host) {
    if (!host.city?.trim()) return '';
    return JSON.stringify([host.city, host.state?.trim() ? host.state : '', archiveCountry(host.country || '')]);
}

export function cityLabel(key: string): string {
    if (key.startsWith('[')) {
        try {
            const parts = JSON.parse(key);
            if (Array.isArray(parts) && parts.length === 3 && parts.every(part => typeof part === 'string')) {
                return parts.filter(Boolean).join(', ');
            }
        } catch {
            // Older links contain unstructured city names.
        }
    }
    return key;
}

export function cityOptions(meets: Host[], filters: GeographyFilters) {
    const { selectedSources, selectedCountries, selectedStates } = filters;
    const options = new Map<string, string>();
    for (const meet of meets) {
        if (!meet.city?.trim()) continue;
        if (selectedSources.length && !selectedSources.includes(meet.federation)) continue;
        if (selectedCountries.length && !selectedCountries.includes(archiveCountry(meet.country || ''))) continue;
        if (selectedStates.length && !selectedStates.includes(meet.state || '')) continue;
        options.set(cityKey(meet), meet.city);
    }
    return options;
}

export function archiveCountry(country: string) {
    if (country === 'United States of America' || country === 'United States') return 'USA';
    if (country === 'CAN') return 'Canada';
    return country;
}

export function subdivisionOptions(meets: Host[], countries: string[], sources: string[]) {
    const options = new Set<string>();
    for (const meet of meets) {
        if (!meet.state?.trim()) continue;
        if (sources.length && !sources.includes(meet.federation)) continue;
        if (countries.length && (!meet.country || !countries.includes(archiveCountry(meet.country)))) continue;
        options.add(meet.state);
    }
    return Array.from(options).sort();
}

export function reconcileGeography<T extends GeographyFilters>(meets: Host[], filters: T, restoring = false): T {
    const selectedCountries = Array.from(new Set(filters.selectedCountries.map(archiveCountry)));
    const available = subdivisionOptions(meets, selectedCountries, filters.selectedSources);
    const next = {
        ...filters,
        selectedCountries,
        selectedStates: filters.selectedStates.filter(state => available.includes(state))
    };
    const cities = filters.metadata?.city;
    if (!Array.isArray(cities) || !cities.length) return next;
    const options = cityOptions(meets, next);
    const selected = new Set<string>();
    for (const value of cities) {
        if (typeof value !== 'string') continue;
        if (options.has(value)) selected.add(value);
        else if (restoring) {
            // Expand legacy city-only links within the requested geography.
            const matches = [...options].filter(([, name]) => name === value);
            if (!matches.length) selected.add(value);
            for (const [key] of matches) selected.add(key);
        }
    }
    return { ...next, metadata: { ...filters.metadata, city: [...selected] } };
}
