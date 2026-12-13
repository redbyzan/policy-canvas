import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { HttpError } from './project.js';
import { idPattern, repositoryPattern, type ProjectEntry, type ProjectLocation } from './project-registry.js';

interface Source {
  id: string;
  label: string;
  source: string;
  projectId?: string;
  defaultFor?: string;
}

interface Build extends Source {
  directory: string;
}

interface Design extends Source {
  version: string;
  file: string;
  editContract?: string;
  screenCatalog?: string;
}

interface Settings extends ProjectEntry {
  build?: string;
  design?: string;
}

interface SavedSettings {
  revision: number;
  projects: Settings[];
}

function readOptional<T>(path: string, fallback: T, required = false): T {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    if (!required && error instanceof Error && 'code' in error && error.code === 'ENOENT') return fallback;
    throw error;
  }
}

function boundedText(value: unknown, maximum: number): value is string {
  return typeof value === 'string' && Boolean(value.trim()) && value.length <= maximum;
}

function sourceList<T extends Source>(rows: T[], label: string) {
  if (!Array.isArray(rows)) throw new Error(label + ' 목록이 필요합니다.');
  const ids = new Set<string>();
  for (const item of rows) {
    if (!item || !boundedText(item.id, 64) || !idPattern.test(item.id) || ids.has(item.id) ||
        !boundedText(item.label, 120) || !boundedText(item.source, 160)) {
      throw new Error(label + '의 고유 ID와 이름, 출처를 확인해 주세요.');
    }
    ids.add(item.id);
  }
  return rows;
}

const visible = (item: Source, id: string) => !item.projectId || item.projectId === id;

