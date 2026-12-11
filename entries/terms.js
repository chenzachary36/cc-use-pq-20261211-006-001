export class ExhibitError extends Error {
  constructor(status, code, message, facts = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.facts = facts;
  }
}

export function requireRule(condition, code, message, facts = {}) {
  if (!condition) throw new ExhibitError(422, code, message, facts);
}

export function conflict(condition, code, message, facts = {}) {
  if (!condition) throw new ExhibitError(409, code, message, facts);
}

export function exists(value, label) {
  if (value === undefined || value === null) throw new ExhibitError(404, 'NOT_FOUND', label + '不存在');
  return value;
}

export function fields(value, allowed, label) {
  requireRule(value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === allowed.length
    && allowed.every(key => Object.hasOwn(value, key)), 'FIELDS', label + '字段不符', { allowed });
}

export function text(value, label, max) {
  requireRule(typeof value === 'string' && value.trim() && value.trim().length <= max
    && !/[\u0000-\u001f\u007f]/.test(value), 'TEXT', label + '长度或格式不符');
  return value.trim();
}

export function code(value, label) {
  requireRule(typeof value === 'string' && /^[A-Z][A-Z0-9-]{1,27}$/.test(value),
    'CODE', label + '格式不符');
  return value;
}

export function choice(value, options, label) {
  requireRule(options.includes(value), 'CHOICE', label + '超出约定范围', { options });
  return value;
}

export function integer(value, low, high, label) {
  requireRule(Number.isSafeInteger(value) && value >= low && value <= high,
    'NUMBER', label + '超出范围', { low, high });
  return value;
}
