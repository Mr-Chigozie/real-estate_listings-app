import { useState } from 'react';
import { NIGERIAN_STATES } from '../format.js';
import {
  BEDS, BUDGETS, CHALLENGES, EXPERIENCE, HOUSEHOLDS, INTENTS, LISTING_TYPE_OPTIONS, PORTFOLIOS,
  POPULAR_STATES, PROPERTY_OPTIONS, PROPERTY_TYPES_FOR_INTENT, READINESS, TIMELINES, WORRIES,
  budgetLabel, describeSearch, isOwnerIntent,
} from './options.js';

// ---------- Building blocks ----------

/** Large selectable cards. Single-select cards show a number for keyboard shortcuts. */
export function ChoiceCards({ options, value, onChange, multi = false, max, columns = 2, showKeys = false, keyStart = 0 }) {
  const selected = (v) => (multi ? (value || []).includes(v) : value === v);
  function toggle(v) {
    if (!multi) return onChange(v);
    const current = value || [];
    if (current.includes(v)) return onChange(current.filter((x) => x !== v));
    if (max && current.length >= max) return onChange([...current.slice(1), v]);
    onChange([...current, v]);
  }
  return (
    <div className={`ob-cards cols-${columns}`} role={multi ? 'group' : 'radiogroup'}>
      {options.map((o, i) => (
        <button
          type="button"
          key={String(o.value)}
          className={`ob-card ${selected(o.value) ? 'selected' : ''}`}
          role={multi ? 'checkbox' : 'radio'}
          aria-checked={selected(o.value)}
          onClick={() => toggle(o.value)}
        >
          {o.icon && <span className="ob-icon" aria-hidden="true">{o.icon}</span>}
          <span className="ob-card-text">
            <span className="ob-card-label">{o.label}</span>
            {o.hint && <span className="ob-card-hint">{o.hint}</span>}
            {o.fix && selected(o.value) && <span className="ob-fix">✓ {o.fix}</span>}
          </span>
          {showKeys && keyStart + i < 9 && <kbd className="ob-key" aria-hidden="true">{keyStart + i + 1}</kbd>}
          <span className="ob-check" aria-hidden="true">✓</span>
        </button>
      ))}
    </div>
  );
}

export function Chips({ options, value, onChange, multi = false, max }) {
  const selected = (v) => (multi ? (value || []).includes(v) : value === v);
  function toggle(v) {
    if (!multi) return onChange(v);
    const current = value || [];
    if (current.includes(v)) return onChange(current.filter((x) => x !== v));
    if (max && current.length >= max) return;
    onChange([...current, v]);
  }
  return (
    <div className="ob-chips">
      {options.map((o) => (
        <button type="button" key={String(o.value)} className={`ob-chip ${selected(o.value) ? 'selected' : ''}`}
          aria-pressed={selected(o.value)} onClick={() => toggle(o.value)}>
          {o.icon && <span aria-hidden="true">{o.icon} </span>}{o.label}
        </button>
      ))}
    </div>
  );
}

function StatePicker({ value = [], onChange, max }) {
  const others = value.filter((s) => !POPULAR_STATES.includes(s));
  const options = [...POPULAR_STATES, ...others].map((s) => ({ value: s, label: s }));
  return (
    <>
      <Chips options={options} value={value} onChange={onChange} multi max={max} />
      <select className="ob-select" value="" aria-label="Add another state"
        onChange={(e) => e.target.value && !value.includes(e.target.value) && value.length < max && onChange([...value, e.target.value])}>
        <option value="">+ Another state…</option>
        {NIGERIAN_STATES.filter((s) => !value.includes(s)).map((s) => <option key={s}>{s}</option>)}
      </select>
      <p className="ob-hint">{value.length}/{max} selected</p>
    </>
  );
}

function TagInput({ value = [], onChange, placeholder, max = 5 }) {
  const [text, setText] = useState('');
  function add() {
    const tag = text.trim().replace(/,$/, '');
    if (tag && !value.some((v) => v.toLowerCase() === tag.toLowerCase()) && value.length < max) onChange([...value, tag]);
    setText('');
  }
  return (
    <div className="ob-tags">
      {value.map((t) => (
        <span key={t} className="ob-tag">
          {t}
          <button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(value.filter((v) => v !== t))}>×</button>
        </span>
      ))}
      {value.length < max && (
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              add();
            } else if (e.key === 'Backspace' && !text && value.length) {
              onChange(value.slice(0, -1));
            }
          }}
          onBlur={add}
          placeholder={value.length ? 'Add another…' : placeholder}
          aria-label="Areas"
          maxLength={60}
        />
      )}
    </div>
  );
}

