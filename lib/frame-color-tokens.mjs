// Run in the registered HTML document. Probe the browser cascade using inert custom
// properties at the original declarations, preserving specificity, order and layers.
export function areaColorTokens(element) {
  if (!areaColorTokens.probes) {
    const prefix = '--pc-trace-' + Math.random().toString(36).slice(2);
    areaColorTokens.probes = { color: prefix + '-color' };
    if (typeof CSS.registerProperty === 'function') {
      const name = prefix + '-background';
      CSS.registerProperty({ name, syntax: '*', inherits: false, initialValue: 'none' });
      areaColorTokens.probes['background-color'] = name;
    }
  }

  const probes = areaColorTokens.probes;
  const touched = [];
  const seen = new Set();
  function mark(style) {
    for (const [property, probe] of Object.entries(probes)) {
      const value = style.getPropertyValue(property) ||
        (property === 'background-color' ? style.getPropertyValue('background') : '') ||
        style.getPropertyValue('all');
      if (!value) continue;
      const source = /^var\(\s*(--[\w-]+)\s*(?:,|\))/i.exec(value.trim())?.[1] ??
        (/^(?:inherit|initial|unset|revert|revert-layer)$/i.test(value) ? value :
          property === 'color' && value.toLowerCase() === 'currentcolor' ? 'inherit' : 'none');
      const priority = style.getPropertyPriority(property) ||
        (property === 'background-color' ? style.getPropertyPriority('background') : '') ||
        style.getPropertyPriority('all');
      style.setProperty(probe, source, priority);
      touched.push([style, probe]);
    }
  }
  function visitSheet(sheet) {
    if (!sheet || seen.has(sheet) || sheet.disabled) return;
    seen.add(sheet);
    let rules;
    try { rules = sheet.cssRules; }
    catch { return; }
    visitRules(rules);
  }
  function visitRules(rules) {
    for (const rule of rules) {
      if (rule.type === CSSRule.STYLE_RULE || rule.constructor.name === 'CSSNestedDeclarations') mark(rule.style);
      if (rule.cssRules) visitRules(rule.cssRules);
      if (rule.type === CSSRule.IMPORT_RULE) visitSheet(rule.styleSheet);
    }
  }
  try {
    for (const sheet of [...document.styleSheets, ...(document.adoptedStyleSheets ?? [])]) visitSheet(sheet);
    for (let node = element; node; node = node.parentElement) if (node.style) mark(node.style);
    const computed = getComputedStyle(element);
    return Object.fromEntries(Object.entries(probes).flatMap(([property, probe]) => {
      const token = computed.getPropertyValue(probe).trim();
      return /^--[\w-]+$/.test(token) && computed.getPropertyValue(token).trim() ? [[property, token]] : [];
    }));
  } finally {
    for (const [style, probe] of touched) style.removeProperty(probe);
  }
}
