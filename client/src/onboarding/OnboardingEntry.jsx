import { Link } from 'react-router-dom';
import { answersToParams, describeSearch, isOwnerIntent } from './options.js';
import { stepsFor } from './steps.jsx';
import { useSettings } from '../settings.jsx';
import { useOnboardingSnapshot } from './useOnboarding.js';
import './onboarding.css';

// Home-page card that adapts to where the visitor is in the questionnaire.
export function OnboardingEntry({ signedIn }) {
  const snapshot = useOnboardingSnapshot();
  const { features } = useSettings();
  if (snapshot === undefined) return null;

  const answers = snapshot?.answers || {};

  if (!answers.intent) {
    return (
      <div className="ob-entry">
        <div className="ob-entry-text">
          <span aria-hidden="true">✨</span>
          <div>
            <strong>New here? Let us do the searching.</strong>
            <p>Answer a few quick questions and we’ll find homes that fit, or get your listings ready in minutes.</p>
          </div>
        </div>
        <Link className="btn btn-primary" to="/welcome">Get started · 1 min</Link>
      </div>
    );
  }

  if (!snapshot.completed) {
    const steps = stepsFor(answers, signedIn, features);
    const index = Math.max(0, steps.findIndex((s) => s.id === snapshot.step));
    const progress = Math.round((index / steps.length) * 100);
    return (
      <div className="ob-entry">
        <div className="ob-entry-text">
          <span aria-hidden="true">👋</span>
          <div>
            <strong>Pick up where you left off</strong>
            <p>You’re {progress}% through. Next up: {steps[index].title(answers)}</p>
          </div>
        </div>
        <div className="ob-progress" aria-hidden="true"><div style={{ width: `${Math.max(progress, 4)}%` }} /></div>
        <Link className="btn btn-primary" to="/welcome">Continue</Link>
      </div>
    );
  }

  if (isOwnerIntent(answers.intent)) {
    return (
      <div className="ob-entry">
        <div className="ob-entry-text">
          <span aria-hidden="true">🚀</span>
          <div>
            <strong>Your launch plan</strong>
            <p>Track verification, your first listing and your plan in one place.</p>
          </div>
        </div>
        <Link className="btn" to="/welcome">View my plan</Link>
      </div>
    );
  }

  return (
    <div className="ob-entry">
      <div className="ob-entry-text">
        <span aria-hidden="true">🎯</span>
        <div>
          <strong>Your matches</strong>
          <p>{describeSearch(answers)}</p>
        </div>
      </div>
      <div className="actions">
        <Link className="btn btn-sm" to="/welcome?edit=1">Edit</Link>
        <Link className="btn btn-primary btn-sm" to={`/?${answersToParams(answers)}`}>Show my matches</Link>
      </div>
    </div>
  );
}
