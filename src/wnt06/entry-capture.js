'use strict';

/** Preset Entry Types accepted by capture and update operations. */
const ENTRY_TYPES = [
  'Character',
  'Scene',
  'Plot Idea',
  'World-building',
  'Dialogue/Phrase',
  'General Note',
];

const EDITABLE_FIELDS = new Set([
  'content',
  'title',
  'entryType',
  'tags',
  'bookAssociations',
  'chapterAssociations',
  'entryLinks',
]);

const ASSOCIATION_FIELDS = [
  'tags',
  'bookAssociations',
  'chapterAssociations',
  'entryLinks',
];

function isNonblankString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function deriveDisplayTitle(content) {
  const first25Characters = content.slice(0, 25);
  const newlineIndex = first25Characters.indexOf('\n');

  if (newlineIndex !== -1) {
    return `${first25Characters.slice(0, newlineIndex)}...`;
  }

  if (content.length > 25) {
    return `${first25Characters}...`;
  }

  return first25Characters;
}

function resolveTitle(content, title) {
  const explicitTitle = isNonblankString(title) ? title : null;
  return {
    title: explicitTitle,
    displayTitle: explicitTitle || deriveDisplayTitle(content),
  };
}

function defaultToEmptyArray(value) {
  return value === undefined ? [] : value;
}

function validateContent(content) {
  if (!isNonblankString(content)) {
    throw new TypeError('Entry Content must be a nonblank string.');
  }
}

function validateEntryType(entryType) {
  if (!ENTRY_TYPES.includes(entryType)) {
    throw new TypeError('Entry Type must be one of the preset Entry Types.');
  }
}

function validateAssociations(values) {
  for (const field of ASSOCIATION_FIELDS) {
    if (hasOwn(values, field) && !Array.isArray(values[field])) {
      throw new TypeError(`${field} must be an array.`);
    }
  }
}

/**
 * Composes local Entry capture with pending-change and audit recording.
 * The repositories are called sequentially; this service does not wrap them
 * in a transaction, so callers must handle failures after a write.
 *
 * @param options - Entry repository, pendingChanges and auditLog repositories,
 *   createId string factory, and now Date factory.
 * @returns The Entry create, update, lookup, and list operations.
 * @throws {TypeError} If a required dependency is missing.
 */
function createEntryCaptureService({
  entries, pendingChanges, auditLog, createId, now,
}) {
  if (
    !entries
    || !pendingChanges
    || !auditLog
    || typeof createId !== 'function'
    || typeof now !== 'function'
  ) {
    throw new TypeError('Entry capture requires repositories, logging, ID, and clock dependencies.');
  }
  if (
    typeof entries.create !== 'function'
    || typeof entries.findById !== 'function'
    || typeof entries.update !== 'function'
    || typeof entries.list !== 'function'
    || typeof pendingChanges.enqueue !== 'function'
    || typeof auditLog.record !== 'function'
  ) {
    throw new TypeError('Entry capture dependencies do not implement the required methods.');
  }

  /**
   * Captures an Entry and records its creation for synchronization and audit.
   *
   * @param input - Nonblank content; optional title, preset entryType, and
   *   association arrays. Omitted entryType defaults to General Note.
   * @returns The saved Entry. A blank or omitted title produces a Display
   *   Title derived from content, and omitted association arrays are empty.
   * @throws {TypeError} If content, type, or association fields are invalid.
   */
  async function createEntry(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new TypeError('Entry details must be provided as an object.');
    }
    validateContent(input.content);

    const entryType = input.entryType === undefined ? 'General Note' : input.entryType;
    validateEntryType(entryType);

    const entry = {
      id: createId(),
      content: input.content,
      ...resolveTitle(input.content, input.title),
      entryType,
      tags: defaultToEmptyArray(input.tags),
      bookAssociations: defaultToEmptyArray(input.bookAssociations),
      chapterAssociations: defaultToEmptyArray(input.chapterAssociations),
      entryLinks: defaultToEmptyArray(input.entryLinks),
    };
    validateAssociations(entry);

    const savedEntry = await entries.create(entry);
    await recordChange('create', entry.id, savedEntry);
    return savedEntry;
  }

  /**
   * Updates supported Entry fields and records the resulting Entry for sync.
   * The Display Title is recalculated from the effective content and title.
   *
   * @param id - Nonblank local Entry ID.
   * @param changes - Nonempty object of supported editable fields; association
   *   values must be arrays, and a title may be a string, null, or undefined.
   * @returns the updated Entry.
   * @throws {TypeError} For invalid IDs or changes.
   * @throws {Error} If the Entry is missing or the repository cannot update it.
   */
  async function updateEntry(id, changes) {
    if (!isNonblankString(id)) {
      throw new TypeError('Entry ID must be a nonblank string.');
    }
    if (!changes || typeof changes !== 'object' || Array.isArray(changes)) {
      throw new TypeError('Entry changes must be provided as an object.');
    }
    const fields = Object.keys(changes);
    if (fields.length === 0 || fields.some((field) => !EDITABLE_FIELDS.has(field))) {
      throw new TypeError('Entry changes must contain supported editable fields.');
    }

    if (hasOwn(changes, 'content')) {
      validateContent(changes.content);
    }
    if (
      hasOwn(changes, 'title')
      && changes.title !== null
      && changes.title !== undefined
      && typeof changes.title !== 'string'
    ) {
      throw new TypeError('Entry Title must be a string or null.');
    }
    if (hasOwn(changes, 'entryType')) {
      validateEntryType(changes.entryType);
    }
    validateAssociations(changes);

    const existing = await entries.findById(id);
    if (!existing) {
      throw new Error(`Entry ${id} was not found.`);
    }

    const updatedFields = { ...changes };
    const updatedContent = updatedFields.content ?? existing.content;
    const updatedTitle = hasOwn(updatedFields, 'title')
      ? updatedFields.title
      : existing.title;
    Object.assign(updatedFields, resolveTitle(updatedContent, updatedTitle));

    const updatedEntry = await entries.update(id, updatedFields);
    if (!updatedEntry) {
      throw new Error(`Entry ${id} could not be updated.`);
    }
    await recordChange('update', id, updatedEntry);
    return updatedEntry;
  }

  async function recordChange(operation, resourceId, payload) {
    await pendingChanges.enqueue({
      operation,
      resourceType: 'entry',
      resourceId,
      payload,
    });
    await auditLog.record({
      event: `entry.${operation}`,
      resourceId,
      occurredAt: now().toISOString(),
    });
  }

  return {
    createEntry,
    updateEntry,
    /**
     * Reads an Entry without creating audit or pending-change records.
     * @param id - Entry ID passed to the repository.
     * @returns The repository's lookup result, including its missing value.
     */
    getEntry(id) {
      return entries.findById(id);
    },
    /**
     * Reads the current local Entries without recording a change.
     * @returns The repository's list result.
     */
    listEntries() {
      return entries.list();
    },
  };
}

module.exports = {
  ENTRY_TYPES,
  createEntryCaptureService,
};
