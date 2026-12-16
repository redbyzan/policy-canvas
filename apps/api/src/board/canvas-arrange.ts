type ArrangementBox = { id: string; width: number; height: number };
type ArrangementPosition = { x: number; y: number };
type ArrangementInput = {
  screens: readonly ArrangementBox[];
  files: readonly ArrangementBox[];
  relations: {
    variants?: readonly { of: string; frames: readonly string[] }[];
    materials?: readonly { for: string; files: readonly string[] }[];
    flows?: readonly { title: string; steps: readonly string[] }[];
  };
};
type ArrangementResult = {
  frames: Record<string, ArrangementPosition>;
  files: Record<string, ArrangementPosition>;
  labels: (ArrangementPosition & { text: string })[];
};
declare var policyCanvasArrange: { planArrangement: (input: ArrangementInput) => ArrangementResult };

// Pack screen and file boxes using registered IDs. Sizes are in canvas coordinates.
(() => {
  const GAP = 64;
  const SECTION_GAP = 160;
  const LABEL_HEIGHT = 40;
  const GRID_WIDTH = 1800;

  function indexRelations<Key extends string, Values extends string>(
    records: readonly (Record<Key, string> & Record<Values, readonly string[]>)[] | undefined,
    key: Key,
    values: Values,
  ) {
    const index = new Map<string, string[]>();
    for (const record of records ?? []) {
      index.set(record[key], [...(index.get(record[key]) ?? []), ...record[values]]);
    }
    return index;
  }

  function planArrangement({ screens, files, relations }: ArrangementInput): ArrangementResult {
    const screenSizes = new Map(screens.map(item => [item.id, item]));
    const fileSizes = new Map(files.map(item => [item.id, item]));
    const variants = indexRelations(relations.variants, 'of', 'frames');
    const materials = indexRelations(relations.materials, 'for', 'files');
    const flows = relations.flows ?? [];
    const steps = new Set(flows.flatMap(flow => flow.steps));
    const variantIds = new Set(screens.flatMap(({ id }) => variants.get(id) ?? []));
    const placedScreens = new Set<string>();
    const placedFiles = new Set<string>();
    const frames: ArrangementResult['frames'] = Object.create(null);
    const filePositions: ArrangementResult['files'] = Object.create(null);
    const labels: ArrangementResult['labels'] = [];
    let top = 0;

    type ColumnMember = ArrangementBox & { positions: ArrangementResult['frames'] };

    function column(members: ColumnMember[]) {
      return {
        members,
        width: Math.max(...members.map(member => member.width)),
        height: members.reduce((height, member) => height + member.height, 0) + (members.length - 1) * GAP,
      };
    }

    function group(firstId: string) {
      const first = screenSizes.get(firstId);
      if (!first || placedScreens.has(firstId)) return;
      const members = [first];
      placedScreens.add(firstId);
      for (const { id } of members) {
        for (const child of variants.get(id) ?? []) {
          const member = screenSizes.get(child);
          if (steps.has(child) || !member || placedScreens.has(child)) continue;
          placedScreens.add(child);
          members.push(member);
        }
      }
      const linked: ArrangementBox[] = [];
      for (const { id } of members) {
        for (const file of materials.get(id) ?? []) {
          const material = fileSizes.get(file);
          if (!material || placedFiles.has(file)) continue;
          placedFiles.add(file);
          linked.push(material);
        }
      }
      return column([...members.map(item => ({ ...item, positions: frames })),
        ...linked.map(item => ({ ...item, positions: filePositions }))]);
    }

    function place(columns: ReturnType<typeof column>[], heading: string, wrapAt = Infinity) {
      if (!columns.length) return;
      if (heading) {
        labels.push({ text: heading, x: 0, y: top });
        top += LABEL_HEIGHT;
      }
      let x = 0;
      let rowHeight = 0;
      for (const { members, width, height } of columns) {
        if (x && x + width > wrapAt) {
          top += rowHeight + GAP;
          x = 0;
          rowHeight = 0;
        }
        let y = top;
        for (const member of members) {
          member.positions[member.id] = { x, y };
          y += member.height + GAP;
        }
        x += width + GAP;
        rowHeight = Math.max(rowHeight, height);
      }
      top += rowHeight + SECTION_GAP;
    }

    for (const { steps, title } of flows) place(steps.map(group).filter(layout => layout !== undefined), title);
    // Claim roots before their variants, regardless of the registration order. A second pass
    // places any remaining screen, including the members of a circular variant relationship.
    const independent = screens.filter(({ id }) => !variantIds.has(id)).map(({ id }) => group(id)).filter(layout => layout !== undefined);
    independent.push(...screens.map(({ id }) => group(id)).filter(layout => layout !== undefined));
    place(independent, '독립 화면', GRID_WIDTH);
    const unlinked = files.filter(({ id }) => !placedFiles.has(id))
      .map(file => column([{ ...file, positions: filePositions }]));
    place(unlinked, '연결되지 않은 자료', GRID_WIDTH);

    return { frames, files: filePositions, labels };
  }

  globalThis.policyCanvasArrange = { planArrangement };
})();
