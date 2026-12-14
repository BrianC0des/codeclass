import { useState } from 'react';
import { api } from '../api.js';
import { Alert, Empty, IconButton, fmtDate, useConfirm } from '../components.jsx';

const initials = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'P';

// Class announcements. Professors can write and delete; students read.
export function Posts({ roomId, posts, canPost = false, author = '', onChanged }) {
  const askConfirm = useConfirm();
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const publish = async (e) => {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    setError('');
    try {
      await api.createPost(roomId, body.trim());
      setBody('');
      onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (post) => {
    if (!(await askConfirm({ title: 'Delete this announcement?', message: 'Students will no longer see it.', confirmLabel: 'Delete', tone: 'danger' }))) return;
    try { await api.deletePost(roomId, post.post_id); onChanged(); } catch (err) { setError(err.message); }
  };

  return (
    <div className="stack stream-stack">
      <Alert>{error}</Alert>
      {canPost && (
        <form className="announcement-composer" onSubmit={publish}>
          <span className="avatar stream-avatar" aria-hidden="true">{initials(author)}</span>
          <textarea rows={1} aria-label="New announcement" placeholder="Announce something to your class" value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} />
          <button className="btn btn-primary" disabled={busy || !body.trim()}>{busy ? 'Posting…' : 'Post'}</button>
        </form>
      )}
      {posts.length === 0 ? (
        <div className="stream-empty"><Empty title="No announcements yet">Class updates will appear here.</Empty></div>
      ) : (
        <div className="stream-posts">
        {posts.map((post) => (
          <article className="post" key={post.post_id}>
            <span className="avatar stream-avatar" aria-hidden="true">{initials(post.author)}</span>
            <div className="post-content">
              <div className="post-head">
                <div>
                  <strong>{post.author}</strong>
                  <small>{fmtDate(post.created_at)}</small>
                </div>
                {canPost && <IconButton name="trash" label="Delete announcement" onClick={() => remove(post)} />}
              </div>
              <p>{post.body}</p>
            </div>
          </article>
        ))}
        </div>
      )}
    </div>
  );
}
