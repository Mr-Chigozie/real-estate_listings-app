import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Empty, ErrorText, Loading } from '../components/ui.jsx';

export default function Messages() {
  const [params, setParams] = useSearchParams();
  const [threads, setThreads] = useState(null);
  const listingId = params.get('listing');
  const otherId = params.get('with');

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
            <Conversation key={`${listingId}-${otherId}`} listingId={listingId} otherId={otherId} onSent={loadThreads} />
          ) : (
            <Empty>Select a conversation.</Empty>
          )}
        </section>
      </div>
    </>
  );
}

function Conversation({ listingId, otherId, onSent }) {
  const { user } = useAuth();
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

  return (
    <>
      <div className="conversation-head">
        <strong>{data.other?.name}</strong>
        {data.listing && <Link to={`/listings/${data.listing.id}`} className="fine">{data.listing.title}</Link>}
      </div>
      <div className="bubbles">
        {data.messages.map((m) => (
          <div key={m.id} className={`bubble ${m.sender_id === user.id ? 'mine' : ''}`}>
            <p className="prewrap">{m.body}</p>
            <span className="fine">{new Date(m.created_at).toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' })}</span>
          </div>
        ))}
        <div ref={endRef} />
      </div>
      <p className="fine safety-inline">Never send money before inspecting. Report anyone who asks for an upfront "inspection fee".</p>
      <form className="composer" onSubmit={send}>
        <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a message…" maxLength={2000} />
        <button className="btn btn-primary">Send</button>
      </form>
      <ErrorText error={error} />
    </>
  );
}
