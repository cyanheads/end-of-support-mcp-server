/**
 * @fileoverview Python release constraints in standalone packaging environment markers.
 * @module services/resolver/python-marker
 */

const PYTHON = /^python_(?:full_)?version$/i;
const VARIABLE =
  '(?:python_(?:full_)?version|os_name|sys_platform|platform_(?:release|system|version|machine|python_implementation)|implementation_(?:name|version)|extras?|dependency_groups)';
const OPERAND = String.raw`(?:${VARIABLE}|"[^"]*"|'[^']*'|v?\d[\d.*]*)`;
const NEXT_ITEM = new RegExp(String.raw`[,\n;]| and (?!(?:${VARIABLE})\b)(?=[a-z@])`, 'i');
const CLAUSE = new RegExp(
  String.raw`(${OPERAND})\s*(===?|!=|[<>]=?|~=|(?:not\s+)?in)\s*(${OPERAND})`,
  'iy',
);
const REVERSE = new Map([
  ['<', '>'],
  ['>', '<'],
  ['<=', '>='],
  ['>=', '<='],
  ['==', '=='],
  ['!=', '!='],
]);

/**
 * Keep comparisons that constrain Python independently of platform. If a branch
 * permits an arbitrary Python version, or grouping cannot be expressed as a flat
 * range, leave the release open. Never evaluate the marker on the server's OS.
 */
export function pythonMarker(input: string): { text: string; end: number } | undefined {
  if (!/python_(?:full_)?version\b/i.test(input)) return;
  const separator = NEXT_ITEM.exec(input);
  const text = separator ? input.slice(0, separator.index) : input;
  if (
    !/python_(?:full_)?version\b/i.test(text) ||
    !/^[\s(]*(?:["']|python_|os_name|sys_platform|platform_|implementation_|extras?|dependency_groups)/i.test(
      text,
    ) ||
    !/(?:[<>!~]|==|\bin\b)/.test(text)
  )
    return;
  return {
    text: markerRange(text),
    end: separator ? separator.index + separator[0].length : input.length,
  };
}

function markerRange(text: string): string {
  const bounds: string[] = [];
  const groups = [{ start: 0, alternative: false }];
  let needClause = true;
  let branch = 0;
  for (let i = 0; i < text.length; ) {
    const ch = text[i] ?? '';
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    const group = groups.at(-1);
    if (!group) return 'python';
    if (!needClause) {
      if (ch === ')') {
        if (groups.length === 1 || (group.alternative && bounds.length > group.start))
          return 'python';
        groups.pop();
        i++;
        continue;
      }
      if (text.startsWith('or', i)) {
        if (groups.length === 1) {
          if (bounds.length === branch) return 'python';
          bounds.push('or');
          branch = bounds.length;
        } else group.alternative = true;
        i += 2;
      } else if (text.startsWith('and', i)) i += 3;
      else return 'python';
      needClause = true;
      continue;
    }
    if (ch === '(') {
      groups.push({ start: bounds.length, alternative: false });
      i++;
      continue;
    }
    CLAUSE.lastIndex = i;
    const clause = CLAUSE.exec(text);
    if (!clause) return 'python';
    const [, lhs = '', op = '', rhs = ''] = clause;
    i = CLAUSE.lastIndex;
    needClause = false;
    if (!PYTHON.test(lhs) && !PYTHON.test(rhs)) continue;
    const sign = PYTHON.test(lhs) ? op : REVERSE.get(op);
    const value = (PYTHON.test(lhs) ? rhs : lhs).replace(/["']/g, '');
    if (!sign || sign.includes('in') || !/^v?\d+(?:\.\d+)*(?:\.\*)?$/.test(value)) return 'python';
    // Marker equality restricts a release, unlike an installed distribution pin.
    bounds.push(sign.startsWith('=') ? `>=${value},<=${value}` : `${sign}${value}`);
  }
  if (needClause || groups.length !== 1 || bounds.length === branch) return 'python';
  return `python ${bounds.join(' ')}`;
}
