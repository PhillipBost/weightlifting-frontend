"use client";

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { ArrowLeft, Shield, Users, ShieldAlert, Flag, Link2 } from 'lucide-react';
import { AuthGuard } from '../../components/AuthGuard';
import { ROLES } from '../../../lib/roles';
import {
  AthleteReviewQueue,
  type ReviewCategory,
  type ReviewStatus,
} from '../../components/owlcms/AthleteReviewQueue';
import { QuarantineReviewQueue } from '../../components/owlcms/QuarantineReviewQueue';
import { CrossFederationMeetLinkReview } from '../../components/owlcms/CrossFederationMeetLinkReview';
import { IssueTicketsQueue } from '../../components/reporting/IssueTicketsQueue';

const VALID_REVIEW_CATEGORIES = new Set<string>([
  'all',
  'homonym_split',
  'name_change_merge',
  'duplicate_profile',
  'data_hygiene_typo',
  'cross_federation',
  'iwf_duplicate',
  'alias_decouple',
  'identity_conflict',
]);

const VALID_REVIEW_STATUSES = new Set<string>([
  'PENDING',
  'APPROVED',
  'RESOLVED',
  'REJECTED',
  'ALL',
]);

export default function AdminReviewSuitePage() {
  const [activeTab, setActiveTab] = useState<'athlete_review' | 'meet_review' | 'meet_links' | 'issue_tickets'>('athlete_review');
  const [athleteReviewCount, setAthleteReviewCount] = useState<number>(0);
  const [meetReviewCount, setMeetReviewCount] = useState<number>(0);
  const [meetLinksCount, setMeetLinksCount] = useState<number>(0);
  const [issueTicketsCount, setIssueTicketsCount] = useState<number>(0);
  const [reviewNavTarget, setReviewNavTarget] = useState<{
    category: ReviewCategory;
    search?: string;
    status?: ReviewStatus;
    nonce: number;
  } | null>(null);
  const [ticketSearchTarget, setTicketSearchTarget] = useState<{
    query: string;
    nonce: number;
  } | null>(null);

  const fetchCounts = async () => {
    try {
      const [reviewRes, meetRes, meetLinksRes, ticketsRes] = await Promise.all([
        fetch('/api/admin/review-queue?limit=1'),
        fetch('/api/owlcms/pending-count'),
        fetch('/api/admin/meet-links?counts_only=true'),
        fetch('/api/admin/tickets?counts_only=true'),
      ]);

      const reviewData = await reviewRes.json();
      if (reviewData.success && typeof reviewData.counts?.total === 'number') {
        setAthleteReviewCount(reviewData.counts.total);
      }

      const meetData = await meetRes.json();
      if (meetData.success && typeof meetData.count === 'number') {
        setMeetReviewCount(meetData.count);
      }

      const meetLinksData = await meetLinksRes.json();
      if (meetLinksData.success && typeof meetLinksData.counts?.detected === 'number') {
        setMeetLinksCount(meetLinksData.counts.detected);
      }

      const ticketsData = await ticketsRes.json();
      if (ticketsData.success && typeof ticketsData.counts?.active_total === 'number') {
        setIssueTicketsCount(ticketsData.counts.active_total);
      }
    } catch {
      // Ignore background counter errors
    }
  };

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const tab = params.get('tab');
      const categoryParam = params.get('category');
      const statusParam = params.get('status')?.toUpperCase();
      const searchParam = params.get('search') || '';

      if (tab === 'meet_review' || tab === 'meets') {
        setActiveTab('meet_review');
      } else if (tab === 'meet_links' || tab === 'cross_federation_meets') {
        setActiveTab('meet_links');
      } else if (tab === 'issue_tickets' || tab === 'tickets') {
        setActiveTab('issue_tickets');
        if (searchParam) {
          setTicketSearchTarget({ query: searchParam, nonce: Date.now() });
        }
      } else {
        if (tab === 'athlete_review' || tab === 'athletes') {
          setActiveTab('athlete_review');
        }
        if (
          (categoryParam && VALID_REVIEW_CATEGORIES.has(categoryParam)) ||
          searchParam ||
          (statusParam && VALID_REVIEW_STATUSES.has(statusParam))
        ) {
          setReviewNavTarget({
            category:
              categoryParam && VALID_REVIEW_CATEGORIES.has(categoryParam)
                ? (categoryParam as ReviewCategory)
                : 'all',
            status:
              statusParam && VALID_REVIEW_STATUSES.has(statusParam)
                ? (statusParam as ReviewStatus)
                : 'PENDING',
            search: searchParam,
            nonce: Date.now(),
          });
        }
      }
    }
  }, []);

  useEffect(() => {
    fetchCounts();
  }, [activeTab]);

  return (
    <AuthGuard
      requireRole={ROLES.ADMIN}
      fallback={
        <div className="min-h-screen bg-app-gradient flex items-center justify-center p-6">
          <div className="text-center max-w-md p-8 card-primary">
            <Shield className="h-16 w-16 text-rose-800 dark:text-rose-500 mx-auto mb-4" />
            <h1 className="text-2xl font-bold text-app-primary mb-2">Access Denied</h1>
            <p className="text-app-secondary text-sm mb-6">
              Admin access is required to access the data quality and review suite.
            </p>
            <Link
              href="/"
              className="px-5 py-2.5 bg-blue-700 hover:bg-blue-800 dark:bg-accent-primary dark:hover:bg-blue-600 text-white font-medium rounded-xl transition"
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
              className="inline-flex items-center gap-2 text-sm font-medium text-app-tertiary hover:text-app-primary transition group"
            >
              <ArrowLeft className="w-4 h-4 group-hover:-translate-x-1 transition-transform" />
              <span>Back to Admin Dashboard</span>
            </Link>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 p-1 rounded-xl bg-app-secondary dark:bg-slate-900/90 border border-app-primary dark:border-slate-700/80 shadow-sm flex-wrap">
                <button
                  type="button"
                  onClick={() => setActiveTab('athlete_review')}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    activeTab === 'athlete_review'
                      ? 'bg-indigo-700 dark:bg-indigo-600 text-white shadow'
                      : 'text-app-secondary dark:text-slate-300 hover:text-app-primary dark:hover:text-white hover:bg-app-surface dark:hover:bg-slate-800/80'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Athlete Identity Review</span>
                  {athleteReviewCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 dark:bg-indigo-300 text-indigo-950 animate-pulse">
                      {athleteReviewCount.toLocaleString()}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('meet_review')}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    activeTab === 'meet_review'
                      ? 'bg-amber-700 text-white shadow'
                      : 'text-app-secondary dark:text-slate-300 hover:text-app-primary dark:hover:text-white hover:bg-app-surface dark:hover:bg-slate-800/80'
                  }`}
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>OWLCMS Upload Conflicts</span>
                  {meetReviewCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 dark:bg-amber-400 text-amber-950 animate-pulse">
                      {meetReviewCount}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('meet_links')}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    activeTab === 'meet_links'
                      ? 'bg-sky-700 dark:bg-sky-600 text-white shadow'
                      : 'text-app-secondary dark:text-slate-300 hover:text-app-primary dark:hover:text-white hover:bg-app-surface dark:hover:bg-slate-800/80'
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>Cross-Federation Meet Links</span>
                  {meetLinksCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 dark:bg-sky-300 text-sky-950 animate-pulse">
                      {meetLinksCount}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('issue_tickets')}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    activeTab === 'issue_tickets'
                      ? 'bg-emerald-700 text-white shadow'
                      : 'text-app-secondary dark:text-slate-300 hover:text-app-primary dark:hover:text-white hover:bg-app-surface dark:hover:bg-slate-800/80'
                  }`}
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>User Issue Tickets</span>
                  {issueTicketsCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-300 text-emerald-950">
                      {issueTicketsCount}
                    </span>
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="w-full">
            <div className={activeTab === 'athlete_review' ? 'block' : 'hidden'}>
              <AthleteReviewQueue
                onCountChange={(newCount) => setAthleteReviewCount(newCount)}
                navigationTarget={reviewNavTarget}
                onOpenTicket={(ticketNumber) => {
                  setActiveTab('issue_tickets');
                  setTicketSearchTarget({ query: ticketNumber, nonce: Date.now() });
                }}
              />
            </div>
            <div className={activeTab === 'meet_review' ? 'block' : 'hidden'}>
              <QuarantineReviewQueue
                onCountChange={(newCount) => setMeetReviewCount(newCount)}
              />
            </div>
            <div className={activeTab === 'meet_links' ? 'block' : 'hidden'}>
              <CrossFederationMeetLinkReview
                onCountChange={(newCount) => setMeetLinksCount(newCount)}
              />
            </div>
            <div className={activeTab === 'issue_tickets' ? 'block' : 'hidden'}>
              <IssueTicketsQueue
                onCountChange={(newCount) => setIssueTicketsCount(newCount)}
                externalSearch={ticketSearchTarget}
                onReviewStaged={fetchCounts}
                onOpenReviewCard={(target) => {
                  setActiveTab('athlete_review');
                  setReviewNavTarget({ ...target, nonce: Date.now() });
                  fetchCounts();
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </AuthGuard>
  );
}

