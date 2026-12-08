export interface Schema {
  type?: string;
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  enum?: unknown[];
  minItems?: number;
  maxItems?: number;
}

function objectEnd(text: string, start: number): number {
  let depth = 0;
  let quoted = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '\\') i++;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i + 1;
  }
  return -1;
}

/** The last top-level JSON object in a reply that may wrap it in prose or a code fence. */
export function lastJsonObject(text: string): unknown {
  let found: { value: unknown } | undefined;
  for (let i = text.indexOf('{'); i !== -1; i = text.indexOf('{', i + 1)) {
    const end = objectEnd(text, i);
    if (end === -1) continue;
    try {
      found = { value: JSON.parse(text.slice(i, end)) };
      i = end - 1;
    } catch {}
  }
  if (!found) throw new Error('the reply has no JSON object');
  return found.value;
}

export function schemaProblems(value: unknown, schema: Schema, at = 'the reply'): string[] {
  if (schema.enum && !schema.enum.includes(value)) return [`${at} must be one of ${schema.enum.map((e) => JSON.stringify(e)).join(', ')}`];
  switch (schema.type) {
    case 'object': {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return [`${at} must be an object`];
      const o = value as Record<string, unknown>;
      return [
        ...(schema.required ?? []).filter((k) => !(k in o)).map((k) => `${at} has no "${k}"`),
        ...Object.entries(schema.properties ?? {}).flatMap(([k, s]) => (k in o ? schemaProblems(o[k], s, `"${k}"`) : [])),
      ];
    }
    case 'array': {
      if (!Array.isArray(value)) return [`${at} must be an array`];
      const count = schema.minItems !== undefined && value.length < schema.minItems ? [`${at} needs at least ${schema.minItems} items`]
        : schema.maxItems !== undefined && value.length > schema.maxItems ? [`${at} may have at most ${schema.maxItems} items`] : [];
      return [...count, ...(schema.items ? value.flatMap((v, i) => schemaProblems(v, schema.items!, `${at}[${i}]`)) : [])];
    }
    case 'string':
      return typeof value === 'string' ? [] : [`${at} must be a string`];
    case 'boolean':
      return typeof value === 'boolean' ? [] : [`${at} must be true or false`];
    case 'integer':
      return Number.isInteger(value) ? [] : [`${at} must be a whole number`];
    case 'number':
      return typeof value === 'number' ? [] : [`${at} must be a number`];
  }
  return [];
}

export const jsonInstruction = (schema: object) =>
  `Reply with only a JSON object, and no other text, that matches this JSON Schema:\n${JSON.stringify(schema)}`;

export const retryInstruction = (problem: string) => `Your reply could not be used: ${problem}. Reply again with only the JSON object.`;

function check(reply: string, schema: Schema): { value: unknown } | { problem: string } {
  try {
    const value = lastJsonObject(reply);
    const problems = schemaProblems(value, schema);
    return problems.length ? { problem: problems.join('; ') } : { value };
  } catch (error) {
    return { problem: (error as Error).message };
  }
}

/** The reply's JSON object, asking once more with what was wrong if it doesn't match the schema. */
export async function parseReply(reply: string, schema: Schema, again: (instruction: string) => Promise<string>): Promise<unknown> {
  let result = check(reply, schema);
  if ('problem' in result) result = check(await again(retryInstruction(result.problem)), schema);
  if ('problem' in result) throw new Error(`The AI coach's reply did not have the expected form: ${result.problem}`);
  return result.value;
}
