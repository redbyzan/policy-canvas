import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export const defaultProjectId = 'unad-agent';

export interface ProjectEntry {
  id: string;
  name: string;
  repository: string;
}

export interface ProjectLocation extends ProjectEntry {
  projectRoot: string | null;
  buildConfigured?: boolean;
  stateDirectory: string;
  design?: { id: string; label: string; source: string; version: string; file: string; editContract?: string; screenCatalog?: string };
}

export const idPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const repositoryPattern = /^[a-z0-9][a-z0-9-]*\/[a-z0-9_][a-z0-9_.-]*$/i;

function localProject(projectRoot: string, stateDirectory: string): ProjectLocation | undefined {
  if (process.env.POLICY_CANVAS_LOCAL_HANDOFF !== '1') return;
  try {
    const project = JSON.parse(readFileSync(resolve(projectRoot, 'project.json'), 'utf8'));
    const id = project?.onboarding?.id;
    if (typeof id === 'string' && idPattern.test(id) && id.length <= 64 &&
        typeof project.name === 'string' && project.name.trim() && project.name.length <= 80) {
      return { id, name: project.name, repository: '', projectRoot, stateDirectory: resolve(stateDirectory, 'onboarded-projects', id) };
    }
  } catch {}
}

export function loadProjects(registryFile: string, projectRoot: string, stateDirectory: string): ProjectLocation[] {
  const projects: ProjectLocation[] = [localProject(projectRoot, stateDirectory) ?? {
    id: defaultProjectId, name: 'U NAD Agent', repository: 'thepsyentist/unad-hyunjin', projectRoot, stateDirectory,
  }];
  let source: string;
  try {
    source = readFileSync(registryFile, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT' && !process.env.POLICY_CANVAS_PROJECTS) return projects;
    throw error;
  }
  const entries: unknown = JSON.parse(source);
  if (!Array.isArray(entries)) throw new Error('프로젝트 등록부에는 프로젝트 목록이 필요합니다.');
  const ids = new Set(projects.map(project => project.id));
  for (const entry of entries) {
    const { id, name, repository, directory } = entry ?? {};
    if (typeof id !== 'string' || id.length > 64 || !idPattern.test(id) || ids.has(id) ||
        typeof name !== 'string' || !name.trim() || name.length > 80 ||
        typeof repository !== 'string' || !repositoryPattern.test(repository) ||
        typeof directory !== 'string' || !directory.trim()) {
      throw new Error('프로젝트에 고유 ID, 표시 이름, GitHub 저장소와 화면 빌드 폴더를 지정해 주세요.');
    }
    ids.add(id);
    projects.push({
      id, name: name.trim(), repository, projectRoot: resolve(dirname(registryFile), directory),
      stateDirectory: resolve(stateDirectory, 'projects', id),
    });
  }
  return projects;
}
