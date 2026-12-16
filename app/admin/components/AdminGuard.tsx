import type { ReactNode } from 'react';
import Link from 'next/link';
import { Shield } from 'lucide-react';
import { AuthGuard } from '../../components/AuthGuard';
import { ROLES } from '../../../lib/roles';

export function AdminGuard({ children }: { children: ReactNode }) {
  return (
    <AuthGuard requireRole={ROLES.ADMIN} fallback={
      <div className="min-h-screen bg-app-gradient flex items-center justify-center">
        <div className="text-center">
          <Shield className="h-16 w-16 text-red-500 mx-auto mb-4" />
          <h1 className="text-2xl font-bold text-app-primary mb-2">Access Denied</h1>
          <p className="text-app-secondary">Admin access required to view this page.</p>
          <Link
            href="/"
            className="inline-block mt-4 px-4 py-2 bg-accent-primary hover:bg-accent-primary-hover text-app-primary rounded-lg transition-colors"
          >
            Return Home
          </Link>
        </div>
      </div>
    }>
      <div className="min-h-screen bg-app-gradient">
        {children}
      </div>
    </AuthGuard>
  );
}
