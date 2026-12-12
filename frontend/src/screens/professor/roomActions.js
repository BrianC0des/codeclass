import { api } from '../../api.js';

// Both ask first and resolve to true only when the change was made.
export async function toggleArchive(askConfirm, room) {
  const archived = Number(room.is_archived) === 1;
  const ok = await askConfirm(archived
    ? { title: `Restore ${room.name}?`, message: 'It moves back to your classes and students can join again.', confirmLabel: 'Restore class' }
    : { title: `Archive ${room.name}?`, message: 'Students keep their results but nobody can join. You can restore it later.', confirmLabel: 'Archive class' });
  if (!ok) return false;
  await api.archiveRoom(room.room_id, !archived);
  return true;
}

export async function deleteClass(askConfirm, room) {
  const res = await askConfirm({
    title: `Delete ${room.name}?`,
    message: 'This removes its challenges, submissions and grades for good. Archive the class instead if you may need them.',
    confirmLabel: 'Delete class',
    tone: 'danger',
    withReason: true,
  });
  if (!res) return false;
  await api.deleteRoom(room.room_id, res.reason);
  return true;
}
