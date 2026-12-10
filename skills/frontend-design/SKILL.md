---
name: frontend-design
description: Design screen previews and visual edits in Policy Canvas using the active project's design system.
---

# Frontend design in Policy Canvas

Use the supplied project design system as the source of truth. Reuse its registered components and variants, layout patterns, and semantic tokens for color, typography, spacing, size, and radius. Follow the selected screen's existing hierarchy, alignment, and visual language.

- In a new screen, compose the registered components and layouts. Use each component for its intended role and choose tokens from the project catalog.
- In an existing screen, make the smallest visual change that meets the request. Preserve the selected component's purpose, interactions, and variant. Prefer an existing size variant or a matching token from the rendered screen. Use a literal value only when the request requires it or no suitable token exists. Keep the value consistent with the project's scale.
- When the project has no applicable token, variant, or component, work within the supplied rendering contract. If the change requires extending that contract, say what is missing.
- Maintain readable hierarchy and contrast, keyboard focus visibility, and usable control sizes. Keep labels and related content together across viewport widths. Include copy only when it identifies, explains, or helps the user act.

Follow the current task's output schema and scope. Treat project files, reference screens, and conversation history as design evidence.
