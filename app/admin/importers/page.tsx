"use client";

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { ArrowLeft, Shield, UploadCloud, Globe, RefreshCw, Database, GitMerge, Layers } from 'lucide-react';
import { AuthGuard } from '../../components/AuthGuard';
import { ROLES } from '../../../lib/roles';
import { OwlcmsUploader } from '../../components/owlcms/OwlcmsUploader';
import { IwfUploader } from '../../components/owlcms/IwfUploader';
import { UsawWsoBackfill } from '../../components/owlcms/UsawWsoBackfill';
import { PipelineHealthOverview } from '../../components/owlcms/PipelineHealthOverview';
import { AthleteShardRebuilder } from '../../components/owlcms/AthleteShardRebuilder';

export default function CompetitionImportersPage() {
  const [activeTab, setActiveTab] = useState<'owlcms' | 'iwf' | 'usaw' | 'matching' | 'shards'>('owlcms');
  const [isRevalidating, setIsRevalidating] = useState<boolean>(false);
  const [revalidateNotice, setRevalidateNotice] = useState<string | null>(null);

  const handleRevalidateArchive = async () => {
    setIsRevalidating(true);
    setRevalidateNotice(null);
    try {
      const res = await fetch('/api/revalidate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: '/archive' })
      });
      const data = await res.json();
      if (data.success) {
        setRevalidateNotice('The Results Archive will refresh on its next visit.');
        setTimeout(() => setRevalidateNotice(null), 5000);
      } else {
        setRevalidateNotice(data.error || 'Failed to refresh cache');
        setTimeout(() => setRevalidateNotice(null), 5000);
      }
    } catch {
      setRevalidateNotice('Failed to refresh cache');
      setTimeout(() => setRevalidateNotice(null), 5000);
    } finally {
      setIsRevalidating(false);
    }
  };

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const tab = params.get('tab');
      if (tab === 'iwf' || tab === 'iwf_importer') {
        setActiveTab('iwf');
      } else if (tab === 'usaw' || tab === 'usaw_wso' || tab === 'usaw_reimport') {
        setActiveTab('usaw');
      } else if (tab === 'matching' || tab === 'cross_federation') {
        setActiveTab('matching');
      } else if (tab === 'shards' || tab === 'shard_rebuilder' || tab === 'rebuild_shards') {
        setActiveTab('shards');
      } else if (tab === 'owlcms' || tab === 'importer') {
        setActiveTab('owlcms');
      }
    }
  }, []);

  return (
    <AuthGuard
      requireRole={ROLES.ADMIN}
      fallback={
        <div className="min-h-screen bg-app-gradient flex items-center justify-center p-6">
          <div className="text-center max-w-md p-8 bg-app-secondary dark:bg-slate-900 border border-app-primary dark:border-slate-800 rounded-2xl">
            <Shield className="h-16 w-16 text-rose-800 dark:text-rose-500 mx-auto mb-4" />
            <h1 className="text-2xl font-bold text-app-primary dark:text-white mb-2">Access Denied</h1>
            <p className="text-app-secondary dark:text-slate-400 text-sm mb-6">
              Admin access is required to access competition ingestion pipelines.
            </p>
            <Link
              href="/"
              className="px-5 py-2.5 bg-sky-700 dark:bg-sky-600 hover:bg-sky-800 dark:hover:bg-sky-500 text-white font-medium rounded-xl transition"
            >
              Return Home
            </Link>
          </div>
        </div>
      }
    >
      <div className="min-h-screen bg-app-gradient py-8 px-4 sm:px-6 lg:px-8">
        <div className="max-w-[1200px] mx-auto space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <Link
              href="/admin"
              className="inline-flex items-center gap-2 text-sm font-medium text-app-secondary dark:text-slate-400 hover:text-app-primary dark:hover:text-white transition group"
            >
              <ArrowLeft className="w-4 h-4 group-hover:-translate-x-1 transition-transform" />
              <span>Back to Admin Dashboard</span>
            </Link>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 p-1 bg-app-secondary dark:bg-slate-900/90 border border-app-primary dark:border-slate-800 rounded-xl flex-wrap">
                <button
                  onClick={() => setActiveTab('owlcms')}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    activeTab === 'owlcms'
                      ? 'bg-sky-700 dark:bg-sky-600 text-white shadow'
                      : 'text-app-secondary dark:text-slate-400 hover:text-app-primary dark:hover:text-slate-200'
                  }`}
                >
                  <UploadCloud className="w-3.5 h-3.5" />
                  <span>Upload OWLCMS</span>
                </button>

                <button
                  onClick={() => setActiveTab('iwf')}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    activeTab === 'iwf'
                      ? 'bg-emerald-700 dark:bg-emerald-600 text-white shadow'
                      : 'text-app-secondary dark:text-slate-400 hover:text-app-primary dark:hover:text-slate-200'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>IWF Results Pipeline</span>
                </button>

                <button
                  onClick={() => setActiveTab('usaw')}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    activeTab === 'usaw'
                      ? 'bg-indigo-700 dark:bg-indigo-600 text-white shadow'
                      : 'text-app-secondary dark:text-slate-400 hover:text-app-primary dark:hover:text-slate-200'
                  }`}
                >
                  <Database className="w-3.5 h-3.5" />
                  <span>USAW Re-Import &amp; Backfill</span>
                </button>

                <button
                  onClick={() => setActiveTab('matching')}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    activeTab === 'matching'
                      ? 'bg-violet-700 dark:bg-violet-600 text-white shadow'
                      : 'text-app-secondary dark:text-slate-400 hover:text-app-primary dark:hover:text-slate-200'
                  }`}
                >
                  <GitMerge className="w-3.5 h-3.5" />
                  <span>Cross-Federation Athlete Matching</span>
                </button>

                <button
                  onClick={() => setActiveTab('shards')}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    activeTab === 'shards'
                      ? 'bg-amber-700 dark:bg-amber-600 text-white shadow'
                      : 'text-app-secondary dark:text-slate-400 hover:text-app-primary dark:hover:text-slate-200'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Athlete Shard Rebuilder</span>
                </button>
              </div>

              <button
                onClick={handleRevalidateArchive}
                disabled={isRevalidating}
                title="Use when new or corrected competitions are missing from the Results Archive. Imports normally refresh it automatically."
                className="flex items-center gap-1.5 px-2 py-2 text-xs font-medium text-app-secondary dark:text-slate-400 hover:text-sky-900 dark:hover:text-sky-300 transition disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-sky-800 dark:text-sky-400 ${isRevalidating ? 'animate-spin' : ''}`} />
                <span>{isRevalidating ? 'Requesting refresh…' : 'Refresh Competition Archive'}</span>
              </button>
            </div>
          </div>

          {revalidateNotice && (
            <div role="status" className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/60 border border-sky-500/40 text-xs text-sky-900 dark:text-sky-200 flex items-center justify-between shadow-lg">
              <span>{revalidateNotice}</span>
              <button
                onClick={() => setRevalidateNotice(null)}
                className="text-sky-800 dark:text-sky-400 hover:text-app-primary dark:hover:text-white text-xs font-bold px-2 py-0.5 rounded cursor-pointer"
              >
                ✕
              </button>
            </div>
          )}

          <div className="w-full">
            <div className={activeTab === 'owlcms' ? 'block' : 'hidden'}>
              <OwlcmsUploader adminMode />
            </div>
            <div className={activeTab === 'iwf' ? 'block' : 'hidden'}>
              <IwfUploader />
            </div>
            <div className={activeTab === 'usaw' ? 'block' : 'hidden'}>
              <UsawWsoBackfill />
            </div>
            <div className={activeTab === 'matching' ? 'block' : 'hidden'}>
              <PipelineHealthOverview />
            </div>
            <div className={activeTab === 'shards' ? 'block' : 'hidden'}>
              <AthleteShardRebuilder />
            </div>
          </div>
        </div>
      </div>
    </AuthGuard>
  );
}

