import { DEFAULT_TIME_ZONE, supportedTimeZones } from '@agentos/core';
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
  const [preferences, models, credentials] = await Promise.all([
    service.getUserPreferences(session.login),
    service.getRunModelSettings(),
    service.listProviderCredentials(),
  ]);
  return (
    <div className="page-stack settings-page">
      <PageToolbar title="Settings" titleId="settings-title" />
      <section className="settings-panel" aria-labelledby="agents-heading">
        <h2 id="agents-heading">Agents and connections</h2>
        <RunModelSelector
          options={models.options}
          {...(models.selectedId ? { selectedId: models.selectedId } : {})}
        />
        <ProviderKeySettings
          credentials={credentials}
          subscriptions={models.options.filter(
            (option) => option.subscriptionStatus,
          )}
        />
      </section>
      <TimeZoneSelector
        previewTime={new Date().toISOString()}
        currentTimeZone={preferences?.timeZone ?? DEFAULT_TIME_ZONE}
        timeZones={supportedTimeZones()}
      />
    </div>
  );
}
