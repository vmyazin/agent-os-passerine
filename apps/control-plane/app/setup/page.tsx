import { redirect } from 'next/navigation';
import { requirePageSession } from '../../src/auth/page-session';
import { isLocalDirectoryPickerAvailable } from '../../src/local-system/directory-picker';
import { SetupWizard } from '../../src/ui/setup-wizard';

export const dynamic = 'force-dynamic';

export default async function SetupPage({
  searchParams,
}: {
  readonly searchParams: Promise<{
    projectId?: string | string[];
    advanced?: string;
  }>;
}) {
  await requirePageSession();
  const { projectId, advanced } = await searchParams;
  const id = typeof projectId === 'string' ? projectId : '';
  if (advanced === '1' && id)
    redirect(
      '/projects/' + encodeURIComponent(id) + '/settings?edit=1#advanced',
    );
  return (
    <SetupWizard
      key={id}
      localPickerAvailable={isLocalDirectoryPickerAvailable()}
      projectId={id}
      advanced={advanced === '1'}
    />
  );
}
