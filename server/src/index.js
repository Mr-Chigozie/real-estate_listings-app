// Local / long-running server. On Vercel, api/index.js uses app.js directly instead.
import app from './app.js';
import { config } from './config.js';
import { startAlertsJob } from './jobs/alerts.js';
import { startFreshnessJob } from './jobs/freshness.js';
import { startDealJob } from './jobs/deals.js';
import { startInspectionFeeJob } from './jobs/inspectionFees.js';
import { startResponsivenessJob } from './jobs/responsiveness.js';
import { loadSettings } from './services/settings.js';

await loadSettings();

app.listen(config.port, () => {
  console.log(`9jalistings API on http://localhost:${config.port}`);
  startFreshnessJob();
  startAlertsJob();
  startResponsivenessJob();
  startInspectionFeeJob();
  startDealJob();
});
