import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api.js';
import { ErrorText, Loading } from '../../components/ui.jsx';
import { Field, LinesInput, SettingsCard, Toggle } from './shared.jsx';

const FEATURES = [
  ['registrations', 'New sign-ups', 'Let new people create accounts. Existing users can always sign in.'],
  ['onboarding', 'Onboarding questionnaire', 'The “What brings you here?” flow at /welcome and its home-page card.'],
  ['reviews', 'Reviews', 'Let people with a confirmed deal or completed inspection review advertisers.'],
  ['alerts', 'Email alerts for new matches', 'Daily emails to renters and buyers who opted in during onboarding.'],
  ['promotions', 'Featured listings (paid)', 'Advertisers can pay to feature a listing. Prices are under Payments.'],
  ['subscriptions', 'Paid plans', 'Pro and Agency subscriptions. The Free plan is always available.'],
  ['inspectionFees', 'Inspection fees (held in escrow)', 'Advertisers can charge a viewing fee that we hold until the viewing happens. Rules are under Payments.'],
  ['offers', 'Offers in chat', 'Renters and buyers can send formal offers that the advertiser accepts, counters or declines.'],
  ['dealEscrow', 'Secure payments (deal escrow)', 'Tenants pay the agreed move-in money through us; we hold it until both sides confirm the handover. Rules are under Payments.'],
];

const SUGGESTED_PHRASES = [
  'pay before inspection',
  'inspection fee to my account',
  'pay to view',
  'send your bvn',
  'western union',
  'gift card',
];

