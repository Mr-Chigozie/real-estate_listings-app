import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { LocationPicker } from '../components/Map.jsx';
import { ErrorText, Loading, Status } from '../components/ui.jsx';
import { AUTHORITY_TYPES, FURNISHING, NIGERIAN_STATES, PROPERTY_TYPES, TITLE_DOCUMENTS, naira } from '../format.js';
import { useSettings } from '../settings.jsx';

const PERIODS = {
  rent: [['year', 'per year'], ['month', 'per month']],
  sale: [['total', 'total price']],
  shortlet: [['night', 'per night']],
};

const EMPTY = {
  title: '', description: '', listingType: 'rent', propertyType: 'flat', bedrooms: 1, bathrooms: 1, furnishing: '', titleDocument: '',
  state: 'Lagos', city: '', area: '', address: '', lat: null, lng: null, price: '', pricePeriod: 'year',
  agencyFee: 0, legalFee: 0, cautionDeposit: 0, serviceCharge: 0, inspectionFee: 0, otherCharges: [],
};

// The onboarding launch plan links here with ?type=&state=&propertyType=.
function prefilled(params) {
  const form = { ...EMPTY };
  const type = params.get('type');
  if (PERIODS[type]) Object.assign(form, { listingType: type, pricePeriod: PERIODS[type][0][0] });
  if (NIGERIAN_STATES.includes(params.get('state'))) form.state = params.get('state');
  if (PROPERTY_TYPES[params.get('propertyType')]) form.propertyType = params.get('propertyType');
  return form;
}

function fromListing(l) {
  return {
    title: l.title, description: l.description, listingType: l.listing_type, propertyType: l.property_type,
    bedrooms: l.bedrooms, bathrooms: l.bathrooms, furnishing: l.furnishing || '', titleDocument: l.title_document || '', state: l.state, city: l.city, area: l.area, address: l.address,
    lat: l.lat ?? null, lng: l.lng ?? null,
    price: l.price, pricePeriod: l.price_period, agencyFee: l.agency_fee, legalFee: l.legal_fee,
    cautionDeposit: l.caution_deposit, serviceCharge: l.service_charge, inspectionFee: l.inspection_fee || 0, otherCharges: l.other_charges || [],
  };
}

