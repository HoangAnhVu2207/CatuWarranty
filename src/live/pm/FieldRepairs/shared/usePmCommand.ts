import {useRef, useState} from 'react';
import {ApiError, writeJson} from '../../../core/http';

export const isPmRowVersion = (value: string) => /^[A-Za-z0-9+/]{10}[AEIMQUYcgkosw048]=$/.test(value);

export type PmCommand = {path: string; body: string; version?: string};

export function usePmCommand<T>(
  onSuccess: (result: T) => void,
  onConflict: () => void,
  isConflict = (error: ApiError) => error.status === 409,
) {
  const intent = useRef<(PmCommand & {key: string}) | null>(null);
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [canReplay, setCanReplay] = useState(false);
  const [denied, setDenied] = useState(false);
  const [failure, setFailure] = useState<{message: string; code?: string}>();
  const [conflict, setConflict] = useState(false);

  async function send(command?: PmCommand) {
    if (locked.current || denied || (!command && !intent.current) || (command && intent.current)) return;
    const next = command ? {...command, key: crypto.randomUUID()} : intent.current;
    if (!next) return;
    intent.current = next;
    locked.current = true;
    setBusy(true);
    setFailure(undefined);
    setConflict(false);
    try {
      const result = await writeJson<T>(next.path, 'POST', next.body, next.key, next.version);
      onSuccess(result);
      intent.current = null;
      setCanReplay(false);
    } catch (cause) {
      const status = cause instanceof ApiError ? cause.status : null;
      const retryable = status === null || status >= 500 || status === 429;
      const stale = status === 412 || status === 428 || (cause instanceof ApiError && isConflict(cause));
      setCanReplay(retryable);
      if (!retryable) intent.current = null;
      if (stale) {
        setConflict(true);
        onConflict();
      }
      if (status === 401 || status === 403) setDenied(true);
      setFailure({
        message: stale ? 'Hồ sơ vừa thay đổi. Hãy đối chiếu dữ liệu mới và xác nhận lại.'
          : retryable ? 'Chưa xác minh được kết quả. Hãy gửi lại cùng yêu cầu để kiểm tra.'
          : cause instanceof ApiError ? cause.message : 'Chưa xử lý được yêu cầu.',
        code: !stale && !retryable && cause instanceof ApiError ? cause.code : undefined,
      });
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  function reset() {
    if (locked.current || intent.current || denied) return;
    setFailure(undefined);
    setConflict(false);
  }

  return {send, reset, busy, canReplay, conflict, denied, error: failure?.message ?? '', errorCode: failure?.code};
}
