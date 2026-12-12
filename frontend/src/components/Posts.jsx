import { useState } from 'react';
import { api } from '../api.js';
import { Alert, Empty, fmtDate, useConfirm } from '../components.jsx';

// Class announcements. Professors can write and delete; students read.
export function Posts({ roomId, posts, canPost = false, onChanged }) {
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
    <div className="stack" style={{ maxWidth: 760 }}>
      <Alert>{error}</Alert>
      {canPost && (
        <form onSubmit={publish}>
          <textarea rows={3} aria-label="New announcement" placeholder="Write an announcement for this class" value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} />
          <div className="form-actions" style={{ marginTop: 8 }}><button className="btn btn-primary" disabled={busy || !body.trim()}>{busy ? 'Posting…' : 'Post'}</button></div>
        </form>
      )}
      <div className="panel">
        {posts.length === 0 && <Empty title="No announcements yet" />}
        {posts.map((post) => (
          <article className="post" key={post.post_id}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span><strong>{post.author}</strong> <small className="muted">{fmtDate(post.created_at)}</small></span>
              {canPost && <button className="text-link" onClick={() => remove(post)}>Delete</button>}
            </div>
            <p>{post.body}</p>
          </article>
        ))}
      </div>
    </div>
  );
}
