import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, setToken } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useSettings } from '../settings.jsx';
import { ListingCard } from '../components/ListingCard.jsx';
import { ErrorText, Loading, Status } from '../components/ui.jsx';
import { answersToParams, describeSearch, recommendedPlan } from './options.js';
import { CHALLENGES, Fixes, PLAN_SUMMARY, WORRIES, useMatches } from './panels.jsx';

function Celebrate({ title, sentence }) {
  return (
    <header className="ob-result-head">
      <div className="ob-burst" aria-hidden="true">
        <span>✓</span>
        {Array.from({ length: 10 }, (_, i) => <i key={i} style={{ '--i': i }} />)}
      </div>
      <h1>{title}</h1>
      {sentence && <p className="ob-sentence big">{sentence}</p>}
    </header>
  );
}

export function SeekerResult({ answers, onEdit, setAnswers }) {
  const { user } = useAuth();
  const data = useMatches(answers, { pageSize: 6 });
  const { features } = useSettings();
  const params = answersToParams(answers);
  const verifiedParams = new URLSearchParams(params);
  verifiedParams.set('verifiedOnly', '1');
  const first = user?.name.split(' ')[0];

  return (
    <div className="ob-result">
      <Celebrate title={first ? `${first}, your matches are ready` : 'Your matches are ready'} sentence={describeSearch(answers)} />

      <div className="ob-result-bar card pad">
        <div>
          <strong className="ob-total">{data ? data.total : '…'}</strong> {data?.total === 1 ? 'property matches' : 'properties match'} right now
        </div>
        <div className="actions">
          {features.alerts && (
            <button className={`btn btn-sm ${answers.alerts ? 'btn-on' : ''}`} onClick={() => setAnswers({ alerts: !answers.alerts })}>
              {answers.alerts ? '🔔 Daily alerts on' : '🔕 Turn on daily alerts'}
            </button>
          )}
          <button className="btn btn-sm" onClick={onEdit}>Edit my answers</button>
          <Link className="btn btn-sm btn-primary" to={`/?${params}`}>See all matches</Link>
        </div>
      </div>

      {!data ? <Loading /> : data.listings.length > 0 ? (
        <div className="grid">{data.listings.map((l) => <ListingCard key={l.id} listing={l} />)}</div>
      ) : (
        <div className="empty">
          <p><strong>No exact matches yet.</strong> New listings go up every day.</p>
          {features.alerts && <p>{answers.alerts ? 'We’ll email you as soon as something matches.' : 'Turn on daily alerts and we’ll email you when something matches.'}</p>}
          <button className="btn" onClick={onEdit}>Widen my search</button>
        </div>
      )}

      {answers.worries?.includes('scams') && data?.total > 0 && (
        <p className="ob-hint center">
          Worried about scams? <Link to={`/?${verifiedParams}`}>Show only listings with verified authority →</Link>
        </p>
      )}

      <Fixes items={WORRIES} chosen={answers.worries} title={answers.worries?.length ? 'We’ve got you covered' : 'How we keep house-hunting honest'} />
    </div>
  );
}

