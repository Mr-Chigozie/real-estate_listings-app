import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from './api.js';

// Used until the server answers, so the page never renders without settings.
const FALLBACK = {
  site: {
    name: '9jaListings',
    tagline: 'Verified property in Nigeria',
    supportEmail: '',
    supportPhone: '',
    announcement: { enabled: false, text: '', tone: 'info' },
    maintenance: { enabled: false, message: '' },
  },
  features: { registrations: true, onboarding: true, reviews: true, alerts: true, promotions: true, subscriptions: true, inspectionFees: true, offers: true, dealEscrow: true },
  listings: { freshnessDays: 14, freshnessReminderDays: 3, maxPhotos: 12 },
  inspectionFees: { maxAmount: 20000, autoReleaseHours: 48 },
  dealEscrow: { autoReleaseDays: 3, handoverGraceDays: 7 },
};

const SettingsContext = createContext({ settings: FALLBACK, refresh: () => {} });

export function SettingsProvider({ children }) {
  const [settings, setSettings] = useState(FALLBACK);

  const refresh = useCallback(() => api('/settings/public').then(setSettings).catch(() => {}), []);

  useEffect(() => {
    refresh();
    // Pick up admin changes (e.g. maintenance switched on) without a reload.
    const timer = setInterval(refresh, 60_000);
    return () => clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    document.title = `${settings.site.name} — ${settings.site.tagline || 'Property in Nigeria'}`;
  }, [settings.site.name, settings.site.tagline]);

  return <SettingsContext.Provider value={{ settings, refresh }}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  return useContext(SettingsContext).settings;
}

export function useRefreshSettings() {
  return useContext(SettingsContext).refresh;
}
