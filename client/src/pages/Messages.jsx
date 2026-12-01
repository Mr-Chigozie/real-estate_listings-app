import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { OfferCard, OfferForm } from '../components/Offers.jsx';
import { Empty, ErrorText, Loading, Modal } from '../components/ui.jsx';
import { useSettings } from '../settings.jsx';

export default function Messages() {
  const [params, setParams] = useSearchParams();
  const [threads, setThreads] = useState(null);
  const listingId = params.get('listing');
  const otherId = params.get('with');

  // "Make an offer" on a listing links here with offer=1: open the form once, then drop the flag
  // from the address so a reload or a later visit doesn't pop the form open again.
  const [openOffer] = useState(() => params.get('offer') === '1');
  useEffect(() => {
    if (params.get('offer')) {
      const next = new URLSearchParams(params);
      next.delete('offer');
      setParams(next, { replace: true });
    }
  }, [params, setParams]);

  const loadThreads = useCallback(() => api('/messages/threads').then((d) => setThreads(d.threads)), []);
  useEffect(() => { loadThreads(); }, [loadThreads, listingId, otherId]);

  return (
    <>
      <h1>Messages</h1>
      <div className="messages">
        <aside className="threads">
          {!threads ? <Loading /> : threads.length === 0 ? <Empty>No conversations yet.</Empty> : threads.map((t) => {
            const active = String(t.listing_id) === listingId && String(t.other_id) === otherId;
            return (
              <button key={`${t.listing_id}-${t.other_id}`} className={`thread ${active ? 'active' : ''}`}
                onClick={() => setParams({ listing: t.listing_id, with: t.other_id })}>
                <strong>{t.other_name}</strong>
                {t.unread > 0 && <span className="pill">{t.unread}</span>}
                <span className="fine">{t.listing_title}</span>
              </button>
            );
          })}
        </aside>
        <section className="conversation">
          {listingId && otherId ? (
            <Conversation key={`${listingId}-${otherId}`} listingId={listingId} otherId={otherId} onSent={loadThreads}
              openOffer={openOffer} />
          ) : (
            <Empty>Select a conversation.</Empty>
          )}
        </section>
      </div>
    </>
  );
}

function Conversation({ listingId, otherId, onSent, openOffer }) {
  const { user } = useAuth();
  const { features, site } = useSettings();
  // null | { counterTo?: offer } — the offer form, for a new offer or a counter-offer.
  const [offerForm, setOfferForm] = useState(openOffer ? {} : null);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const endRef = useRef(null);

  const load = useCallback(
    () => api(`/messages/thread?listingId=${listingId}&with=${otherId}`).then(setData).catch((e) => setError(e.message)),
    [listingId, otherId],
  );
  useEffect(() => {
    load();
    const timer = setInterval(load, 15000);
    return () => clearInterval(timer);
  }, [load]);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [data?.messages.length]);

  async function send(e) {
    e.preventDefault();
    if (!text.trim()) return;
    setError('');
    try {
      await api('/messages', { method: 'POST', body: { listingId: Number(listingId), recipientId: Number(otherId), body: text } });
      setText('');
      await load();
      onSent();
    } catch (err) {
      setError(err.message);
    }
  }

  if (!data) return error ? <ErrorText error={error} /> : <Loading />;

  const refresh = () => { load(); onSent(); };
  const firstOfferMessage = {};
  for (const m of data.messages) if (m.offer && !(m.offer.id in firstOfferMessage)) firstOfferMessage[m.offer.id] = m.id;
  // Only the renter/buyer starts offers; the advertiser answers or counters them.
  const canOffer = features.offers && data.listing && data.listing.owner_id !== user.id;

  return (
    <>
      <div className="conversation-head">
        <strong>{data.other?.name}</strong>
        {data.listing && <Link to={`/listings/${data.listing.id}`} className="fine">{data.listing.title}</Link>}
      </div>
      <div className="bubbles">
        {data.messages.map((m) => {
          // The message that made an offer shows the full card; later replies to it are plain notes.
          const card = m.offer && m.sender_id === m.offer.senderId && firstOfferMessage[m.offer.id] === m.id;
          return (
            <div key={m.id} className={`bubble ${m.sender_id === user.id ? 'mine' : ''} ${card ? 'bubble-offer' : ''}`}>
              {card ? (
                <OfferCard offer={m.offer} listing={data.listing} viewerId={user.id} onChanged={refresh}
                  onCounter={(offer) => setOfferForm({ counterTo: offer })} />
              ) : (
                <p className={`prewrap ${m.offer ? 'offer-note' : ''}`}>{m.body}</p>
              )}
              <span className="fine">{new Date(m.created_at).toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' })}</span>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>
      <p className="fine safety-inline">
        Keep the conversation here. Never send money before inspecting, and only pay an inspection fee through {site.name}.
      </p>
      <form className="composer" onSubmit={send}>
        <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a message…" maxLength={2000} />
        <div className="stack">
          <button className="btn btn-primary">Send</button>
          {canOffer && <button type="button" className="btn btn-sm" onClick={() => setOfferForm({})}>Make an offer</button>}
        </div>
      </form>
      <ErrorText error={error} />
      {offerForm && (
        <Modal title={offerForm.counterTo ? 'Counter-offer' : 'Make an offer'} onClose={() => setOfferForm(null)}>
          <OfferForm listing={data.listing} counterTo={offerForm.counterTo}
            onDone={() => { setOfferForm(null); refresh(); }} />
        </Modal>
      )}
    </>
  );
}
