"use client";

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowRight, ClipboardCheck, Shield, UploadCloud, Users, type LucideIcon } from 'lucide-react';
import { AdminGuard } from './components/AdminGuard';
import { latestIwfImport } from './latestIwfImport';
import { LatestIwfCompetition } from '../components/owlcms/LatestIwfCompetition';
import { LocalhostBadge } from '../components/owlcms/LocalExecution';

const accents = {
  sky: 'text-sky-700 dark:text-sky-400 hover:border-sky-500/50',
  indigo: 'text-indigo-700 dark:text-indigo-400 hover:border-indigo-500/50',
  emerald: 'text-emerald-700 dark:text-emerald-400 hover:border-emerald-500/50',
};

interface AdminCardProps {
  href: string;
  title: string;
  description: string;
  action: string;
  icon: LucideIcon;
  accent: keyof typeof accents;
  children?: ReactNode;
}

function AdminCard({ href, title, description, action, icon: Icon, accent, children }: AdminCardProps) {
  return (
    <Link href={href} className={`group card-primary flex flex-col gap-4 p-5 hover:shadow-lg ${accents[accent]}`}>
      <div className="flex items-center gap-3">
        <Icon className="h-6 w-6 shrink-0" />
        <h2 className="text-lg font-bold text-app-primary">{title}</h2>
      </div>
      <p className="text-sm text-app-secondary">{description}</p>
      <div className="flex flex-wrap gap-2 empty:hidden">{children}</div>
      <span className="mt-auto flex items-center gap-1 text-sm font-semibold">
        {action}
        <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
      </span>
    </Link>
  );
}

export default function AdminPage() {
  return (
    <AdminGuard>
      <AdminDashboard />
    </AdminGuard>
  );
}

function AdminDashboard() {
  const [pendingMeetsCount, setPendingMeetsCount] = useState<number>(0);
  const [pendingReviewCount, setPendingReviewCount] = useState<number>(0);
  const [openTicketsCount, setOpenTicketsCount] = useState<number>(0);
  const [lastIwfImport, setLastIwfImport] = useState<{ timestamp: string; scope: string } | null>(null);

  const fetchDashboardStatus = async () => {
    try {
      const [pendingRes, revRes, iwfRunsRes, ticketsRes] = await Promise.all([
        fetch('/api/owlcms/pending-count'),
        fetch('/api/admin/review-queue?limit=1'),
        fetch('/api/admin/iwf-runs'),
        fetch('/api/admin/tickets?counts_only=true'),
      ]);

      const data = await pendingRes.json();
      if (data && typeof data.count === 'number') {
        setPendingMeetsCount(data.count);
      }

      const revData = await revRes.json();
      if (revData && typeof revData.counts?.total === 'number') {
        setPendingReviewCount(revData.counts.total);
      }

      if (ticketsRes.ok) {
        const tData = await ticketsRes.json();
        if (tData?.success && typeof tData.counts?.active_total === 'number') {
          setOpenTicketsCount(tData.counts.active_total);
        }
      }

      if (iwfRunsRes.ok) {
        const iwfData = await iwfRunsRes.json();
        const latestLive = Array.isArray(iwfData?.runs)
          ? latestIwfImport(iwfData.runs)
          : null;
        if (latestLive) {
          const iso = latestLive.completed_at || latestLive.created_at;
          const formatted = new Intl.DateTimeFormat('en-US', {
            timeZone: 'America/New_York',
            month: 'short',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
            timeZoneName: 'short',
          }).format(new Date(iso));
          const scope = latestLive.event_id
            ? `Event #${latestLive.event_id}`
            : `Year ${latestLive.year ?? '—'}`;
          setLastIwfImport({ timestamp: formatted, scope });
        }
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    fetchDashboardStatus();
  }, []);

  return (
    <div className="max-w-[1200px] mx-auto w-[calc(100%-2rem)] sm:w-[calc(100%-3rem)] lg:w-[calc(100%-4rem)] py-8">
      <div className="card-primary mb-8 flex items-center gap-4">
        <Shield className="h-8 w-8 shrink-0 text-red-500" />
        <div>
          <h1 className="text-3xl font-bold text-app-primary">Admin Dashboard</h1>
          <p className="text-app-secondary">Manage data imports, review data quality, and administer user accounts.</p>
        </div>
      </div>

      <nav aria-label="Administration" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <AdminCard
          href="/admin/importers"
          title="Data Pipelines &amp; Importers"
          description="Import competition results, update membership records, and match athletes across federations."
          action="Open Pipelines"
          icon={UploadCloud}
          accent="sky"
        >
          <LocalhostBadge dashboard />
          <LatestIwfCompetition compact />
          {lastIwfImport && (
            <span
              className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 border border-emerald-400/30 text-emerald-800 dark:text-emerald-300"
              title={`Last live IWF import (${lastIwfImport.scope})`}
            >
              Last manual IWF pipeline import: {lastIwfImport.timestamp}
            </span>
          )}
        </AdminCard>
        <AdminCard
          href="/admin/review"
          title="Data Quality &amp; Review Suite"
          description="Resolve athlete identity issues, review competition uploads, and respond to support tickets."
          action="Open Review Suite"
          icon={ClipboardCheck}
          accent="indigo"
        >
          <LocalhostBadge dashboard />
          {pendingReviewCount > 0 && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-500/15 border border-indigo-400/30 text-indigo-800 dark:text-indigo-300">
              {pendingReviewCount.toLocaleString()} Pending Review
            </span>
          )}
          {pendingMeetsCount > 0 && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 border border-amber-400/30 text-amber-800 dark:text-amber-300">
              {pendingMeetsCount} {pendingMeetsCount === 1 ? 'Meet Request' : 'Meet Requests'}
            </span>
          )}
          {openTicketsCount > 0 && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 border border-emerald-400/30 text-emerald-800 dark:text-emerald-300">
              {openTicketsCount} {openTicketsCount === 1 ? 'Open Ticket' : 'Open Tickets'}
            </span>
          )}
        </AdminCard>
        <AdminCard
          href="/admin/users"
          title="User Management"
          description="Search user accounts, view user counts by role, and change role assignments."
          action="Manage Users"
          icon={Users}
          accent="emerald"
        />
      </nav>
    </div>
  );
}