export default function AdminSettings() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api('/admin/settings').then(setData).catch((e) => setError(e.message));
  }, []);

  if (!data) return error ? <ErrorText error={error} /> : <Loading />;
  const { settings, defaults } = data;
  const onSaved = (next) => setData((d) => ({ ...d, settings: next }));
  const card = (section) => ({ section, value: settings[section], defaults: defaults[section], onSaved });

  return (
    <div className="settings-layout">
      <aside className="settings-toc">
        <a href="#site">Site & contact</a>
        <a href="#messaging">Announcement & maintenance</a>
        <a href="#features">Features</a>
        <a href="#listings">Listing rules</a>
        <a href="#blocklist">Blocklist</a>
        <p className="fine">Prices and plans are under <Link to="/admin/payments">Payments</Link>. Blocking individual accounts is under <Link to="/admin/users">Users</Link>.</p>
      </aside>

      <div className="settings-main">
        <h1>Settings</h1>
        <p className="fine">Changes apply to the whole site as soon as you save, and every save is recorded in the audit log.</p>

        <SettingsCard id="site" title="Site & contact" description="Shown in the header, footer, browser tab and emails." {...card('site')}
          keys={['name', 'tagline', 'supportEmail', 'supportPhone']}>
          {(d, set) => (
            <div className="admin-grid">
              <Field label="Site name"><input value={d.name} maxLength={40} onChange={(e) => set({ ...d, name: e.target.value })} /></Field>
              <Field label="Tagline"><input value={d.tagline} maxLength={120} onChange={(e) => set({ ...d, tagline: e.target.value })} /></Field>
              <Field label="Support email" hint="Shown in the footer and in suspension emails.">
                <input type="email" value={d.supportEmail} onChange={(e) => set({ ...d, supportEmail: e.target.value })} />
              </Field>
              <Field label="Support phone"><input value={d.supportPhone} maxLength={20} onChange={(e) => set({ ...d, supportPhone: e.target.value })} /></Field>
            </div>
          )}
        </SettingsCard>

        <SettingsCard id="messaging" title="Announcement & maintenance" description="Site-wide banners." {...card('site')}
          keys={['announcement', 'maintenance']}>
          {(d, set) => {
            const setA = (patch) => set({ ...d, announcement: { ...d.announcement, ...patch } });
            const setM = (patch) => set({ ...d, maintenance: { ...d.maintenance, ...patch } });
            return (
              <>
                <Toggle label="Show an announcement" description="A banner at the top of every page. Visitors can dismiss it."
                  checked={d.announcement.enabled} onChange={(enabled) => setA({ enabled })} />
                <div className="admin-grid">
                  <Field label="Announcement text">
                    <input value={d.announcement.text} maxLength={200} placeholder="e.g. Inspections are free on 9jaListings: never pay to view."
                      onChange={(e) => setA({ text: e.target.value })} />
                  </Field>
                  <Field label="Style">
                    <select value={d.announcement.tone} onChange={(e) => setA({ tone: e.target.value })}>
                      <option value="info">Information (blue)</option>
                      <option value="success">Good news (green)</option>
                      <option value="warning">Warning (amber)</option>
                    </select>
                  </Field>
                </div>
                {d.announcement.text && (
                  <div className={`site-banner banner-${d.announcement.tone} banner-preview`}>{d.announcement.text}</div>
                )}

                <hr />
                <Toggle label="Maintenance mode (read-only)"
                  description="Everyone can still browse and sign in, but only admins can post, message, pay or change anything."
                  checked={d.maintenance.enabled} onChange={(enabled) => setM({ enabled })} />
                <Field label="Message shown during maintenance">
                  <input value={d.maintenance.message} maxLength={200} onChange={(e) => setM({ message: e.target.value })} />
                </Field>
                {d.maintenance.enabled && <div className="notice">Saving with this on pauses all non-admin activity immediately.</div>}
              </>
            );
          }}
        </SettingsCard>

        <SettingsCard id="features" title="Features" description="Switch parts of the site on or off. The server enforces these too, so a switched-off feature can’t be used even through the API." {...card('features')}>
          {(d, set) => FEATURES.map(([key, label, description]) => (
            <Toggle key={key} label={label} description={description} checked={d[key]} onChange={(v) => set({ ...d, [key]: v })} />
          ))}
        </SettingsCard>

        <SettingsCard id="listings" title="Listing rules" description="How strict the marketplace is." {...card('listings')}>
          {(d, set) => {
            const num = (key) => (e) => set({ ...d, [key]: e.target.value === '' ? '' : Number(e.target.value) });
            return (
              <>
                <div className="admin-grid three">
                  <Field label="Freshness window (days)" hint="Listings not re-confirmed within this many days are hidden as stale.">
                    <input type="number" min={3} max={90} value={d.freshnessDays} onChange={num('freshnessDays')} />
                  </Field>
                  <Field label="Reminder (days before stale)" hint="When advertisers get the “still available?” email.">
                    <input type="number" min={1} max={30} value={d.freshnessReminderDays} onChange={num('freshnessReminderDays')} />
                  </Field>
                  <Field label="Auto-hide after reports" hint="Reports from different people before a listing is hidden for review.">
                    <input type="number" min={1} max={50} value={d.autoReviewReportThreshold} onChange={num('autoReviewReportThreshold')} />
                  </Field>
                  <Field label="Photos per listing">
                    <input type="number" min={1} max={30} value={d.maxPhotos} onChange={num('maxPhotos')} />
                  </Field>
                </div>
                <Toggle label="Require ID verification before listings go live"
                  description="Recommended. When off, new listings from unverified advertisers are published immediately."
                  checked={d.requireIdentityToPublish} onChange={(v) => set({ ...d, requireIdentityToPublish: v })} />
              </>
            );
          }}
        </SettingsCard>

        <SettingsCard id="blocklist" title="Blocklist" description="Stop known scammers and scam wording. One entry per line." {...card('blocklist')}>
          {(d, set) => (
            <div className="admin-grid three">
              <Field label={`Blocked email domains (${d.emailDomains.length})`} hint="Sign-ups from these domains (and their subdomains) are refused.">
                <LinesInput value={d.emailDomains} onChange={(emailDomains) => set({ ...d, emailDomains })} placeholder={'spam-mail.com\ntempinbox.net'} />
              </Field>
              <Field label={`Blocked phone numbers (${d.phones.length})`} hint="Matched on the last 10 digits, so 0803… and +234803… are the same number.">
                <LinesInput value={d.phones} onChange={(phones) => set({ ...d, phones })} placeholder={'08031234567\n+2348098765432'} />
              </Field>
              <Field label={`Blocked phrases (${d.keywords.length})`} hint="Listings, messages and reviews containing these are rejected (case-insensitive).">
                <LinesInput value={d.keywords} onChange={(keywords) => set({ ...d, keywords })} placeholder="pay before inspection" />
                <span className="suggestions">
                  {SUGGESTED_PHRASES.filter((p) => !d.keywords.includes(p)).map((p) => (
                    <button type="button" key={p} className="ob-chip-sm" onClick={() => set({ ...d, keywords: [...d.keywords, p] })}>+ {p}</button>
                  ))}
                </span>
              </Field>
            </div>
          )}
        </SettingsCard>
      </div>
    </div>
  );
}
