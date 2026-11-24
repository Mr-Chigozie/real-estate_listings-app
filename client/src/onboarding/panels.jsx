import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { PERIOD_SUFFIX, naira } from '../format.js';
import {
  CHALLENGES, LISTING_TYPE_OPTIONS, WORRIES, answersToParams, describeSearch, recommendedPlan,
} from './options.js';

export const PLAN_SUMMARY = {
  free: { label: 'Free', price: '₦0', detail: 'Up to 3 live listings' },
  pro: { label: 'Pro Agent', price: '₦5,000/month', detail: 'Up to 25 listings, plus views & enquiry analytics' },
  agency: { label: 'Agency', price: '₦15,000/month', detail: 'Up to 200 listings and priority support' },
};

/** Live search results for the answers so far (debounced; ignores out-of-order replies). */
export function useMatches(answers, { pageSize = 3, enabled = true } = {}) {
  const qs = answersToParams(answers).toString();
  const [data, setData] = useState(null);
  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    const timer = setTimeout(() => {
      api(`/listings?${qs}${qs ? '&' : ''}pageSize=${pageSize}`)
        .then((d) => !cancelled && setData(d))
        .catch(() => {});
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [qs, pageSize, enabled]);
  return data;
}

function useCountUp(target) {
  const [value, setValue] = useState(target ?? 0);
  const from = useRef(value);
  useEffect(() => {
    if (target == null) return undefined;
    const start = performance.now();
    const origin = from.current;
    let frame;
    const tick = (now) => {
      const p = Math.min(1, (now - start) / 500);
      const v = Math.round(origin + (target - origin) * (1 - (1 - p) ** 3));
      from.current = v;
      setValue(v);
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return value;
}

export function WelcomePanel() {
  return (
    <aside className="ob-panel">
      <div className="ob-eyebrow">Why people choose 9jaListings</div>
      <ul className="ob-why">
        <li><span>🛡️</span><div><strong>Verified advertisers</strong><p>Every advertiser’s ID is checked before their listings go live.</p></div></li>
        <li><span>🔄</span><div><strong>Fresh listings</strong><p>Advertisers must regularly re-confirm availability, or the listing is hidden.</p></div></li>
        <li><span>🧾</span><div><strong>No surprise fees</strong><p>See the full move-in cost before you inspect.</p></div></li>
      </ul>
    </aside>
  );
}

export function SeekerPanel({ answers }) {
  const data = useMatches(answers);
  const count = useCountUp(data?.total);
  return (
    <aside className="ob-panel" aria-live="polite">
      <div className="ob-eyebrow"><span className="ob-pulse" aria-hidden="true" /> Live matches</div>
      <div className="ob-count">{data ? count : '–'}</div>
      <div className="ob-count-label">{data?.total === 1 ? 'property matches' : 'properties match'} right now</div>
      <p className="ob-sentence">{describeSearch(answers)}</p>
      {data?.listings.length > 0 && (
        <div className="ob-minis">
          {data.listings.map((l) => (
            <Link key={l.id} to={`/listings/${l.id}`} target="_blank" className="ob-mini">
              {l.cover ? <img src={l.cover} alt="" /> : <span className="ob-mini-ph" aria-hidden="true">🏠</span>}
              <span>
                <strong>{naira(l.price)}<small>{PERIOD_SUFFIX[l.price_period]}</small></strong>
                <span className="ob-mini-meta">{l.area}, {l.city}{l.authority_status === 'verified' ? ' · ✓' : ''}</span>
              </span>
            </Link>
          ))}
        </div>
      )}
      {data?.total === 0 && (
        <p className="ob-hint">Nothing matches exactly yet. Try another area or budget, or turn on alerts at the end and we’ll tell you when something comes up.</p>
      )}
    </aside>
  );
}

export function OwnerPanel({ answers, user }) {
  const plan = PLAN_SUMMARY[recommendedPlan(answers.portfolio)];
  const types = LISTING_TYPE_OPTIONS.filter((o) => answers.listingTypes?.includes(o.value)).map((o) => o.label);
  const name = answers.businessName || user?.business_name || user?.name || (answers.intent === 'agent' ? 'Your agency' : 'You');
  return (
    <aside className="ob-panel">
      <div className="ob-eyebrow">Your launch plan</div>
      <div className="ob-preview">
        <div className="ob-preview-cover" aria-hidden="true">🏠</div>
        <div className="ob-preview-body">
          <div className="ob-preview-name">{name}</div>
          <div className="badges">
            <span className="badge badge-ok">✓ ID verified</span>
            <span className="badge badge-ok">✓ Authority verified</span>
            <span className="badge badge-fresh">Confirmed available today</span>
          </div>
        </div>
      </div>
      <p className="ob-hint">This is how renters will see you once you’re verified.</p>
      <ul className="ob-plan-list">
        <li className={answers.portfolio ? 'done' : ''}>
          <strong>Suggested plan:</strong> {answers.portfolio ? `${plan.label} (${plan.price})` : '…'}
        </li>
        <li className={answers.ownerStates?.length ? 'done' : ''}>
          <strong>Markets:</strong> {answers.ownerStates?.join(', ') || '…'}
        </li>
        <li className={types.length ? 'done' : ''}>
          <strong>Listing:</strong> {types.join(', ') || '…'}
        </li>
        <li className={answers.hasId && answers.hasAuthority ? 'done' : ''}>
          <strong>Verification:</strong>{' '}
          {answers.hasId ? (answers.hasId === 'yes' && answers.hasAuthority === 'yes' ? 'Ready to go' : 'We’ll guide you') : '…'}
        </li>
      </ul>
    </aside>
  );
}

export function Fixes({ items, chosen, title }) {
  const list = chosen?.length ? items.filter((i) => chosen.includes(i.value)) : items.slice(0, 3);
  return (
    <section className="ob-fixes">
      <h2>{title}</h2>
      <div className="ob-fix-grid">
        {list.map((i) => (
          <div key={i.value} className="card pad">
            <div className="ob-fix-icon" aria-hidden="true">{i.icon}</div>
            <strong>{i.label}</strong>
            <p>{i.fix}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

export { CHALLENGES, WORRIES };
