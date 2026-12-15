import { Metadata } from 'next';
import { DashboardComponent } from '@postmill-ai/frontend/components/dashboard/dashboard.component';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Dashboard',
  description: 'QAI Studio Dashboard',
};

export default function DashboardPage() {
  return <DashboardComponent />;
}
