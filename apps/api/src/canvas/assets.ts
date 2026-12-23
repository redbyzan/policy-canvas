import type { Response } from 'express';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { reject } from '../http.js';
import { errorCode } from '../state/snapshots.js';

export const publicRoot = fileURLToPath(new URL('../../../../public/', import.meta.url));
const reviewRoot = fileURLToPath(new URL('../../../web/dist/', import.meta.url));
const canvasReactRoot = fileURLToPath(new URL('../../../web/dist/canvas/', import.meta.url));
const pagesRoot = fileURLToPath(new URL('../../../web/dist/pages/', import.meta.url));
const browserRoot = fileURLToPath(new URL('../browser/', import.meta.url));
const contractsRoot = fileURLToPath(new URL('../../../../packages/contracts/dist/', import.meta.url));
const messagePreviewPolicy = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; " +
  "style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; " +
  "frame-ancestors 'self'; base-uri 'none'; form-action 'none'";

const staticFiles = new Map<string, [file: string, type: string, directory?: string]>([
  ['/', ['start.html', 'text/html']], ['/canvas', ['index.html', 'text/html']],
  ['/start.js', ['start.js', 'text/javascript', browserRoot]],
  ['/start.css', ['start.css', 'text/css']],
  ['/start-preference.js', ['start-preference.js', 'text/javascript', browserRoot]],
  ['/conversations', ['index.html', 'text/html']], ['/app.js', ['app.js', 'text/javascript', browserRoot]],
  ['/message-html-preview', ['message-html-preview.html', 'text/html']],
  ['/canvas-conversations.js', ['conversations.js', 'text/javascript', browserRoot]],
  ['/canvas-files.js', ['canvas-files.js', 'text/javascript', browserRoot]],
  ['/attachment-encoding.js', ['attachment-encoding.js', 'text/javascript', browserRoot]],
  ['/canvas-review-import.js', ['canvas-review-import.js', 'text/javascript', browserRoot]],
  ['/canvas-screen-authoring.js', ['canvas-screen-authoring.js', 'text/javascript', browserRoot]],
  ['/canvas-development-outbox.js', ['canvas-development-outbox.js', 'text/javascript', browserRoot]],
  ['/canvas-web-evidence.js', ['canvas-web-evidence.js', 'text/javascript', browserRoot]],
  ['/development-inbox.js', ['development-inbox.js', 'text/javascript', browserRoot]],
  ['/styles.css', ['styles.css', 'text/css']], ['/colors.css', ['colors.css', 'text/css']],
  ['/canvas-routes.js', ['canvas-routes.js', 'text/javascript', browserRoot]],
  ['/canvas-workspace.js', ['canvas-workspace.js', 'text/javascript', browserRoot]],
  ['/canvas-board-transport.js', ['canvas-board-transport.js', 'text/javascript', browserRoot]],
  ['/canvas-attachments.js', ['canvas-attachments.js', 'text/javascript', browserRoot]],
  ['/canvas-batch-selection.js', ['canvas-batch-selection.js', 'text/javascript', browserRoot]],
  ['/canvas-batch-work.js', ['canvas-batch-work.js', 'text/javascript', browserRoot]],
  ['/canvas-composer.js', ['canvas-composer.js', 'text/javascript', browserRoot]],
  ['/canvas-context.js', ['canvas-context.js', 'text/javascript', browserRoot]],
  ['/canvas-conversation-flow.js', ['canvas-conversation-flow.js', 'text/javascript', browserRoot]],
  ['/canvas-creation.js', ['canvas-creation.js', 'text/javascript', browserRoot]],
  ['/canvas-development.js', ['canvas-development.js', 'text/javascript', browserRoot]],
  ['/canvas-file-actions.js', ['canvas-file-actions.js', 'text/javascript', browserRoot]],
  ['/canvas-implementation-panel.js', ['canvas-implementation-panel.js', 'text/javascript', browserRoot]],
  ['/canvas-navigation.js', ['canvas-navigation.js', 'text/javascript', browserRoot]],
  ['/canvas-policy-panel.js', ['canvas-policy-panel.js', 'text/javascript', browserRoot]],
  ['/canvas-policy-review.js', ['canvas-policy-review.js', 'text/javascript', browserRoot]],
  ['/canvas-policy-workflow.js', ['canvas-policy-workflow.js', 'text/javascript', browserRoot]],
  ['/canvas-preview.js', ['canvas-preview.js', 'text/javascript', browserRoot]],
  ['/canvas-screen-editing.js', ['canvas-screen-editing.js', 'text/javascript', browserRoot]],
  ['/canvas-startup.js', ['canvas-startup.js', 'text/javascript', browserRoot]],
  ['/canvas-state.js', ['canvas-state.js', 'text/javascript', browserRoot]],
  ['/canvas-workspace-view.js', ['canvas-workspace-view.js', 'text/javascript', browserRoot]],
  ['/composer-dialogue.js', ['composer-dialogue.js', 'text/javascript', browserRoot]],
  ['/composer-model.js', ['composer-model.js', 'text/javascript', browserRoot]],
  ['/composer-suggestion.js', ['composer-suggestion.js', 'text/javascript', browserRoot]],
  ['/policy-document.js', ['policy-document.js', 'text/javascript', browserRoot]],
  ['/review-prototype.mjs', ['review-prototype.mjs', 'text/javascript', contractsRoot]],
  ['/workflow-machine.mjs', ['workflow-machine.mjs', 'text/javascript', contractsRoot]],
  ['/review-bridge-import.mjs', ['review-bridge-import.mjs', 'text/javascript', contractsRoot]],
  ['/development-request-message.mjs', ['development-request-message.mjs', 'text/javascript', contractsRoot]],
  ['/composer-edit.mjs', ['composer-edit.mjs', 'text/javascript', contractsRoot]],
  ['/attachment-rules.mjs', ['attachment-rules.mjs', 'text/javascript', contractsRoot]],
  ['/projects', ['projects.html', 'text/html']],
  ['/settings', ['projects.html', 'text/html']],
  ['/projects.js', ['projects.js', 'text/javascript', pagesRoot]],
  ['/projects.css', ['projects.css', 'text/css']],
  ['/tools', ['tools.html', 'text/html']],
  ['/tools.js', ['tools.js', 'text/javascript', pagesRoot]],
  ['/tools.css', ['tools.css', 'text/css']],
  ['/work', ['work.html', 'text/html']],
  ['/work.js', ['work.js', 'text/javascript', pagesRoot]],
  ['/work.css', ['work.css', 'text/css']],
  ['/canvas-react/canvas.js', ['canvas.js', 'text/javascript', canvasReactRoot]],
  ['/review-pilot', ['index.html', 'text/html', reviewRoot]],
  ['/review-pilot-assets/main.js', ['review-pilot-assets/main.js', 'text/javascript', reviewRoot]],
  ['/review-pilot-assets/main.css', ['review-pilot-assets/main.css', 'text/css', reviewRoot]],
]);

