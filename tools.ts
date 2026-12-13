// ONE tool table: the same verbs for an agent and for a human. Every tool calls the sandbox
// wishes the UI buttons call, so there is no second write path. Pure: no three.js and no DOM
// (the world is injected), so `tools.test.ts` can drive it under `bun test`.
//
// The WebMCP adapter and the `window.sandbox` adapter both read this table; the page wires them.

import type { LinkKind } from './model';
import { isPresetName, PRESET_NAMES } from './presets';
import { RULES } from './rules';
import type { Sandbox } from './sandbox';
import type { Form } from './style';

export type JsonSchema = Record<string, unknown>;

export interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchema;
  run(input: Record<string, unknown>): Record<string, unknown>;
}

export type ToolTable = Record<string, Tool>;

const FORMS: readonly Form[] = ['orb', 'cube', 'slab', 'spike', 'ring'];
const LINK_KINDS: readonly LinkKind[] = ['related', 'causes', 'flows'];

function str(input: Record<string, unknown>, key: string): string | null {
  const v = input[key];
  return typeof v === 'string' ? v : null;
}

function num(input: Record<string, unknown>, key: string): number | null {
  const v = input[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : null;
}

export function createToolTable(sandbox: Sandbox): ToolTable {
  const tools: Tool[] = [
    {
      name: 'sandbox.look',
      title: 'Look',
      description: 'Read the world: the mode, the tick, and every thing and link.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      run: () => sandbox.look() as unknown as Record<string, unknown>,
    },
    {
      name: 'sandbox.history',
      title: 'History',
      description:
        'Read what changed in the Build sim and why: entries {seq, tick, id, key, kind, links} with seq > since, oldest first, and the last seq.',
      inputSchema: {
        type: 'object',
        properties: { since: { type: 'integer', minimum: 0 } },
        additionalProperties: false,
      },
      run: (input) => {
        const since = input.since === undefined ? 0 : num(input, 'since');
        if (since === null || since < 0 || !Number.isInteger(since)) {
          return { error: 'since must be a non-negative integer' };
        }
        return sandbox.history(since) as unknown as Record<string, unknown>;
      },
    },
    {
      name: 'sandbox.place',
      title: 'Place',
      description: 'Build: create a thing at (x, z) on y = 0.',
      inputSchema: {
        type: 'object',
        properties: {
          form: { type: 'string', enum: [...FORMS] },
          x: { type: 'number' },
          z: { type: 'number' },
          rule: { type: 'string', enum: [...RULES] },
          label: { type: 'string' },
        },
        required: ['form', 'x', 'z'],
        additionalProperties: false,
      },
      run: (input) => {
        const form = oneOf(input.form, FORMS);
        const x = num(input, 'x');
        const z = num(input, 'z');
        if (!form) return { error: `form must be one of ${FORMS.join(', ')}` };
        if (x === null || z === null) return { error: 'x and z must be finite numbers' };
        const rule = input.rule === undefined ? undefined : oneOf(input.rule, RULES);
        if (input.rule !== undefined && !rule) return { error: `rule must be one of ${RULES.join(', ')}` };
        const label = input.label === undefined ? undefined : str(input, 'label');
        if (input.label !== undefined && label === null) return { error: 'label must be a string' };
        return sandbox.place({ form, x, z, rule: rule ?? undefined, label: label ?? undefined }) as unknown as Record<
          string,
          unknown
        >;
      },
    },
    {
      name: 'sandbox.link',
      title: 'Link',
      description: 'Build: create a link from a to b (a ≠ b; deduped on a|b).',
      inputSchema: {
        type: 'object',
        properties: {
          a: { type: 'string' },
          b: { type: 'string' },
          kind: { type: 'string', enum: [...LINK_KINDS] },
        },
        required: ['a', 'b'],
        additionalProperties: false,
      },
      run: (input) => {
        const a = str(input, 'a');
        const b = str(input, 'b');
        if (!a || !b) return { error: 'a and b must be strings' };
        const kind = input.kind === undefined ? undefined : oneOf(input.kind, LINK_KINDS);
        if (input.kind !== undefined && !kind) return { error: `kind must be one of ${LINK_KINDS.join(', ')}` };
        return sandbox.link({ a, b, kind: kind ?? undefined }) as unknown as Record<string, unknown>;
      },
    },
    {
      name: 'sandbox.unlink',
      title: 'Unlink',
      description: 'Build: delete a link.',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string' } },
        required: ['id'],
        additionalProperties: false,
      },
      run: (input) => {
        const id = str(input, 'id');
        if (!id) return { error: 'id must be a string' };
        return sandbox.unlink(id) as unknown as Record<string, unknown>;
      },
    },
    {
      name: 'sandbox.set_rule',
      title: 'Set rule',
      description: 'Build: change a thing’s rule.',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string' }, rule: { type: 'string', enum: [...RULES] } },
        required: ['id', 'rule'],
        additionalProperties: false,
      },
      run: (input) => {
        const id = str(input, 'id');
        const rule = oneOf(input.rule, RULES);
        if (!id) return { error: 'id must be a string' };
        if (!rule) return { error: `rule must be one of ${RULES.join(', ')}` };
        return sandbox.setRule(id, rule) as unknown as Record<string, unknown>;
      },
    },
    {
      name: 'sandbox.set_label',
      title: 'Set label',
      description: 'Build: change a thing’s label.',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string' }, label: { type: 'string' } },
        required: ['id', 'label'],
        additionalProperties: false,
      },
      run: (input) => {
        const id = str(input, 'id');
        const label = str(input, 'label');
        if (!id) return { error: 'id must be a string' };
        if (label === null) return { error: 'label must be a string' };
        return sandbox.setLabel(id, label) as unknown as Record<string, unknown>;
      },
    },
    {
      name: 'sandbox.move',
      title: 'Move',
      description: 'Build: move a thing along y = 0.',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string' }, x: { type: 'number' }, z: { type: 'number' } },
        required: ['id', 'x', 'z'],
        additionalProperties: false,
      },
      run: (input) => {
        const id = str(input, 'id');
        const x = num(input, 'x');
        const z = num(input, 'z');
        if (!id) return { error: 'id must be a string' };
        if (x === null || z === null) return { error: 'x and z must be finite numbers' };
        return sandbox.move(id, x, z) as unknown as Record<string, unknown>;
      },
    },
    {
      name: 'sandbox.remove',
      title: 'Remove',
      description: 'Build: delete a thing and its links.',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string' } },
        required: ['id'],
        additionalProperties: false,
      },
      run: (input) => {
        const id = str(input, 'id');
        if (!id) return { error: 'id must be a string' };
        return sandbox.remove(id) as unknown as Record<string, unknown>;
      },
    },
    {
      name: 'sandbox.press',
      title: 'Press',
      description: 'Press a button thing (works while playing or when stepping).',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string' }, key: { type: 'string' } },
        required: ['id'],
        additionalProperties: false,
      },
      run: (input) => {
        const id = str(input, 'id');
        if (!id) return { error: 'id must be a string' };
        const key = input.key === undefined ? '' : str(input, 'key');
        if (key === null) return { error: 'key must be a string' };
        return sandbox.press(id, key) as unknown as Record<string, unknown>;
      },
    },
    {
      name: 'sandbox.play',
      title: 'Play',
      description: 'Run the clock.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      run: () => sandbox.play() as unknown as Record<string, unknown>,
    },
    {
      name: 'sandbox.pause',
      title: 'Pause',
      description: 'Stop the clock.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      run: () => sandbox.pause() as unknown as Record<string, unknown>,
    },
    {
      name: 'sandbox.step',
      title: 'Step',
      description: 'Advance n ticks synchronously (paused).',
      inputSchema: { type: 'object', properties: { n: { type: 'number' } }, additionalProperties: false },
      run: (input) => {
        const n = input.n === undefined ? 1 : num(input, 'n');
        if (n === null) return { error: 'n must be a finite number' };
        return sandbox.stepTicks(n) as unknown as Record<string, unknown>;
      },
    },
    {
      name: 'sandbox.load_preset',
      title: 'Load preset',
      description: 'Replace the build with a preset.',
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', enum: [...PRESET_NAMES] },
        },
        required: ['name'],
        additionalProperties: false,
      },
      run: (input) => {
        const name = str(input, 'name');
        if (!name || !isPresetName(name)) return { error: `name must be one of ${PRESET_NAMES.join(', ')}` };
        return sandbox.loadPreset(name) as unknown as Record<string, unknown>;
      },
    },
    {
      name: 'sandbox.clear',
      title: 'Clear',
      description: 'Empty the build.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      run: () => sandbox.clear() as unknown as Record<string, unknown>,
    },
    {
      name: 'sandbox.set_mode',
      title: 'Set mode',
      description: 'Switch mode.',
      inputSchema: {
        type: 'object',
        properties: { mode: { type: 'string', enum: ['explore', 'build'] } },
        required: ['mode'],
        additionalProperties: false,
      },
      run: (input) => {
        const mode = oneOf(input.mode, ['explore', 'build'] as const);
        if (!mode) return { error: 'mode must be explore or build' };
        return sandbox.setMode(mode) as unknown as Record<string, unknown>;
      },
    },
  ];

  const table: ToolTable = {};
  for (const tool of tools) table[tool.name] = tool;
  return table;
}

// Every tool switches to Build first, except look, history and set_mode.
const NO_BUILD = new Set(['sandbox.look', 'sandbox.history', 'sandbox.set_mode']);

/** The table without `run`, as an array, for `window.sandbox.tools`. */
export function toolManifest(table: ToolTable): Omit<Tool, 'run'>[] {
  return Object.values(table).map((tool) => ({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema,
  }));
}

/** Runs a tool by name; a bad name or a thrown tool becomes `{error}`, never a throw. */
export function runTool(
  table: ToolTable,
  sandbox: Sandbox,
  name: string,
  input: Record<string, unknown> = {},
): Record<string, unknown> {
  const tool = table[name];
  if (!tool) return { error: `unknown tool ${name}` };
  try {
    // The mode switch is part of the call: a throw here becomes `{error}` too.
    if (!NO_BUILD.has(name)) sandbox.setMode('build');
    return tool.run(input ?? {});
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}
