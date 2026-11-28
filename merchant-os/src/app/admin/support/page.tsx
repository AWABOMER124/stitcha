import { SupportWorkspace } from '@/components/support/workspace';
import { supportWorkspaceData } from '@/modules/support/queries';
export const metadata = { title: 'مركز دعم التجار | وصلة' };
export const dynamic = 'force-dynamic';
export default async function PlatformSupportPage({ searchParams }: { searchParams: Promise<{ id?: string; status?: string; q?: string }> }) {
  const data = await supportWorkspaceData(await searchParams, true);
  return <SupportWorkspace key={data.selected?.id || 'inbox'} {...data} />;
}