export default function ListingForm() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { features, inspectionFees } = useSettings();
  const [form, setForm] = useState(() => (id ? null : prefilled(params)));
  const [listing, setListing] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [authorityReset, setAuthorityReset] = useState(false);
  const [lgaOptions, setLgaOptions] = useState([]);

  // Suggest LGA/city names already used in the chosen state, so the search filter stays consistent.
  const formState = form?.state;
  useEffect(() => {
    if (!formState) return;
    api(`/listings/locations?state=${encodeURIComponent(formState)}`).then((d) => setLgaOptions(d.lgas)).catch(() => setLgaOptions([]));
  }, [formState]);

  useEffect(() => {
    if (!id) return;
    api(`/listings/${id}`)
      .then((d) => {
        if (!d.isOwner) throw new Error('You can only edit your own listings');
        setListing(d.listing);
        setForm(fromListing(d.listing));
      })
      .catch((err) => setError(err.message));
  }, [id]);

  if (error && !form) return <ErrorText error={error} />;
  if (!form) return <Loading />;

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const setType = (e) => {
    const listingType = e.target.value;
    setForm((f) => ({ ...f, listingType, pricePeriod: PERIODS[listingType][0][0] }));
  };
  const setCharge = (i, key, value) =>
    setForm((f) => ({ ...f, otherCharges: f.otherCharges.map((c, j) => (j === i ? { ...c, [key]: value } : c)) }));

  const fees = ['price', 'agencyFee', 'legalFee', 'cautionDeposit', 'serviceCharge'];
  const total = fees.reduce((s, k) => s + Number(form[k] || 0), 0) +
    form.otherCharges.reduce((s, c) => s + Number(c.amount || 0), 0);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const payload = {
      ...form,
      ...(form.propertyType === 'land' && { furnishing: '' }),
      // The title field only applies to sales and land.
      ...(!(form.listingType === 'sale' || form.propertyType === 'land') && { titleDocument: '' }),
    };
    try {
      if (id) {
        const res = await api(`/listings/${id}`, { method: 'PUT', body: payload });
        if (res.priceStatus === 'held') {
          setError('Saved, but the new price is far below similar listings, so the listing is on hold for a moderator. If it was a typo, correct it and save again.');
          setBusy(false);
          window.scrollTo(0, 0);
          return;
        }
        if (res.authorityReset) {
          // Stay here so the owner can upload proof for the new location.
          const d = await api(`/listings/${id}`);
          setListing(d.listing);
          setAuthorityReset(true);
          setBusy(false);
          window.scrollTo(0, 0);
          return;
        }
        navigate(`/listings/${id}`);
      } else {
        const res = await api('/listings', { method: 'POST', body: payload });
        navigate(`/listings/${res.id}/edit?created=1${res.priceHeld ? "&held=1" : ""}`);
      }
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="narrow">
      <h1>{id ? 'Edit listing' : 'Post a property'}</h1>
      {!id && user.identity_status !== 'verified' && (
        <div className="notice">
          Your listing will be saved and go live once your identity is verified.{' '}
          <Link to="/account">Verify your ID</Link>
        </div>
      )}
      {id && params.get('created') && (
        <div className="notice notice-ok">Listing saved. Add photos and proof of authority below to build trust.</div>
      )}
      {id && params.get('held') && (
        <div className="notice">
          Your listing is on hold because its price is far below similar listings nearby. If that’s a typo, correct the
          price below and save: it goes live straight away. Otherwise a moderator will review it shortly.
        </div>
      )}
      {authorityReset && (
        <div className="notice">
          Changes saved. Because the property's location changed, its "Authority verified" check has been reset.
          Upload proof of authority for the new location below to get the badge back.
        </div>
      )}

      <form className="form card pad" onSubmit={submit}>
        <h2>The property</h2>
        <div className="row">
          <label>Listing type
            <select value={form.listingType} onChange={setType}>
              <option value="rent">For rent</option>
              <option value="sale">For sale</option>
              <option value="shortlet">Shortlet</option>
            </select>
          </label>
          <label>Property type
            <select value={form.propertyType} onChange={set('propertyType')}>
              {Object.entries(PROPERTY_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
        </div>
        <label>Title<input value={form.title} onChange={set('title')} required minLength={10} maxLength={160}
          placeholder="e.g. Newly built 2-bedroom flat in Lekki Phase 1" /></label>
        <label>Description<textarea rows={6} value={form.description} onChange={set('description')} required minLength={30}
          placeholder="Condition, power and water supply, parking, security, who the property suits…" /></label>
        <div className="row">
          <label>Bedrooms<input type="number" min="0" max="50" value={form.bedrooms} onChange={set('bedrooms')} /></label>
          <label>Bathrooms<input type="number" min="0" max="50" value={form.bathrooms} onChange={set('bathrooms')} /></label>
          {form.propertyType !== 'land' && (
            <label>Furnishing
              <select value={form.furnishing} onChange={set('furnishing')}>
                <option value="">Not specified</option>
                {Object.entries(FURNISHING).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
          )}
        </div>

        {(form.listingType === 'sale' || form.propertyType === 'land') && (
          <label>Title document
            <select value={form.titleDocument} onChange={set('titleDocument')} required>
              <option value="" disabled>Choose the title this property has</option>
              {Object.entries(TITLE_DOCUMENTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <span className="fine">Shown to buyers as “Unverified” until you upload the document below as proof of authority and a moderator checks it.</span>
          </label>
        )}

        <h2>Location</h2>
        <div className="row">
          <label>State
            <select value={form.state} onChange={set('state')}>
              {NIGERIAN_STATES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </label>
          <label>LGA / city<input value={form.city} onChange={set('city')} required placeholder="e.g. Eti-Osa" list="lga-options" />
            <datalist id="lga-options">{lgaOptions.map((o) => <option key={o.name} value={o.name} />)}</datalist>
            <span className="fine">Renters filter by this. Pick an existing name if it fits.</span>
          </label>
        </div>
        <label>Area / neighbourhood<input value={form.area} onChange={set('area')} required placeholder="e.g. Lekki Phase 1" /></label>
        <label>Street address<input value={form.address} onChange={set('address')} required />
          <span className="fine">Only shown to people whose inspection you confirm.</span>
        </label>
        <div className="field">
          <span>Map pin (recommended)</span>
          <LocationPicker lat={form.lat} lng={form.lng} stateName={form.state}
            onChange={(lat, lng) => setForm((f) => ({ ...f, lat, lng }))} />
        </div>

        <h2>Price and every charge</h2>
        <p className="fine">List all fees. Renters see the full move-in total, and undisclosed charges can be reported.</p>
        <div className="row">
          <label>Price (₦)<input type="number" min="1" value={form.price} onChange={set('price')} required /></label>
          <label>Period
            <select value={form.pricePeriod} onChange={set('pricePeriod')}>
              {PERIODS[form.listingType].map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
        </div>
        <div className="row">
          <label>Agency fee (₦)<input type="number" min="0" value={form.agencyFee} onChange={set('agencyFee')} />
            {user.role === 'landlord' && (Number(form.agencyFee) === 0
              ? <span className="fine ok-text">✓ This listing gets the “Direct from landlord · No agency fee” badge.</span>
              : <span className="fine">Set this to ₦0 to get the “Direct from landlord · No agency fee” badge and appear in that filter.</span>)}
          </label>
          <label>Legal / agreement fee (₦)<input type="number" min="0" value={form.legalFee} onChange={set('legalFee')} /></label>
        </div>
        <div className="row">
          <label>Caution deposit (₦)<input type="number" min="0" value={form.cautionDeposit} onChange={set('cautionDeposit')} /></label>
          <label>Service charge (₦)<input type="number" min="0" value={form.serviceCharge} onChange={set('serviceCharge')} /></label>
        </div>
        {features.inspectionFees && (
          <label>Inspection fee (₦, optional)
            <input type="number" min="0" max={inspectionFees.maxAmount} value={form.inspectionFee} onChange={set('inspectionFee')} />
            <span className="fine">
              Charged when someone books a viewing, and held by us until it happens. You get it when the visitor enters your
              check-in code at the property; they get it back if you decline or don’t show. Up to {naira(inspectionFees.maxAmount)}.
            </span>
          </label>
        )}
        {form.otherCharges.map((c, i) => (
          <div className="row" key={i}>
            <label>Other charge<input value={c.label} onChange={(e) => setCharge(i, 'label', e.target.value)} required placeholder="e.g. Estate levy" /></label>
            <label>Amount (₦)
              <span className="inline">
                <input type="number" min="0" value={c.amount} onChange={(e) => setCharge(i, 'amount', e.target.value)} required />
                <button type="button" className="btn btn-sm" aria-label="Remove charge"
                  onClick={() => setForm((f) => ({ ...f, otherCharges: f.otherCharges.filter((_, j) => j !== i) }))}>×</button>
              </span>
            </label>
          </div>
        ))}
        {form.otherCharges.length < 10 && (
          <button type="button" className="btn btn-sm btn-ghost"
            onClick={() => setForm((f) => ({ ...f, otherCharges: [...f.otherCharges, { label: '', amount: 0 }] }))}>
            + Add another charge
          </button>
        )}
        <div className="total-line">Total a renter/buyer pays up front: <strong>{naira(total)}</strong></div>

        <ErrorText error={error} />
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : id ? 'Save changes' : 'Save listing'}</button>
      </form>

      {listing && <PhotoManager listing={listing} />}
      {listing && <AuthorityForm key={listing.authority_status} listing={listing} />}
    </div>
  );
}

function PhotoManager({ listing }) {
  const { maxPhotos } = useSettings().listings;
  const [images, setImages] = useState(listing.images);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function upload(e) {
    const files = [...e.target.files];
    if (!files.length) return;
    setBusy(true);
    setError('');
    try {
      // One request per photo keeps each upload under hosting body-size limits (4.5 MB on Vercel).
      for (const file of files) {
        const form = new FormData();
        form.append('images', file);
        const res = await api(`/listings/${listing.id}/images`, { method: 'POST', form });
        setImages(res.images);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  }

  async function remove(imageId) {
    await api(`/listings/${listing.id}/images/${imageId}`, { method: 'DELETE' });
    setImages((imgs) => imgs.filter((i) => i.id !== imageId));
  }

  return (
    <section className="card pad">
      <h2>Photos</h2>
      <p className="fine">Use real, recent photos of this property (up to {maxPhotos}). The first photo is the cover.</p>
      <div className="photo-grid">
        {images.map((img) => (
          <div key={img.id} className="photo">
            <img src={img.url} alt="" />
            <button className="btn-icon" onClick={() => remove(img.id)} aria-label="Remove photo">×</button>
          </div>
        ))}
      </div>
      <label className="btn">
        {busy ? 'Uploading…' : 'Add photos'}
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={upload} disabled={busy} />
      </label>
      <ErrorText error={error} />
    </section>
  );
}

function AuthorityForm({ listing }) {
  const [status, setStatus] = useState(listing.authority_status);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(`/listings/${listing.id}/authority`, { method: 'POST', form: new FormData(e.currentTarget) });
      setStatus('pending');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card pad">
      <h2>Authority to advertise <Status value={status} /></h2>
      <p className="fine">
        Show that you may advertise this property: title documents if you own it, or a signed mandate or agency agreement
        from the landlord. Listings with verified authority get a badge and rank in the "verified only" filter.
        Documents are only seen by our verification team.
      </p>
      {listing.authority_note && <div className="notice">Reviewer note: {listing.authority_note}</div>}
      {['unverified', 'rejected'].includes(status) && (
        <form className="form" onSubmit={submit}>
          <label>Your relationship to this property
            <select name="authorityType" required>
              {Object.entries(AUTHORITY_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label>Document (image or PDF)<input type="file" name="document" required accept="image/jpeg,image/png,image/webp,application/pdf" /></label>
          <ErrorText error={error} />
          <button className="btn" disabled={busy}>{busy ? 'Uploading…' : 'Submit for verification'}</button>
        </form>
      )}
      {status === 'pending' && <p>Submitted. We'll review it shortly.</p>}
    </section>
  );
}
