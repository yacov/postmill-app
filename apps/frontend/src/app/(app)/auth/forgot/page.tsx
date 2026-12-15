export const dynamic = 'force-dynamic';
import { Forgot } from '@postmill-ai/frontend/components/auth/forgot';
import { Metadata } from 'next';
export const metadata: Metadata = {
  title: `QAI Studio Forgot Password`,
  description: '',
};
export default async function Auth() {
  return <Forgot />;
}