export function serveCanvasAsset(res: Response, { pathname, search }: URL) {
  const path = pathname === '/' && search ? '/canvas' : pathname;
  if (path === '/favicon.ico') {
    res.writeHead(204);
    res.end();
    return true;
  }
  const pageChunk = /^\/page-assets\/[a-zA-Z0-9_-]+\.js$/.test(path);
  const staticFile = staticFiles.get(path) ?? (pageChunk ? [path.slice(1), 'text/javascript', pagesRoot] as const : undefined);
  if (staticFile) {
    const [file, type, directory = publicRoot] = staticFile;
    let content;
    try { content = readFileSync(resolve(directory, file)); }
    catch (error) {
      if (directory === pagesRoot && errorCode(error) === 'ENOENT') reject('해당 화면을 먼저 빌드해 주세요.', 404);
      if (directory === canvasReactRoot && errorCode(error) === 'ENOENT') {
        reject('캔버스 화면을 먼저 빌드해 주세요.', 404);
      }
      if (directory === reviewRoot && errorCode(error) === 'ENOENT') {
        reject('읽기 전용 검토 패널을 먼저 빌드해 주세요.', 404);
      }
      throw error;
    }
    const images = ['/canvas', '/conversations'].includes(path) ? " img-src 'self' blob:;" : '';
    res.setHeader('Content-Security-Policy', path === '/message-html-preview' ? messagePreviewPolicy :
      "default-src 'self'; script-src 'self'; style-src 'self';" + images + " frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' });
    res.end(content);
    return true;
  }
  return false;
}