function Field({ label, children }) {
  return (
    <div className="ob-field">
      <div className="ob-field-label">{label}</div>
      {children}
    </div>
  );
}

// ---------- Steps ----------
// Each step: id, branch ('all' | 'seeker' | 'owner'), title, optional subtitle,
// when (extra condition), valid, skipLabel (Continue label when nothing chosen), keys (number shortcuts).

const AREA_EXAMPLES = {
  Lagos: 'e.g. Lekki, Yaba, Ikeja', FCT: 'e.g. Gwarinpa, Wuse 2, Maitama', Rivers: 'e.g. GRA, Trans-Amadi',
  Oyo: 'e.g. Bodija, Jericho', Ogun: 'e.g. Abeokuta, Mowe', Enugu: 'e.g. Independence Layout',
};

export const STEPS = [
  {
    id: 'intent',
    branch: 'all',
    title: () => 'What brings you to 9jaListings?',
    subtitle: () => 'We’ll tailor everything to you. It takes about a minute, and you can save and come back any time.',
    valid: (a) => Boolean(a.intent),
    keys: () => ({ field: 'intent', options: INTENTS.map((i) => i.value) }),
    Component({ answers, set, advance }) {
      const choose = (intent) => {
        // Answers from a different branch no longer make sense.
        const reset = intent !== answers.intent ? { propertyTypes: [], budgetMin: null, budgetMax: null } : {};
        set({ intent, ...reset });
        advance();
      };
      return (
        <>
          <div className="ob-group-label">I’m looking to…</div>
          <ChoiceCards options={INTENTS.filter((i) => i.group === 'looking')} value={answers.intent} onChange={choose} showKeys />
          <div className="ob-group-label">I’m advertising…</div>
          <ChoiceCards options={INTENTS.filter((i) => i.group === 'advertising')} value={answers.intent} onChange={choose} showKeys keyStart={4} />
        </>
      );
    },
  },

  // ----- Renters, buyers and shortlet guests -----
  {
    id: 'location',
    branch: 'seeker',
    title: (a) => ({
      rent: 'Where would you like to live?',
      buy: 'Where are you looking to buy?',
      shortlet: 'Where are you staying?',
    }[a.intent] || 'Which part of Nigeria interests you?'),
    subtitle: () => 'Pick up to 3 states, then add specific areas if you have them in mind.',
    valid: (a) => a.anywhere || a.states?.length > 0,
    Component({ answers, set }) {
      return (
        <>
          <Field label="States">
            {answers.anywhere ? (
              <p className="ob-hint">Showing properties from every state.</p>
            ) : (
              <StatePicker value={answers.states} onChange={(states) => set({ states })} max={3} />
            )}
            <label className="ob-toggle">
              <input type="checkbox" checked={Boolean(answers.anywhere)} onChange={(e) => set({ anywhere: e.target.checked })} />
              I’m open to anywhere in Nigeria
            </label>
          </Field>
          {!answers.anywhere && answers.states?.length > 0 && (
            <Field label="Particular areas or neighbourhoods? (optional)">
              <TagInput value={answers.areas} onChange={(areas) => set({ areas })}
                placeholder={AREA_EXAMPLES[answers.states[0]] || 'Type an area and press Enter'} />
            </Field>
          )}
        </>
      );
    },
  },
  {
    id: 'propertyType',
    branch: 'seeker',
    title: (a) => (a.intent === 'buy' ? 'What would you like to buy?' : 'What kind of place suits you?'),
    subtitle: () => 'Choose as many as you like.',
    valid: () => true,
    skipLabel: (a) => (a.propertyTypes?.length ? null : 'Any type is fine'),
    Component({ answers, set }) {
      const options = (PROPERTY_TYPES_FOR_INTENT[answers.intent] || PROPERTY_TYPES_FOR_INTENT.explore)
        .map((v) => ({ value: v, ...PROPERTY_OPTIONS[v] }));
      return <ChoiceCards options={options} value={answers.propertyTypes} onChange={(propertyTypes) => set({ propertyTypes })} multi columns={3} />;
    },
  },
  {
    id: 'budget',
    branch: 'seeker',
    when: (a) => Boolean(BUDGETS[a.intent]),
    title: () => 'What’s your budget?',
    subtitle: (a) => ({
      rent: 'Yearly rent only. We’ll show agency, legal and other fees separately, so there are no surprises.',
      buy: 'Purchase price only. We’ll show legal, survey and other fees separately.',
      shortlet: 'Nightly rate only. Any extra charges are shown separately.',
    }[a.intent]),
    valid: () => true,
    skipLabel: (a) => (a.budgetMin || a.budgetMax ? null : 'I’m flexible'),
    Component({ answers, set }) {
      const { options } = BUDGETS[answers.intent];
      const key = (o) => `${o[0]}-${o[1]}`;
      const current = answers.budgetMin || answers.budgetMax ? `${answers.budgetMin || 0}-${answers.budgetMax ?? null}` : null;
      const onlyLand = answers.propertyTypes?.length > 0 && answers.propertyTypes.every((t) => t === 'land' || t === 'commercial');
      return (
        <>
          <ChoiceCards
            options={options.map((o) => ({ value: key(o), label: budgetLabel(o), icon: '₦' }))}
            value={current}
            onChange={(v) => {
              const [min, max] = options.find((o) => key(o) === v);
              set({ budgetMin: min || null, budgetMax: max });
            }}
            columns={3}
          />
          {!onlyLand && answers.intent !== 'shortlet' && (
            <Field label="Bedrooms">
              <Chips options={BEDS} value={answers.beds ?? null} onChange={(beds) => set({ beds })} />
            </Field>
          )}
        </>
      );
    },
  },
  {
    id: 'lifestyle',
    branch: 'seeker',
    when: (a) => a.intent !== 'explore',
    title: (a) => (a.intent === 'buy' ? 'When are you hoping to buy?' : a.intent === 'shortlet' ? 'When is your stay?' : 'When are you planning to move?'),
    subtitle: () => 'This helps advertisers know how soon you need a place.',
    valid: (a) => Boolean(a.timeline),
    keys: () => ({ field: 'timeline', options: TIMELINES.map((t) => t.value) }),
    Component({ answers, set }) {
      return (
        <>
          <ChoiceCards options={TIMELINES} value={answers.timeline} onChange={(timeline) => set({ timeline })} showKeys />
          <Field label="Who is it for? (optional)">
            <Chips options={HOUSEHOLDS} value={answers.household} onChange={(household) => set({ household })} />
          </Field>
        </>
      );
    },
  },
  {
    id: 'worries',
    branch: 'seeker',
    title: () => 'What’s frustrated you most when house-hunting?',
    subtitle: () => 'Pick any. Here’s how we deal with each one.',
    valid: () => true,
    skipLabel: (a) => (a.worries?.length ? null : 'Nothing in particular'),
    Component({ answers, set }) {
      return <ChoiceCards options={WORRIES} value={answers.worries} onChange={(worries) => set({ worries })} multi columns={1} />;
    },
  },
  {
    id: 'alerts',
    branch: 'seeker',
    feature: 'alerts',
    title: () => 'Should we keep watch for you?',
    subtitle: () => 'Good places go fast. We can email you when new listings match.',
    valid: (a) => typeof a.alerts === 'boolean',
    keys: () => ({ field: 'alerts', options: [true, false] }),
    Component({ answers, set }) {
      return (
        <>
          <blockquote className="ob-quote">“{describeSearch(answers)}”</blockquote>
          <ChoiceCards
            options={[
              { value: true, icon: '🔔', label: 'Yes, email me new matches', hint: 'At most one email a day. Turn it off any time.' },
              { value: false, icon: '🔍', label: 'No thanks', hint: 'I’ll search myself' },
            ]}
            value={answers.alerts}
            onChange={(alerts) => set({ alerts })}
            showKeys
          />
        </>
      );
    },
  },

  // ----- Landlords, owners and agents -----
  {
    id: 'portfolio',
    branch: 'owner',
    title: (a) => (a.intent === 'agent' ? 'Tell us about your agency' : 'How many properties do you have to let or sell?'),
    subtitle: (a) => (a.intent === 'agent' ? 'How many listings do you usually manage at once?' : 'Count each flat or plot you’d advertise separately.'),
    valid: (a) => Boolean(a.portfolio),
    keys: () => ({ field: 'portfolio', options: PORTFOLIOS.map((p) => p.value) }),
    Component({ answers, set }) {
      return (
        <>
          <ChoiceCards options={PORTFOLIOS} value={answers.portfolio} onChange={(portfolio) => set({ portfolio })} columns={4} showKeys />
          {answers.intent === 'agent' && (
            <>
              <Field label="Business name (optional)">
                <input className="ob-input" value={answers.businessName || ''} maxLength={150}
                  onChange={(e) => set({ businessName: e.target.value })} placeholder="e.g. Okafor Homes" />
              </Field>
              <Field label="Years in real estate">
                <Chips options={EXPERIENCE} value={answers.experience} onChange={(experience) => set({ experience })} />
              </Field>
            </>
          )}
        </>
      );
    },
  },
  {
    id: 'ownerStates',
    branch: 'owner',
    title: () => 'Where are your properties?',
    subtitle: () => 'Pick up to 5 states.',
    valid: (a) => a.ownerStates?.length > 0,
    Component({ answers, set }) {
      return <StatePicker value={answers.ownerStates} onChange={(ownerStates) => set({ ownerStates })} max={5} />;
    },
  },
  {
    id: 'offer',
    branch: 'owner',
    title: () => 'What do you advertise?',
    subtitle: () => 'Choose all that apply.',
    valid: (a) => a.listingTypes?.length > 0,
    Component({ answers, set }) {
      return (
        <>
          <ChoiceCards options={LISTING_TYPE_OPTIONS} value={answers.listingTypes} onChange={(listingTypes) => set({ listingTypes })} multi columns={3} />
          <Field label="Property types">
            <Chips
              options={Object.entries(PROPERTY_OPTIONS).map(([value, o]) => ({ value, ...o }))}
              value={answers.ownerPropertyTypes}
              onChange={(ownerPropertyTypes) => set({ ownerPropertyTypes })}
              multi
            />
          </Field>
        </>
      );
    },
  },
  {
    id: 'challenges',
    branch: 'owner',
    title: () => 'What slows you down today?',
    subtitle: () => 'Pick any. Here’s how 9jaListings helps.',
    valid: () => true,
    skipLabel: (a) => (a.challenges?.length ? null : 'Nothing right now'),
    Component({ answers, set }) {
      return <ChoiceCards options={CHALLENGES} value={answers.challenges} onChange={(challenges) => set({ challenges })} multi columns={1} />;
    },
  },
  {
    id: 'documents',
    branch: 'owner',
    title: () => 'Let’s get you verified',
    subtitle: () => 'Verified advertisers get badges that renters trust. Here’s what you’ll need.',
    valid: (a) => Boolean(a.hasId && a.hasAuthority),
    Component({ answers, set }) {
      return (
        <>
          <div className="ob-badge-explainer">
            <div><span className="badge badge-ok">✓ ID verified</span><p>Proves you are who you say you are. Your listings go live after this.</p></div>
            <div><span className="badge badge-ok">✓ Authority verified</span><p>Proves you’re allowed to advertise that particular property.</p></div>
          </div>
          <Field label="Do you have a government ID? (NIN slip, passport, driver’s licence or voter’s card)">
            <Chips options={READINESS} value={answers.hasId} onChange={(hasId) => set({ hasId })} />
          </Field>
          <Field label={answers.intent === 'agent'
            ? 'Do you have a signed mandate or agency agreement from your landlords?'
            : 'Do you have title documents (C of O, deed, receipt of purchase)?'}>
            <Chips options={READINESS} value={answers.hasAuthority} onChange={(hasAuthority) => set({ hasAuthority })} />
          </Field>
        </>
      );
    },
  },
];

// features: the site's feature switches; steps tied to a switched-off feature are skipped.
export function stepsFor(answers, signedIn, features = {}) {
  const branch = answers.intent ? (isOwnerIntent(answers.intent) ? 'owner' : 'seeker') : null;
  const steps = STEPS.filter((s) => (s.branch === 'all' || s.branch === branch)
    && (!s.when || s.when(answers))
    && (!s.feature || features[s.feature] !== false));
  if (!signedIn && branch) steps.push(ACCOUNT_STEP);
  return steps;
}

// Rendered by the page (it needs auth); listed here so it counts in the progress bar.
export const ACCOUNT_STEP = {
  id: 'account',
  branch: 'all',
  title: (a) => (isOwnerIntent(a.intent) ? 'Save your launch plan' : 'Save your matches'),
  subtitle: () => 'Create a free account so we can keep your answers and pick up on any device.',
  valid: () => false,
  account: true,
};
