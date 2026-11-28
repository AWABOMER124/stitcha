import { SupportWorkspace } from '@/components/support/workspace';
import { supportWorkspaceData } from '@/modules/support/queries';
export const metadata = { title: 'الدعم وخدمة العملاء | وصلة' };
export const dynamic = 'force-dynamic';
export default async function SupportPage({ searchParams }: { searchParams: Promise<{ id?: string; status?: string; q?: string; request?: string; category?: string }> }) {
  const data = await supportWorkspaceData(await searchParams);
  return <SupportWorkspace key={data.selected?.id || 'inbox'} {...data} />;
}
