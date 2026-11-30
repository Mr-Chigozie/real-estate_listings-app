import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ListingCard } from '../components/ListingCard.jsx';
import { ResultsMap } from '../components/Map.jsx';
import { OnboardingEntry } from '../onboarding/OnboardingEntry.jsx';
import { useSettings } from '../settings.jsx';
import { Empty, ErrorText, Loading } from '../components/ui.jsx';
import { FURNISHING, NIGERIAN_STATES, PROPERTY_TYPES, RENT_PERIODS } from '../format.js';

const FILTER_KEYS = ['type', 'state', 'q', 'lga', 'propertyType', 'furnishing', 'period', 'minPrice', 'maxPrice', 'beds', 'verifiedOnly', 'direct', 'sort'];

export default function Home() {
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const { features, listings: rules } = useSettings();
  const [data, setData] = useState(null);
  // Several states/areas/types at once only come from the questionnaire's "Show my matches".
  const personalised = ['state', 'q', 'propertyType'].some((k) => params.get(k)?.includes(','));
  const [error, setError] = useState('');
  const page = Number(params.get('page') || 1);
  // LGA options follow the state picked in the form, before Search is pressed.
  const [stateSel, setStateSel] = useState(params.get('state') || '');
  const [listingType, setListingType] = useState(params.get('type') || '');
  const [lgas, setLgas] = useState([]);

  useEffect(() => {
    setStateSel(params.get('state') || '');
    setListingType(params.get('type') || '');
  }, [params]);

  useEffect(() => {
    api(`/listings/locations${stateSel ? `?state=${encodeURIComponent(stateSel)}` : ''}`)
      .then((d) => setLgas(d.lgas))
      .catch(() => setLgas([]));
  }, [stateSel]);

  const mapView = params.get('view') === 'map';
  const [mapData, setMapData] = useState(null);

  useEffect(() => {
    setError('');
    if (mapView) {
      setMapData(null);
      api(`/listings/map?${params.toString()}`).then(setMapData).catch((err) => setError(err.message));
    } else {
      api(`/listings?${params.toString()}`).then(setData).catch((err) => setError(err.message));
    }
  }, [params, mapView]);

  function setView(view) {
    const next = new URLSearchParams(params);
    next.delete('page');
    if (view === 'map') next.set('view', 'map'); else next.delete('view');
    setParams(next);
  }

  function onSearch(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const next = new URLSearchParams();
    for (const key of FILTER_KEYS) {
      const value = form.get(key);
      // Leave the default sort out of the URL so "More filters" only opens for real filters.
      if (value && !(key === 'sort' && value === 'fresh')) next.set(key, value);
    }
    if (mapView) next.set('view', 'map');
    setParams(next);
  }

  function goToPage(p) {
    const next = new URLSearchParams(params);
    next.set('page', p);
    setParams(next);
    window.scrollTo(0, 0);
  }

  const totalPages = data ? Math.ceil(data.total / data.pageSize) : 1;

  return (
    <>
      <section className="hero">
        <h1>Find a home without the guesswork.</h1>
        <p>
          Advertisers are ID-checked, listings are re-confirmed every {rules.freshnessDays} days, and every fee is shown before you inspect.
        </p>
        <form className="search" onSubmit={onSearch} key={params.toString()}>
          <select name="type" defaultValue={params.get('type') || ''} aria-label="Listing type" onChange={(e) => setListingType(e.target.value)}>
            <option value="">Rent or buy</option>
            <option value="rent">Rent</option>
            <option value="sale">Buy</option>
            <option value="shortlet">Shortlet</option>
          </select>
          <select name="state" defaultValue={params.get('state') || ''} aria-label="State" onChange={(e) => setStateSel(e.target.value)}>
            <option value="">All states</option>
            {NIGERIAN_STATES.map((s) => <option key={s}>{s}</option>)}
          </select>
          <input name="q" placeholder="Area or city, e.g. Yaba, Gwarinpa" defaultValue={params.get('q') || ''} />
          <button className="btn btn-primary">Search</button>

          <details className="more-filters" open={FILTER_KEYS.slice(3).some((k) => params.get(k))}>
            <summary>More filters</summary>
            <div className="filter-grid">
              <select name="lga" key={stateSel} defaultValue={stateSel === (params.get('state') || '') ? params.get('lga') || '' : ''} aria-label="LGA or city">
                <option value="">{stateSel ? `Any LGA / city in ${stateSel}` : 'Any LGA / city'}</option>
                {params.get('lga') && !lgas.some((o) => o.name === params.get('lga')) && stateSel === (params.get('state') || '') && (
                  <option value={params.get('lga')}>{params.get('lga')}</option>
                )}
                {lgas.map((o) => <option key={o.name} value={o.name}>{o.name} ({o.count})</option>)}
              </select>
              <select name="propertyType" defaultValue={params.get('propertyType') || ''} aria-label="Property type">
                <option value="">Any property type</option>
                {Object.entries(PROPERTY_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <input name="minPrice" type="number" min="0" placeholder="Min price (₦)" defaultValue={params.get('minPrice') || ''} />
              <input name="maxPrice" type="number" min="0" placeholder="Max price (₦)" defaultValue={params.get('maxPrice') || ''} />
              <select name="beds" defaultValue={params.get('beds') || ''} aria-label="Bedrooms">
                <option value="">Any bedrooms</option>
                {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}+ bedrooms</option>)}
              </select>
              <select name="furnishing" defaultValue={params.get('furnishing') || ''} aria-label="Furnishing">
                <option value="">Any furnishing</option>
                {Object.entries(FURNISHING).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              {(listingType === '' || listingType === 'rent') && (
                <select name="period" defaultValue={params.get('period') || ''} aria-label="Rent period">
                  <option value="">Yearly or monthly rent</option>
                  {Object.entries(RENT_PERIODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              )}
              <select name="sort" defaultValue={params.get('sort') || 'fresh'} aria-label="Sort">
                <option value="fresh">Most recently confirmed</option>
                <option value="newest">Newest</option>
                <option value="price_asc">Price: low to high</option>
                <option value="price_desc">Price: high to low</option>
              </select>
              <label className="check">
                <input type="checkbox" name="verifiedOnly" value="1" defaultChecked={Boolean(params.get('verifiedOnly'))} />
                Authority-verified only
              </label>
              <label className="check">
                <input type="checkbox" name="direct" value="1" defaultChecked={Boolean(params.get('direct'))} />
                No agency fee (direct from landlord)
              </label>
            </div>
          </details>
        </form>
        <div className="hero-shortcuts">
          <Link to="/?direct=1" className={params.get('direct') ? 'active' : ''}>🏠 No agency fee: direct from landlords</Link>
        </div>
      </section>

      {personalised ? (
        <div className="notice notice-ok row-between">
          <span>🎯 Showing your personalised matches from the questionnaire.</span>
          <span className="actions">
            <Link to="/welcome?edit=1">Edit preferences</Link>
            <Link to="/">Clear</Link>
          </span>
        </div>
      ) : (
        features.onboarding && <OnboardingEntry signedIn={Boolean(user)} />
      )}

      <div className="row-between results-bar">
        <span />
        <div className="view-toggle" role="group" aria-label="Show results as">
          <button type="button" aria-pressed={!mapView} onClick={() => setView('list')}>List</button>
          <button type="button" aria-pressed={mapView} onClick={() => setView('map')}>Map</button>
        </div>
      </div>

      <ErrorText error={error} />
      {mapView && !mapData && !error && <Loading />}
      {mapView && mapData && (
        <>
          <p className="result-count">
            {mapData.points.length} of {mapData.total} matching {mapData.total === 1 ? 'property has' : 'properties have'} a map pin.
            Areas are approximate (about 1 km).
          </p>
          <ResultsMap points={mapData.points} />
        </>
      )}
      {!mapView && !data && !error && <Loading />}
      {!mapView && data && (
        <>
          <p className="result-count">{data.total} {data.total === 1 ? 'property' : 'properties'} available</p>
          {data.listings.length === 0 ? (
            <Empty>No listings match your search. Try a wider area or fewer filters.</Empty>
          ) : (
            <div className="grid">
              {data.listings.map((l) => <ListingCard key={l.id} listing={l} />)}
            </div>
          )}
          {totalPages > 1 && (
            <div className="pager">
              <button className="btn btn-sm" disabled={page <= 1} onClick={() => goToPage(page - 1)}>Previous</button>
              <span>Page {page} of {totalPages}</span>
              <button className="btn btn-sm" disabled={page >= totalPages} onClick={() => goToPage(page + 1)}>Next</button>
            </div>
          )}
        </>
      )}
    </>
  );
}
