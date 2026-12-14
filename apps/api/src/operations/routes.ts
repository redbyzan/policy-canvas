import type { Response } from 'express';
import { respond } from '../http.js';
import { operationActions, type createOperationService, type OperationAction } from './service.js';

export function operationAction(path: string) {
  return operationActions.find(action => path === '/api/operation-' + action);
}

export function operationRoutes(service: ReturnType<typeof createOperationService>,
  context: () => { project: { id: string; name: string }; requestKey: string; revision: number }, workspaceView: () => unknown) {
  return {
    list(res: Response) {
      return respond(res, 200, { ...context(), operations: service.list() });
    },
    async post(action: OperationAction, body: Record<string, unknown>, res: Response) {
      const result = await service.execute(action, body);
      return respond(res, 200, result ?? workspaceView());
    },
  };
}
