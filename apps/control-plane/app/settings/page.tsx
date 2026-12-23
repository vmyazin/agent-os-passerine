import { DEFAULT_TIME_ZONE, supportedTimeZones } from '@agentos/core';
import { localSubscriptionsEnabled } from '../../src/application/local-subscriptions';
import { controlPlaneService } from '../../src/application/runtime';
import { requirePageSession } from '../../src/auth/page-session';
import { PageToolbar } from '../../src/ui/page-toolbar';
import { ProviderKeySettings } from '../../src/ui/provider-key-settings';
import { RunModelSelector } from '../../src/ui/run-model-selector';
import { TimeZoneSelector } from '../../src/ui/time-zone-selector';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const session = await requirePageSession();
  const service = controlPlaneService();
  const localSetup = localSubscriptionsEnabled(process.env);
  const [preferences, models, credentials] = await Promise.all([
    service.getUserPreferences(session.login),
    service.getRunModelSettings(),
    service.listProviderCredentials(),
  ]);
  return (
    <div className="page-stack settings-page">
      <PageToolbar title="Settings" titleId="settings-title" />
      <section className="settings-panel" aria-labelledby="agents-heading">
        <RunModelSelector
          options={models.options}
          localSetup={localSetup}
          canConfirmCredits={
            localSetup && !process.env.AGENTOS_CLAUDE_USAGE_CREDITS_DISABLED
          }
          {...(models.selectedId ? { selectedId: models.selectedId } : {})}
        >
          <ProviderKeySettings
            preview={process.env.AGENTOS_REPOSITORY === 'memory'}
            credentials={credentials}
          />
        </RunModelSelector>
      </section>
      <TimeZoneSelector
        previewTime={new Date().toISOString()}
        currentTimeZone={preferences?.timeZone ?? DEFAULT_TIME_ZONE}
        timeZones={supportedTimeZones()}
      />
    </div>
  );
}
