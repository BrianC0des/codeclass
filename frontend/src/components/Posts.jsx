import { useState } from 'react';
import { api } from '../api.js';
import { Alert, Empty, fmtDate, useConfirm } from '../components.jsx';

const initials = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'P';

// Class announcements. Professors publish; everyone in the class can discuss them.
export function Posts({ roomId, posts, canPost = false, author = '', viewer = '', onChanged }) {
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
                {canPost && <button className="btn btn-ghost sm" onClick={() => remove(post)}>Delete</button>}
              </div>
              <p>{post.body}</p>
              <CommentThread roomId={roomId} post={post} viewer={viewer} onChanged={onChanged} onError={setError} />
            </div>
          </article>
        ))}
        </div>
      )}
    </div>
  );
}

function CommentThread({ roomId, post, viewer, onChanged, onError }) {
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    onError('');
    try {
      await api.createPostComment(roomId, post.post_id, body.trim());
      setBody('');
      onChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (comment) => {
    onError('');
    try {
      await api.deletePostComment(roomId, post.post_id, comment.comment_id);
      onChanged();
    } catch (err) {
      onError(err.message);
    }
  };

  return (
    <div className="comments">
      {(post.comments || []).map((comment) => (
        <div className="comment" key={comment.comment_id}>
          <span className="avatar comment-avatar" aria-hidden="true">{initials(comment.author)}</span>
          <div>
            <div className="comment-meta">
              <strong>{comment.author}</strong>
              <small>{fmtDate(comment.created_at)}</small>
              {comment.can_delete && <button type="button" onClick={() => remove(comment)}>Delete</button>}
            </div>
            <p>{comment.body}</p>
          </div>
        </div>
      ))}
      <form className="comment-composer" onSubmit={submit}>
        <span className="avatar comment-avatar" aria-hidden="true">{initials(viewer)}</span>
        <input aria-label={`Comment on announcement by ${post.author}`} placeholder="Add a class comment" value={body} onChange={(e) => setBody(e.target.value)} maxLength={1000} />
        <button className="btn btn-ghost sm" disabled={busy || !body.trim()}>{busy ? 'Posting…' : 'Comment'}</button>
      </form>
    </div>
  );
}
