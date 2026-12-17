"use client";

import React, { useState, useEffect } from 'react';
import {
  Pencil,
  X,
  Loader2,
  CheckCircle2,
  Plus,
  Trash2,
  EyeOff,
  RotateCcw,
} from 'lucide-react';

export interface ManualFormerNameEntry {
  name: string;
  start_year: number | null;
  end_year: number | null;
  kind: 'former' | 'federation_name';
}

export interface AthleteNameOverridesData {
  canonical_display_name: string | null;
  suppressed_names: string[];
  manual_former_names: ManualFormerNameEntry[];
}

interface AthleteNameOverridesModalProps {
  open: boolean;
  onClose: () => void;
  source: 'usaw' | 'iwf' | 'owlcms';
  entityId: string | number;
  currentDisplayName: string;
  knownHistoricalNames?: string[];
  initialOverrides?: Partial<AthleteNameOverridesData> | null;
  defaultReason?: string;
  suggestedFormerName?: string;
  reviewId?: string | null;
  ticketId?: string | null;
  onSaved?: (result: any) => void;
}

interface ManualFormerDraft {
  name: string;
  start_year: string;
  end_year: string;
  kind: 'former' | 'federation_name';
}

export function AthleteNameOverridesModal({
  open,
  onClose,
  source,
  entityId,
  currentDisplayName,
  knownHistoricalNames = [],
  initialOverrides = null,
  defaultReason = 'Inline admin name override',
  suggestedFormerName = '',
  reviewId = null,
  ticketId = null,
  onSaved,
}: AthleteNameOverridesModalProps) {
  const [loadingInitial, setLoadingInitial] = useState(false);
  const [canonicalName, setCanonicalName] = useState('');
  const [suppressedNames, setSuppressedNames] = useState<string[]>([]);
  const [customSuppressInput, setCustomSuppressInput] = useState('');
  const [manualFormers, setManualFormers] = useState<ManualFormerDraft[]>([]);
  const [reason, setReason] = useState(defaultReason);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    setError(null);
    setSuccessMsg(null);
    setCustomSuppressInput('');
    setReason(defaultReason);

    const seedFrom = (ov?: Partial<AthleteNameOverridesData> | null) => {
      setCanonicalName(ov?.canonical_display_name ?? currentDisplayName ?? '');
      setSuppressedNames(Array.isArray(ov?.suppressed_names) ? ov.suppressed_names : []);
      const existingManual: ManualFormerDraft[] = Array.isArray(ov?.manual_former_names)
        ? ov.manual_former_names.map((m) => ({
            name: m.name || '',
            start_year: m.start_year != null ? String(m.start_year) : '',
            end_year: m.end_year != null ? String(m.end_year) : '',
            kind: m.kind === 'federation_name' ? 'federation_name' : 'former',
          }))
        : [];
      if (
        suggestedFormerName.trim() &&
        !existingManual.some(
          (m) => m.name.trim().toLowerCase() === suggestedFormerName.trim().toLowerCase()
        )
      ) {
        existingManual.push({
          name: suggestedFormerName.trim(),
          start_year: '',
          end_year: '',
          kind: 'former',
        });
      }
      setManualFormers(existingManual);
    };

    seedFrom(initialOverrides);

    const fetchLive = async () => {
      setLoadingInitial(true);
      try {
        const res = await fetch(
          `/api/admin/athletes/update-name?source=${encodeURIComponent(source)}&entityId=${encodeURIComponent(String(entityId))}`,
          { cache: 'no-store' }
        );
        const data = await res.json().catch(() => ({}));
        if (!cancelled && res.ok && data?.success && data?.overrides) {
          seedFrom(data.overrides);
        }
      } catch {
        // Keep seeded initialOverrides
      } finally {
        if (!cancelled) setLoadingInitial(false);
      }
    };

    fetchLive();
    return () => {
      cancelled = true;
    };
  }, [open, source, entityId, currentDisplayName, defaultReason, suggestedFormerName, initialOverrides]);

  if (!open) return null;

  const normalizeKey = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

  const toggleSuppressed = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const key = normalizeKey(trimmed);
    setSuppressedNames((prev) => {
      const exists = prev.some((s) => normalizeKey(s) === key);
      if (exists) {
        return prev.filter((s) => normalizeKey(s) !== key);
      }
      return [...prev, trimmed];
    });
  };

  const handleAddCustomSuppress = () => {
    const trimmed = customSuppressInput.trim();
    if (!trimmed) return;
    const key = normalizeKey(trimmed);
    if (!suppressedNames.some((s) => normalizeKey(s) === key)) {
      setSuppressedNames((prev) => [...prev, trimmed]);
    }
    setCustomSuppressInput('');
  };

  const handleAddManualFormer = () => {
    setManualFormers((prev) => [
      ...prev,
      { name: '', start_year: '', end_year: '', kind: 'former' },
    ]);
  };

  const handleUpdateManualFormer = (
    idx: number,
    patch: Partial<ManualFormerDraft>
  ) => {
    setManualFormers((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, ...patch } : row))
    );
  };

  const handleRemoveManualFormer = (idx: number) => {
    setManualFormers((prev) => prev.filter((_, i) => i !== idx));
  };

  const suppressedKeySet = new Set(suppressedNames.map((s) => normalizeKey(s)));
  const manualKeySet = new Set(
    manualFormers.map((m) => normalizeKey(m.name)).filter(Boolean)
  );
  const visibleHistoricalNames = Array.from(
    new Map(
      knownHistoricalNames
        .map((n) => n.trim())
        .filter(
          (n) =>
            n &&
            !suppressedKeySet.has(normalizeKey(n)) &&
            !manualKeySet.has(normalizeKey(n))
        )
        .map((n) => [normalizeKey(n), n])
    ).values()
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!reason.trim()) {
      setError('Provide a short audit reason before saving.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const payloadManualFormers = manualFormers
        .filter((m) => m.name.trim() !== '')
        .map((m) => ({
          name: m.name.trim(),
          start_year: m.start_year.trim() ? Number(m.start_year.trim()) : null,
          end_year: m.end_year.trim() ? Number(m.end_year.trim()) : null,
          kind: m.kind,
        }));

      const res = await fetch('/api/admin/athletes/update-name', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source,
          entityId: String(entityId),
          canonicalDisplayName: canonicalName.trim() || null,
          suppressedNames,
          manualFormerNames: payloadManualFormers,
          reason: reason.trim(),
          reviewId,
          ticketId,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || `Failed to save name overrides (HTTP ${res.status})`);
      }

      setSuccessMsg(
        data.message || 'Saved athlete name overrides and queued shard rebuild.'
      );
      onSaved?.(data.result ?? data);
    } catch (err: any) {
      setError(err?.message || 'Failed to save athlete name overrides.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      onClick={() => !submitting && onClose()}
    >
      <div
        className="card-primary border border-app-primary rounded-2xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-5 space-y-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-app-primary">
          <h3 className="text-sm font-bold text-app-primary flex items-center gap-2">
            <Pencil className="w-4 h-4 text-accent-primary" />
            <span>
              Edit Athlete Name &amp; Former Names ({source.toUpperCase()} #{entityId})
            </span>
          </h3>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="text-app-tertiary dark:text-app-muted hover:text-app-primary cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {loadingInitial ? (
          <div className="flex items-center gap-2 py-8 justify-center text-xs text-app-tertiary dark:text-app-muted">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading saved name overrides...</span>
          </div>
        ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* 1. Canonical Display Name */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-semibold text-app-secondary">
                Canonical Display Name
              </label>
              {canonicalName && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setCanonicalName('')}
                  className="text-[11px] text-app-tertiary dark:text-app-muted hover:text-app-primary cursor-pointer"
                >
                  Clear override
                </button>
              )}
            </div>
            <input
              type="text"
              value={canonicalName}
              disabled={submitting}
              onChange={(e) => setCanonicalName(e.target.value)}
              placeholder="Leave blank to use default source name"
              className="w-full px-3 py-2 rounded-xl bg-app-secondary border border-app-primary text-sm text-app-primary focus:outline-none focus:border-[color:var(--border-focus)] disabled:opacity-50"
            />
          </div>

          {/* 2. Suppressed Names */}
          <div className="space-y-2.5 p-3 rounded-xl bg-app-secondary border border-app-primary">
            <div>
              <div className="text-xs font-semibold text-app-secondary flex items-center gap-1.5">
                <EyeOff className="w-3.5 h-3.5 text-amber-800 dark:text-amber-400" />
                <span>Hide Unwanted Spellings</span>
              </div>
              <p className="text-[11px] text-app-tertiary dark:text-app-muted mt-0.5">
                Hide misspelled or duplicate spellings from &ldquo;Formerly / Also competed as&rdquo;.
              </p>
            </div>

            {visibleHistoricalNames.length > 0 && (
              <div className="space-y-1">
                <div className="text-[10px] uppercase tracking-wider font-semibold text-app-tertiary dark:text-app-muted">
                  Currently Visible (click to hide)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {visibleHistoricalNames.map((name) => (
                    <button
                      key={name}
                      type="button"
                      disabled={submitting}
                      onClick={() => toggleSuppressed(name)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs border transition cursor-pointer bg-app-primary border-app-primary text-app-primary hover:border-amber-400/60"
                      title="Click to hide this spelling"
                    >
                      <span>{name}</span>
                      <EyeOff className="w-3 h-3 opacity-60" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {suppressedNames.length > 0 && (
              <div className="space-y-1">
                <div className="text-[10px] uppercase tracking-wider font-semibold text-rose-800 dark:text-rose-400/90">
                  Hidden / Suppressed (click to restore)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {suppressedNames.map((name) => (
                    <button
                      key={name}
                      type="button"
                      disabled={submitting}
                      onClick={() => toggleSuppressed(name)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs border transition cursor-pointer bg-rose-500/15 border-rose-500/40 text-rose-800 dark:text-rose-300 line-through"
                      title="Click to restore visibility"
                    >
                      <span>{name}</span>
                      <RotateCcw className="w-3 h-3" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={customSuppressInput}
                disabled={submitting}
                onChange={(e) => setCustomSuppressInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCustomSuppress();
                  }
                }}
                placeholder="Add spelling to hide (e.g. Busranur DALMIZRAK)..."
                className="flex-1 px-2.5 py-1.5 rounded-lg bg-app-primary border border-app-secondary text-xs text-app-primary focus:outline-none focus:border-[color:var(--border-focus)]"
              />
              <button
                type="button"
                disabled={submitting || !customSuppressInput.trim()}
                onClick={handleAddCustomSuppress}
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-app-primary border border-app-secondary hover:bg-app-surface text-app-primary cursor-pointer disabled:opacity-40"
              >
                Hide
              </button>
            </div>
          </div>

          {/* 3. Manual Former Names */}
          <div className="space-y-2 p-3 rounded-xl bg-app-secondary border border-app-primary">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-app-secondary">
                  Manual Former / Alternate Names
                </div>
                <p className="text-[11px] text-app-tertiary dark:text-app-muted mt-0.5">
                  Add former names (e.g. NUR DALMIZRAK Busra) with optional start/end years. Leave years blank to display without a year suffix.
                </p>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={handleAddManualFormer}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/35 text-indigo-800 dark:text-indigo-300 transition cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Name</span>
              </button>
            </div>

            {manualFormers.length === 0 ? (
              <p className="text-[11px] text-app-tertiary dark:text-app-muted italic">
                No manual former names added.
              </p>
            ) : (
              <div className="space-y-2">
                {manualFormers.map((entry, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-12 gap-2 items-center p-2 rounded-lg bg-app-primary border border-app-primary"
                  >
                    <input
                      type="text"
                      value={entry.name}
                      disabled={submitting}
                      onChange={(e) =>
                        handleUpdateManualFormer(idx, { name: e.target.value })
                      }
                      placeholder="Former name (e.g. NUR DALMIZRAK Busra)"
                      className="col-span-12 sm:col-span-5 px-2.5 py-1.5 rounded-lg bg-app-secondary border border-app-primary text-xs text-app-primary focus:outline-none focus:border-[color:var(--border-focus)]"
                    />
                    <input
                      type="number"
                      min={1890}
                      max={2100}
                      value={entry.start_year}
                      disabled={submitting}
                      onChange={(e) =>
                        handleUpdateManualFormer(idx, { start_year: e.target.value })
                      }
                      placeholder="Start yr"
                      className="col-span-4 sm:col-span-2 px-2 py-1.5 rounded-lg bg-app-secondary border border-app-primary text-xs text-app-primary font-mono focus:outline-none focus:border-[color:var(--border-focus)]"
                    />
                    <input
                      type="number"
                      min={1890}
                      max={2100}
                      value={entry.end_year}
                      disabled={submitting}
                      onChange={(e) =>
                        handleUpdateManualFormer(idx, { end_year: e.target.value })
                      }
                      placeholder="End yr"
                      className="col-span-4 sm:col-span-2 px-2 py-1.5 rounded-lg bg-app-secondary border border-app-primary text-xs text-app-primary font-mono focus:outline-none focus:border-[color:var(--border-focus)]"
                    />
                    <select
                      value={entry.kind}
                      disabled={submitting}
                      onChange={(e) =>
                        handleUpdateManualFormer(idx, {
                          kind: e.target.value === 'federation_name' ? 'federation_name' : 'former',
                        })
                      }
                      className="col-span-3 sm:col-span-2 px-1.5 py-1.5 rounded-lg bg-app-secondary border border-app-primary text-[11px] text-app-primary"
                    >
                      <option value="former">Formerly competed as</option>
                      <option value="federation_name">Cross-federation name</option>
                    </select>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleRemoveManualFormer(idx)}
                      title="Remove former name"
                      className="col-span-1 flex items-center justify-center p-1.5 rounded-lg text-rose-800 dark:text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 4. Audit Reason */}
          <div className="space-y-1">
            <label className="block text-xs font-semibold text-app-secondary">
              Audit Reason <span className="text-rose-800 dark:text-rose-400">*</span>
            </label>
            <input
              type="text"
              value={reason}
              disabled={submitting}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Matches official IWF bio #13310 and maiden name #10664"
              className="w-full px-3 py-2 rounded-xl bg-app-secondary border border-app-primary text-xs text-app-primary focus:outline-none focus:border-[color:var(--border-focus)] disabled:opacity-50"
            />
          </div>

          {error && <p className="text-xs text-rose-800 dark:text-rose-400">{error}</p>}

          {successMsg && (
            <div className="flex items-center gap-2 text-xs text-emerald-800 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-app-primary">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg border border-app-primary bg-app-secondary hover:bg-app-surface text-xs text-app-secondary hover:text-app-primary transition cursor-pointer disabled:opacity-50"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={submitting || !reason.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-700 dark:bg-emerald-600 hover:bg-emerald-800 dark:hover:bg-emerald-500 text-xs font-semibold text-white transition shadow cursor-pointer disabled:opacity-50"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{submitting ? 'Saving...' : 'Save & Rebuild Shard'}</span>
            </button>
          </div>
        </form>
        )}
      </div>
    </div>
  );
}
