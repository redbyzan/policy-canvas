import type { Response } from 'express';
import { parseCanvasFiles, storeCanvasFiles } from '../../../../lib/canvas-files.mjs';
import { reject, respond } from '../http.js';
import type { Workspace } from '../workspace.js';

// Request-time access to the project's mutable state; the project reloads and replaces these between requests.
interface CanvasUploadDependencies {
  root: string;
  ready(): boolean;
  busy(): boolean;
  setBusy(value: boolean): void;
  sameRevision(body: Record<string, unknown>): void;
  state(): Workspace;
  save(next: Workspace): void;
  view(): unknown;
}

export async function handleCanvasUpload(res: Response, body: Record<string, unknown>, deps: CanvasUploadDependencies) {
  if (!deps.ready() || deps.busy()) reject('캔버스가 준비된 뒤 파일을 다시 놓아 주세요.', 409);
  deps.sameRevision(body);
  let pending;
  try { pending = parseCanvasFiles(body.files, body.x, body.y); }
  catch (error) { reject(error instanceof Error ? error.message : '업로드할 파일을 확인해 주세요.'); }
  const controller = new AbortController();
  const abort = () => controller.abort();
  res.once('close', abort);
  deps.setBusy(true);
  try {
    const files = await storeCanvasFiles(deps.root, pending, items => {
      const state = deps.state();
      deps.save({ ...state, revision: state.revision + 1,
        canvasFiles: { ...state.canvasFiles, ...Object.fromEntries(items.map(item => [item.id, item])) } });
    }, controller.signal);
    return respond(res, 201, { state: deps.view(), files });
  } catch (error) {
    if (!controller.signal.aborted) reject(error instanceof Error ? error.message : '파일을 캔버스에 저장하지 못했습니다.');
    return;
  } finally {
    res.off('close', abort);
    deps.setBusy(false);
  }
}
