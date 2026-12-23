import { redirect } from 'next/navigation';

// Preserve bookmarks from the combined global and project configuration page.
export default async function ConfigurationPage({
  searchParams,
}: {
  searchParams: Promise<{ projectId?: string }>;
}) {
  const { projectId } = await searchParams;
  redirect(
    projectId
      ? '/projects/' + encodeURIComponent(projectId) + '/settings'
      : '/settings',
  );
}
