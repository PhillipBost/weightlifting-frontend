interface Host {
    federation: string;
    country?: string;
    state?: string;
}

interface GeographyFilters {
    selectedSources: string[];
    selectedCountries: string[];
    selectedStates: string[];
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

export function reconcileGeography<T extends GeographyFilters>(meets: Host[], filters: T): T {
    const selectedCountries = Array.from(new Set(filters.selectedCountries.map(archiveCountry)));
    const available = subdivisionOptions(meets, selectedCountries, filters.selectedSources);
    return {
        ...filters,
        selectedCountries,
        selectedStates: filters.selectedStates.filter(state => available.includes(state))
    };
}
