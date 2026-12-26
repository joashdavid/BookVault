import { DiscoverView } from '@/components/discovery/discover-view';
import { getAiStatus } from '@/services/ai.service';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Discover Books' };

export default async function DiscoverPage() {
  const ai = getAiStatus();
  return <DiscoverView aiConfigured={ai.aiConfigured} />;
}
