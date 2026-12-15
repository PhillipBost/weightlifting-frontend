"use client";

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '../components/AuthProvider';
import { AuthGuard } from '../components/AuthGuard';
import { ROLES } from '../../lib/roles';
import { ArrowLeft, Users, Shield, Search, RefreshCw, Medal, UploadCloud, ArrowRight } from 'lucide-react';
import { ThemeSwitcher } from '../components/ThemeSwitcher';
import { UserTable } from './components/UserTable';

interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: string;
  createdAt: string;
  updatedAt: string;
  lastLogin?: string;
}

export default function AdminPage() {
  const router = useRouter();
  const { user } = useAuth();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [pendingMeetsCount, setPendingMeetsCount] = useState<number>(0);
  const [pendingReviewCount, setPendingReviewCount] = useState<number>(0);
  const [openTicketsCount, setOpenTicketsCount] = useState<number>(0);
  const [lastIwfImport, setLastIwfImport] = useState<{ timestamp: string; scope: string } | null>(null);

  const fetchPendingCount = async () => {
    try {
      const [pendingRes, revRes, iwfRunsRes, ticketsRes] = await Promise.all([
        fetch('/api/owlcms/pending-count'),
        fetch('/api/admin/review-queue?limit=1'),
        fetch('/api/admin/iwf-runs?limit=10'),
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
          ? iwfData.runs.find((r: any) => r.status === 'SUCCESS' && !r.dry_run)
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

  const fetchUsers = async () => {
    try {
      setError(null);
      const { authenticatedFetch } = await import('../../lib/api-client');
      const response = await authenticatedFetch('/api/admin/users');

      if (!response.ok) {
        if (response.status === 403) {
          throw new Error('Admin access required');
        }
        throw new Error('Failed to fetch users');
      }

      const data = await response.json();
      setUsers(data.users || []);
    } catch (err) {
      console.error('Failed to fetch users:', err);
      setError(err instanceof Error ? err.message : 'Failed to fetch users');
    } finally {
      setLoading(false);
      setRefreshing(false);
      fetchPendingCount();
    }
  };

  const handleRoleUpdate = async (userId: string, newRole: string) => {
    try {
      const { authenticatedFetch } = await import('../../lib/api-client');
      const response = await authenticatedFetch('/api/admin/update-role', {
        method: 'POST',
        body: JSON.stringify({ userId, newRole }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to update role');
      }

      const data = await response.json();

      // Update the users list with the new role
      setUsers(prevUsers =>
        prevUsers.map(u =>
          u.id === userId
            ? { ...u, role: newRole, updatedAt: data.user.updatedAt }
            : u
        )
      );

      return { success: true };
    } catch (err) {
      console.error('Failed to update role:', err);
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Failed to update role'
      };
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await fetchUsers();
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const filteredUsers = users.filter(u =>
    u.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
    u.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    u.role.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const roleStats = users.reduce((acc, user) => {
    acc[user.role] = (acc[user.role] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  return (
    <AuthGuard requireRole={ROLES.ADMIN} fallback={
      <div className="min-h-screen bg-app-gradient flex items-center justify-center">
        <div className="text-center">
          <Shield className="h-16 w-16 text-red-500 mx-auto mb-4" />
          <h1 className="text-2xl font-bold text-app-primary mb-2">Access Denied</h1>
          <p className="text-app-secondary">Admin access required to view this page.</p>
          <button
            onClick={() => router.push('/')}
            className="mt-4 px-4 py-2 bg-accent-primary hover:bg-accent-primary-hover text-app-primary rounded-lg transition-colors"
          >
            Return Home
          </button>
        </div>
      </div>
    }>
      <div className="min-h-screen bg-app-gradient">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          {/* Admin Header */}
          <div className="card-primary mb-8">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-6">
                <div className="bg-app-tertiary rounded-full p-4">
                  <Users className="h-12 w-12 text-app-secondary" />
                </div>
                <div>
                  <div className="flex items-center space-x-2 mb-2">
                    <h1 className="text-3xl font-bold text-app-primary">Admin Dashboard</h1>
                    <Shield className="h-6 w-6 text-red-500" />
                  </div>
                  <p className="text-app-secondary">Manage user accounts and roles</p>
                </div>
              </div>
              <button
                onClick={handleRefresh}
                disabled={refreshing}
                className="flex items-center space-x-2 px-4 py-2 bg-accent-primary hover:bg-accent-primary-hover text-app-primary rounded-lg transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          {/* Admin Quick Tools */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
            {/* Competition Importers & Pipelines */}
            <Link href="/admin/importers" className="group">
              <div className="p-5 rounded-xl transition-all flex items-center justify-between card-primary hover:border-sky-500/50 hover:shadow-lg">
                <div className="flex items-center space-x-4">
                  <div className="rounded-xl p-3 transition-colors bg-sky-500/10 text-sky-400 group-hover:bg-sky-500/20">
                    <UploadCloud className="h-6 w-6" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-lg font-bold transition-colors text-app-primary group-hover:text-sky-400">
                        Data Pipelines &amp; Importers
                      </h3>
                      {lastIwfImport && (
                        <span
                          className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 border border-emerald-400/30 text-emerald-300"
                          title={`Last live IWF import (${lastIwfImport.scope})`}
                        >
                          Last IWF: {lastIwfImport.timestamp}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-app-secondary mt-0.5">
                      Upload OWLCMS files, run IWF Results Pipeline, backfill USAW WSO &amp; membership records, run Cross-Federation Athlete Matching, and rebuild Athlete Shards
                    </p>
                  </div>
                </div>
                <div className="flex items-center text-sm font-medium text-sky-400">
                  <span className="hidden sm:inline mr-1">
                    Open Pipelines
                  </span>
                  <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
                </div>
              </div>
            </Link>

            {/* Data Quality & Review Suite */}
            <Link href="/admin/review" className="group">
              <div className="p-5 rounded-xl transition-all flex items-center justify-between card-primary hover:border-indigo-500/50 hover:shadow-lg">
                <div className="flex items-center space-x-4">
                  <div className="rounded-xl p-3 transition-colors bg-indigo-500/10 text-indigo-400 group-hover:bg-indigo-500/20">
                    <Users className="h-6 w-6" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-lg font-bold transition-colors text-app-primary group-hover:text-indigo-400">
                        Data Quality & Review Suite
                      </h3>
                      {pendingReviewCount > 0 && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-500/15 border border-indigo-400/30 text-indigo-300">
                          {pendingReviewCount.toLocaleString()} Pending
                        </span>
                      )}
                      {pendingMeetsCount > 0 && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 border border-amber-400/30 text-amber-300">
                          {pendingMeetsCount} Quarantined
                        </span>
                      )}
                      {openTicketsCount > 0 && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 border border-emerald-400/30 text-emerald-300">
                          {openTicketsCount} {openTicketsCount === 1 ? 'Open Ticket' : 'Open Tickets'}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-app-secondary mt-0.5">
                      Identity resolution (USAW homonyms, name changes, IWF duplicates) and quarantined meet collisions
                    </p>
                  </div>
                </div>
                <div className="flex items-center text-sm font-medium text-indigo-400">
                  <span className="hidden sm:inline mr-1">
                    Open Review Suite
                  </span>
                  <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
                </div>
              </div>
            </Link>
          </div>

          {/* Stats Cards */}
          <div className="max-w-[1200px] grid grid-cols-2 md:grid-cols-3 lg:grid-cols-3 gap-4 mb-8">
            <div className="card-primary text-center">
              <div className="text-2xl font-bold text-app-primary">{users.length}</div>
              <div className="text-sm text-app-secondary">Total Users</div>
            </div>
            <div className="card-primary text-center">
              <div className="text-2xl font-bold text-app-tertiary">{roleStats[ROLES.DEFAULT] || 0}</div>
              <div className="text-sm text-app-secondary">Default</div>
            </div>
            <div className="card-primary text-center">
              <div className="text-2xl font-bold text-purple-500">{roleStats[ROLES.RESEARCHER] || 0}</div>
              <div className="text-sm text-app-secondary">Researchers</div>
            </div>
            <div className="card-primary text-center">
              <div className="text-2xl font-bold text-blue-500">{roleStats[ROLES.COACH] || 0}</div>
              <div className="text-sm text-app-secondary">Coaches</div>
            </div>
            <div className="card-primary text-center">
              <div className="text-2xl font-bold text-emerald-500">{roleStats[ROLES.USAW_NATIONAL_TEAM_COACH] || 0}</div>
              <div className="text-sm text-app-secondary">USAW Coaches</div>
            </div>
            <div className="card-primary text-center">
              <div className="text-2xl font-bold text-yellow-500">{roleStats[ROLES.VIP] || 0}</div>
              <div className="text-sm text-app-secondary">VIPs</div>
            </div>
            <div className="card-primary text-center">
              <div className="text-2xl font-bold text-red-500">{roleStats[ROLES.ADMIN] || 0}</div>
              <div className="text-sm text-app-secondary">Admins</div>
            </div>
          </div>

          {/* Search and Filters */}
          <div className="card-primary mb-8">
            <div className="flex items-center space-x-4">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-app-secondary" />
                <input
                  type="text"
                  placeholder="Search users by email, name, or role..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-10 pr-4 py-2 bg-app-tertiary border border-app-secondary rounded-lg text-app-primary placeholder-app-secondary focus:outline-none focus:ring-2 focus:ring-accent-primary"
                />
              </div>
            </div>
          </div>

          {/* User Management Table */}
          <div className="card-primary">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-xl font-bold text-app-primary">User Management</h2>
              <span className="text-sm text-app-secondary">
                Showing {filteredUsers.length} of {users.length} users
              </span>
            </div>

            {error && (
              <div className="mb-4 p-4 bg-red-500/10 border border-red-500/20 rounded-lg">
                <p className="text-red-500">{error}</p>
              </div>
            )}

            {loading ? (
              <div className="text-center py-8">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-accent-primary mx-auto mb-4"></div>
                <p className="text-app-secondary">Loading users...</p>
              </div>
            ) : (
              <UserTable
                users={filteredUsers}
                onRoleUpdate={handleRoleUpdate}
                currentUserId={user?.id}
              />
            )}
          </div>
        </div>
      </div>
    </AuthGuard>
  );
}
