import { useState } from 'react';
import { Icon } from './Icon';
import { Modal, useToast } from './ui';
import { deletePhotosPermanently, detachPhotosFromTrip } from '../lib/photoActions';

export interface PhotoDeleteDone {
  action: 'detach' | 'delete';
  count: number;
}

/**
 * Photo delete confirmation.
 * Trip-linked photos can either be detached from the album (kept as 미분류) or permanently deleted.
 * Unassigned photos only offer permanent deletion.
 */
export default function PhotoDeleteDialog({
  photoIds,
  tripId,
  tripTitle,
  onClose,
  onDone,
}: {
  photoIds: string[];
  tripId: string | null;
  tripTitle?: string;
  onClose: () => void;
  onDone?: (result: PhotoDeleteDone) => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const count = photoIds.length;
  const multi = count > 1;
  const canDetach = !!tripId && count > 0;

  const run = async (action: 'detach' | 'delete') => {
    if (busy || !count) return;
    setBusy(true);
    try {
      if (action === 'detach' && tripId) {
        await detachPhotosFromTrip(photoIds, tripId);
        toast(multi ? `${count}장을 앨범에서 뺐습니다 (미분류로 이동)` : '사진을 앨범에서 뺐습니다 (미분류로 이동)', 'success');
      } else {
        await deletePhotosPermanently(photoIds);
        toast(multi ? `${count}장의 사진을 삭제했습니다` : '사진을 삭제했습니다', 'success');
      }
      onDone?.({ action, count });
      onClose();
    } catch (e) {
      toast('삭제 중 오류: ' + (e as Error).message, 'error');
      setBusy(false);
    }
  };

  return (
    <Modal
      title={multi ? `선택한 ${count}장을 삭제할까요?` : '이 사진을 삭제할까요?'}
      onClose={onClose}
      testId="photo-delete-dialog"
      footer={
        <>
          <button className="btn btn-white" type="button" onClick={onClose} data-testid="delete-cancel-btn" disabled={busy}>
            취소
          </button>
          {canDetach && (
            <button className="btn btn-white" type="button" onClick={() => run('detach')} disabled={busy} data-testid="delete-detach-btn">
              앨범에서 빼기{multi ? ` (${count}장)` : ''}
            </button>
          )}
          <button className="btn btn-danger-solid" type="button" onClick={() => run('delete')} disabled={busy} data-testid="delete-permanent-btn">
            <Icon name="trash" /> 완전 삭제{multi ? ` (${count}장)` : ''}
          </button>
        </>
      }
    >
      <div className="stack">
        {canDetach ? (
          <div>
            <b>앨범에서 빼기</b>는 사진을 지우지 않고 <b>미분류</b>로 옮깁니다. <b>완전 삭제</b>는 기기(IndexedDB)에 저장된 원본과 썸네일을 함께 지우며 되돌릴 수 없습니다.
            {tripTitle ? ` 대상 앨범: ‘${tripTitle}’.` : ''}
          </div>
        ) : (
          <div>기기(IndexedDB)에 저장된 원본과 썸네일이 함께 삭제되며 되돌릴 수 없습니다.</div>
        )}
        {multi && <div className="small muted">선택한 {count}장에 동일하게 적용됩니다.</div>}
        <div className="notice notice-warn">
          <Icon name="alert" />
          <div>대표 사진(표지)을 삭제하면 남은 사진 중 첫 사진으로 자동 변경됩니다. 되돌릴 수 없으니 필요하면 먼저 BACKUP에서 ZIP 백업을 받아 두세요.</div>
        </div>
      </div>
    </Modal>
  );
}