export function OwnerResult({ answers, onEdit }) {
  const { user, setUser, isAdvertiser } = useAuth();
  const [mine, setMine] = useState(null);
  const [error, setError] = useState('');
  const [switching, setSwitching] = useState(false);
  const planKey = recommendedPlan(answers.portfolio);
  const plan = PLAN_SUMMARY[planKey];

  useEffect(() => {
    if (isAdvertiser) api('/listings/mine').then(setMine).catch(() => setMine({ listings: [] }));
  }, [isAdvertiser]);

  async function becomeAdvertiser() {
    setSwitching(true);
    setError('');
    try {
      const res = await api('/auth/me/become-advertiser', {
        method: 'POST',
        body: { role: answers.intent === 'agent' ? 'agent' : 'landlord', businessName: answers.businessName || undefined },
      });
      setToken(res.token);
      setUser(res.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setSwitching(false);
    }
  }

  const prefill = new URLSearchParams();
  const firstType = answers.listingTypes?.[0];
  if (firstType) prefill.set('type', firstType);
  if (answers.ownerStates?.[0]) prefill.set('state', answers.ownerStates[0]);
  if (answers.ownerPropertyTypes?.[0]) prefill.set('propertyType', answers.ownerPropertyTypes[0]);

  const listingCount = mine?.listings.length ?? 0;
  const authorityStarted = mine?.listings.some((l) => l.authority_status !== 'unverified');
  const idDone = user.identity_status === 'verified';

  const steps = [
    { done: true, title: 'Create your account', body: 'Done. Welcome aboard!' },
    {
      done: idDone,
      title: 'Verify your identity',
      status: user.identity_status,
      body: idDone
        ? 'Your listings go live straight away.'
        : user.identity_status === 'pending'
          ? 'We’re reviewing your ID.'
          : answers.hasId === 'yes'
            ? 'Upload a photo of your ID. It takes two minutes.'
            : 'You’ll need a NIN slip, passport, driver’s licence or voter’s card.',
      action: !idDone && user.identity_status !== 'pending' && isAdvertiser && <Link className="btn btn-sm btn-primary" to="/account">Verify my ID</Link>,
    },
    {
      done: listingCount > 0,
      title: 'Post your first property',
      body: listingCount > 0
        ? `You have ${listingCount} listing${listingCount === 1 ? '' : 's'}.`
        : 'We’ve pre-filled the form with what you told us. List every fee and renters will trust you more.',
      action: isAdvertiser && <Link className="btn btn-sm btn-primary" to={listingCount ? '/dashboard' : `/listings/new?${prefill}`}>{listingCount ? 'Manage listings' : 'Post a property'}</Link>,
    },
    {
      done: Boolean(authorityStarted),
      title: 'Prove you can advertise it',
      body: answers.hasAuthority === 'yes'
        ? 'Upload your document on the listing’s edit page to earn the “Authority verified” badge.'
        : answers.intent === 'agent'
          ? 'Ask each landlord for a signed letter of authority or agency agreement, then upload it.'
          : 'Upload your C of O, deed or purchase receipt. Any of these works.',
    },
    {
      done: planKey === 'free' || user.plan === planKey,
      title: `Choose your plan: ${plan.label} suggested`,
      body: `${plan.detail}. ${plan.price}.`,
      action: planKey !== 'free' && user.plan !== planKey && <Link className="btn btn-sm" to="/pricing">See plans</Link>,
    },
  ];
  const completedCount = steps.filter((s) => s.done).length;

  return (
    <div className="ob-result">
      <Celebrate
        title={`Your launch plan${user ? `, ${user.name.split(' ')[0]}` : ''}`}
        sentence={`${completedCount} of ${steps.length} steps done. Here’s how to get your first enquiries.`}
      />

      {user.role === 'seeker' && (
        <div className="notice ob-switch">
          <div>
            <strong>Your account is set up for renting and buying.</strong> Switch it to an advertiser account to list properties.
            You can still search and message as normal.
          </div>
          <button className="btn btn-primary btn-sm" onClick={becomeAdvertiser} disabled={switching}>
            {switching ? 'Switching…' : `Switch to ${answers.intent === 'agent' ? 'agent' : 'landlord'} account`}
          </button>
          <ErrorText error={error} />
        </div>
      )}

      <ol className="ob-checklist">
        {steps.map((s, i) => (
          <li key={s.title} className={s.done ? 'done' : ''}>
            <span className="ob-step-num">{s.done ? '✓' : i + 1}</span>
            <div className="ob-check-body">
              <div className="row-between">
                <strong>{s.title}</strong>
                {s.status && !s.done && <Status value={s.status} />}
              </div>
              <p>{s.body}</p>
            </div>
            {s.action || null}
          </li>
        ))}
      </ol>

      <div className="actions center">
        <button className="btn btn-sm" onClick={onEdit}>Edit my answers</button>
        <Link className="btn btn-sm" to="/dashboard">Go to dashboard</Link>
      </div>

      <Fixes items={CHALLENGES} chosen={answers.challenges} title="How we’ll help you grow" />
    </div>
  );
}
