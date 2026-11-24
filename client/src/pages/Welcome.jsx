import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { ErrorText, Loading } from '../components/ui.jsx';
import { describeSearch, isOwnerIntent } from '../onboarding/options.js';
import { OwnerPanel, SeekerPanel, WelcomePanel } from '../onboarding/panels.jsx';
import { OwnerResult, SeekerResult } from '../onboarding/Results.jsx';
import { stepsFor } from '../onboarding/steps.jsx';
import { useOnboarding } from '../onboarding/useOnboarding.js';
import '../onboarding/onboarding.css';
import { useSettings } from '../settings.jsx';

const TYPING_TARGETS = ['INPUT', 'TEXTAREA', 'SELECT'];

export default function Welcome() {
  const { user } = useAuth();
  const { features } = useSettings();
  const [params, setParams] = useSearchParams();
  const { state, loaded, save, reset, saveStatus } = useOnboarding();
  const [mode, setMode] = useState('flow'); // flow | resume | paused
  const [direction, setDirection] = useState('forward');
  const decided = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;

  const answers = state?.answers || {};
  const steps = stepsFor(answers, Boolean(user), features);
  const index = Math.max(0, steps.findIndex((s) => s.id === state?.step));
  const step = steps[index];
  const progress = answers.intent ? Math.round((index / steps.length) * 100) : 0;

  // First load: offer to resume an unfinished questionnaire, or jump to editing.
  useEffect(() => {
    if (!loaded || decided.current) return;
    decided.current = true;
    if (params.get('edit')) {
      save({ step: 'intent', completed: false });
      setParams({}, { replace: true });
    } else if (!state.completed && state.answers.intent && state.step && state.step !== 'intent') {
      setMode('resume');
    }
  }, [loaded, state, params, setParams, save]);

  // Signing up (or in) on the last step finishes the questionnaire.
  useEffect(() => {
    if (loaded && user && state?.userId === user.id && state.step === 'account' && !state.completed) {
      save({ step: 'done', completed: true });
    }
  }, [loaded, user, state, save]);

  const setAnswers = useCallback((patch) => save((prev) => ({ answers: { ...prev.answers, ...patch } })), [save]);

  const goNext = useCallback(() => {
    const s = stateRef.current;
    const list = stepsFor(s.answers, Boolean(user), features);
    const i = Math.max(0, list.findIndex((x) => x.id === s.step));
    if (!list[i].valid(s.answers)) return;
    setDirection('forward');
    if (i === list.length - 1) save({ step: 'done', completed: true });
    else save({ step: list[i + 1].id });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [user, save, features]);

  const goBack = () => {
    if (index === 0) return;
    setDirection('back');
    save({ step: steps[index - 1].id });
  };

  // Lets a click register visually before the next question slides in.
  const advance = useCallback(() => setTimeout(goNext, 280), [goNext]);

  // Keyboard: number keys pick an option, Enter continues.
  useEffect(() => {
    if (mode !== 'flow' || !state || state.completed) return undefined;
    function onKey(e) {
      if (e.metaKey || e.ctrlKey || e.altKey || TYPING_TARGETS.includes(e.target.tagName)) return;
      // On an option, Enter means "continue" (Space still toggles it); other buttons and links keep Enter.
      const onOption = e.target.closest?.('.ob-card, .ob-chip');
      if (e.key === 'Enter' && (onOption || (e.target.tagName !== 'BUTTON' && e.target.tagName !== 'A'))) {
        e.preventDefault();
        goNext();
        return;
      }
      const keys = step?.keys?.(answers);
      if (keys && /^[1-9]$/.test(e.key)) {
        const option = keys.options[Number(e.key) - 1];
        if (option === undefined) return;
        if (keys.field === 'intent') {
          const reset = option !== answers.intent ? { propertyTypes: [], budgetMin: null, budgetMax: null } : {};
          setAnswers({ intent: option, ...reset });
          advance();
        } else {
          setAnswers({ [keys.field]: option });
        }
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, state, step, answers, goNext, advance, setAnswers]);

  if (!loaded || !state) return <Loading />;

  const onEdit = () => {
    setDirection('back');
    setMode('flow');
    save({ step: 'intent', completed: false });
  };

  // ---------- Results ----------
  if (state.completed && user) {
    return (
      <div className="ob-page">
        {isOwnerIntent(answers.intent)
          ? <OwnerResult answers={answers} onEdit={onEdit} />
          : <SeekerResult answers={answers} onEdit={onEdit} setAnswers={setAnswers} />}
      </div>
    );
  }

  // ---------- Saved for later ----------
  if (mode === 'paused') {
    return (
      <div className="ob-page">
        <div className="ob-center card">
          <div className="ob-emoji" aria-hidden="true">💾</div>
          <h1>Your progress is saved</h1>
          <p>
            {user
              ? 'It’s saved to your account. Pick up where you left off on any device. We’ll remind you on the home page.'
              : 'It’s saved in this browser. Create a free account at the end to keep it on every device.'}
          </p>
          <ProgressBar value={progress} label={`${progress}% done`} />
          <div className="actions center">
            <Link className="btn" to="/">Browse properties</Link>
            <button className="btn btn-primary" onClick={() => setMode('flow')}>Keep going</button>
          </div>
        </div>
      </div>
    );
  }

  // ---------- Welcome back ----------
  if (mode === 'resume') {
    return (
      <div className="ob-page">
        <div className="ob-center card">
          <div className="ob-emoji" aria-hidden="true">👋</div>
          <h1>Welcome back{user ? `, ${user.name.split(' ')[0]}` : ''}!</h1>
          <p>You’re {progress}% of the way through. Next up: <strong>{step.title(answers)}</strong></p>
          {!isOwnerIntent(answers.intent) && answers.intent && <p className="ob-sentence">“{describeSearch(answers)}”</p>}
          <ProgressBar value={progress} />
          <div className="actions center">
            <button className="btn" onClick={() => { reset(); setMode('flow'); }}>Start over</button>
            <button className="btn btn-primary" onClick={() => setMode('flow')}>Continue where I left off</button>
          </div>
        </div>
      </div>
    );
  }

  // ---------- Questionnaire ----------
  // Until a path is chosen the remaining steps aren't known, so the first step is never "last".
  const isLast = Boolean(answers.intent) && index === steps.length - 1;
  const owner = isOwnerIntent(answers.intent);
  const continueLabel = step.skipLabel?.(answers)
    || (isLast ? (owner ? 'Build my launch plan' : 'Show my matches') : 'Continue');
  const subtitle = step.subtitle?.(answers);

  return (
    <div className="ob-page">
      <div className="ob-shell">
        <div className="ob-main">
          <div className="ob-topbar">
            <button className="btn btn-ghost btn-sm" onClick={goBack} disabled={index === 0} aria-label="Previous question">← Back</button>
            <ProgressBar value={answers.intent ? Math.max(progress, 4) : 4} />
            <span className="ob-stepcount">Step {index + 1}{answers.intent ? ` of ${steps.length}` : ''}</span>
          </div>

          <div key={step.id} className={`ob-step ob-${direction}`}>
            <h1>{step.title(answers)}</h1>
            {subtitle && <p className="ob-sub">{subtitle}</p>}
            {step.account
              ? <AccountStep answers={answers} />
              : <step.Component answers={answers} set={setAnswers} advance={advance} />}
          </div>

          {!step.account && (
            <div className="ob-actions">
              <button className="btn btn-primary btn-lg" disabled={!step.valid(answers)} onClick={goNext}>
                {continueLabel} <span aria-hidden="true">→</span>
              </button>
              <span className="ob-enter">or press <kbd>Enter ↵</kbd></span>
            </div>
          )}

          <div className="ob-footer">
            <SaveStatus status={saveStatus} signedIn={Boolean(user)} />
            {answers.intent && (
              <button className="btn btn-link" onClick={() => setMode('paused')}>Save &amp; finish later</button>
            )}
          </div>
        </div>

        <div className="ob-side">
          {!answers.intent ? <WelcomePanel /> : owner ? <OwnerPanel answers={answers} user={user} /> : <SeekerPanel answers={answers} />}
        </div>
      </div>
    </div>
  );
}

function ProgressBar({ value, label }) {
  return (
    <div className="ob-progress" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} aria-label="Progress">
      <div style={{ width: `${value}%` }} />
      {label && <span>{label}</span>}
    </div>
  );
}

function SaveStatus({ status, signedIn }) {
  const text = {
    saving: 'Saving…',
    saved: '✓ Saved to your account',
    local: '✓ Saved in this browser',
    error: signedIn ? 'Saved in this browser (couldn’t reach the server)' : '',
  }[status];
  return <span className={`ob-save ob-save-${status}`} aria-live="polite">{text || ''}</span>;
}

function AccountStep({ answers }) {
  const { register } = useAuth();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const role = answers.intent === 'agent' ? 'agent' : answers.intent === 'list' ? 'landlord' : 'seeker';

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const f = Object.fromEntries(new FormData(e.currentTarget));
    try {
      // Once signed in, the page carries these answers into the account and shows the results.
      await register({ ...f, role, businessName: answers.businessName || undefined });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <form className="form ob-account" onSubmit={submit}>
      <div className="row">
        <label>Full name<input name="name" required minLength={2} autoComplete="name" /></label>
        <label>Phone number<input name="phone" required placeholder="08031234567" autoComplete="tel" /></label>
      </div>
      <label>Email<input type="email" name="email" required autoComplete="email" /></label>
      <label>Password<input type="password" name="password" required minLength={8} autoComplete="new-password" placeholder="At least 8 characters" /></label>
      <ErrorText error={error} />
      <button className="btn btn-primary btn-lg" disabled={busy}>
        {busy ? 'Creating your account…' : isOwnerIntent(answers.intent) ? 'Create account & see my plan →' : 'Create account & see my matches →'}
      </button>
      <p className="fine">
        Already have an account? <Link to="/login?next=/welcome">Sign in</Link> and we’ll bring your answers with you.
      </p>
    </form>
  );
}