export function openProjectSettings(seed: ProjectLocation[], stateDirectory: string, sourcePath: string) {
  const path = resolve(stateDirectory, 'project-settings.json');
  const sources = readOptional<{ builds?: Build[]; designSystems?: Design[] }>(
    sourcePath, {}, Boolean(process.env.POLICY_CANVAS_SOURCES));
  const buildList = sourceList(sources.builds ?? [], '화면 빌드');
  const designList = sourceList(sources.designSystems ?? [], '디자인 시스템');
  const saved = readOptional<SavedSettings>(path, { revision: 0, projects: [] });
  if (!Number.isSafeInteger(saved.revision) || saved.revision < 0 || !Array.isArray(saved.projects)) {
    throw new Error('저장된 프로젝트 설정을 읽을 수 없습니다.');
  }
  let revision = saved.revision;
  const projects = new Map<string, Settings>(seed.map(({ id, name, repository }) => [
    id, { id, name, repository, build: buildList.find(item => item.defaultFor === id && visible(item, id))?.id,
      design: designList.find(item => item.defaultFor === id && visible(item, id))?.id },
  ]));
  const originalDirectories = new Map(seed.map(project => [project.id, project.projectRoot]));
  const originalStates = new Map(seed.map(project => [project.id, project.stateDirectory]));
  for (const record of saved.projects) {
    if (!boundedText(record.id, 64) || !idPattern.test(record.id) || !boundedText(record.name, 80) ||
        (record.repository !== '' && (!boundedText(record.repository, 140) || !repositoryPattern.test(record.repository)))) {
      throw new Error('저장된 프로젝트 항목이 올바르지 않습니다.');
    }
    projects.set(record.id, record);
  }

  function settings(id: string) {
    const record = projects.get(id);
    if (!record) throw new HttpError(404, '등록된 프로젝트를 찾지 못했습니다.');
    return record;
  }

  function buildOf(record: Settings) {
    const item = buildList.find(item => item.id === record.build && visible(item, record.id));
    return item && boundedText(item.directory, 1024) ? item : undefined;
  }

  function location(record: Settings): ProjectLocation {
    const build = buildOf(record);
    const projectRoot = record.build ? (build ? resolve(dirname(sourcePath), build.directory) : null)
      : originalDirectories.get(record.id) ?? null;
    const design = designList.find(item => item.id === record.design && visible(item, record.id));
    return { id: record.id, name: record.name, repository: record.repository, projectRoot, buildConfigured: Boolean(record.build),
      ...(record.design ? { design: { id: record.design, label: design?.label ?? '등록 디자인 시스템',
        source: design?.source ?? '', version: design?.version ?? '', file: design ? resolve(dirname(sourcePath), design.file) : '',
        editContract: design?.editContract ? resolve(dirname(sourcePath), design.editContract) : undefined,
        screenCatalog: design?.screenCatalog ? resolve(dirname(sourcePath), design.screenCatalog) : undefined } } : {}),
      stateDirectory: originalStates.get(record.id) ?? resolve(stateDirectory, 'projects', record.id) };
  }

  const list = () => [...projects.values()].map(({ id, name, repository }) => ({ id, name, repository }));
  const details = (id: string, commit: string | null) => {
    const record = settings(id);
    const build = buildOf(record);
    const design = designList.find(item => item.id === record.design && visible(item, id));
    return {
      id, name: record.name, repository: record.repository,
      build: commit ? { id: build?.id ?? null, label: build?.label ?? '기존 화면 버전',
        source: build?.source ?? '이 기기에 저장된 화면', commit } : null,
      design: design ? { id: design.id, label: design.label, source: design.source, version: design.version } : null,
    };
  };

  function prepareRegistration(value: unknown) {
    if (!boundedText(value, 80)) throw new HttpError(422, '프로젝트 이름을 1~80자로 입력해 주세요.');
    const name = value.trim();
    if ([...projects.values()].some(item => item.name.localeCompare(name, 'ko', { sensitivity: 'accent' }) === 0)) {
      throw new HttpError(409, '같은 이름의 프로젝트가 이미 등록되어 있습니다.');
    }
    let id: string;
    do { id = 'project-' + randomBytes(6).toString('hex'); } while (projects.has(id));
    return { id, name, repository: '' };
  }

  function prepareChange(id: string, field: unknown, value: unknown) {
    const record = settings(id);
    switch (field) {
      case 'build': {
        if (!boundedText(value, 64) || !buildOf({ ...record, build: value })) {
          throw new HttpError(422, '이 프로젝트에 연결할 화면 버전을 선택해 주세요.');
        }
        return { ...record, build: value };
      }
      case 'design': {
        const design = designList.find(item => item.id === value && visible(item, id));
        if (!design || !boundedText(design.version, 120) || !boundedText(design.file, 1024)) {
          throw new HttpError(422, '이 프로젝트에 등록한 디자인 시스템과 버전을 선택해 주세요.');
        }
        try {
          const file = resolve(dirname(sourcePath), design.file);
          const stat = statSync(file);
          if (!stat.isFile() || stat.size > 256_000 || !readFileSync(file, 'utf8').trim()) throw new Error();
          for (const path of [design.editContract, design.screenCatalog].filter(Boolean) as string[]) {
            const rule = statSync(resolve(dirname(sourcePath), path));
            if (!rule.isFile() || rule.size > 256_000) throw new Error();
          }
        } catch {
          throw new HttpError(422, '디자인 시스템 원본 파일을 읽을 수 없습니다.');
        }
        return { ...record, design: design.id };
      }
      case 'repository': {
        if (!boundedText(value, 140) || !repositoryPattern.test(value.trim())) {
          throw new HttpError(422, 'GitHub 저장소를 소유자명/저장소명 형식으로 입력해 주세요.');
        }
        return { ...record, repository: value.trim() };
      }
      default: throw new HttpError(422, '변경할 설정 항목을 확인해 주세요.');
    }
  }

  function save(record: Settings) {
    const next = new Map(projects).set(record.id, record);
    mkdirSync(stateDirectory, { mode: 0o700, recursive: true });
    const temporary = path + '.next';
    writeFileSync(temporary, JSON.stringify({ revision: revision + 1, projects: [...next.values()] }, null, 2), { mode: 0o600 });
    renameSync(temporary, path);
    projects.set(record.id, record);
    revision++;
  }

  return {
    list, details, settings, location, prepareRegistration, prepareChange, save,
    revision: () => revision,
    options(id: string) {
      return {
        builds: buildList.filter(item => visible(item, id)).map(({ id, label, source }) => ({ id, label, source })),
        designs: designList.filter(item => visible(item, id)).map(({ id, label, source, version }) => ({ id, label, source, version })),
      };
    },
  };
}
