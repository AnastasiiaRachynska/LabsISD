'use strict';

function isNonblankString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function requireRecord(record, kind, id) {
  if (!record) {
    throw new Error(`${kind} ${id} was not found.`);
  }
  return record;
}

function validateDependencies({
  entries, entryLinks, auditLog, now,
}) {
  const requiredMethods = [
    [entries, ['findById', 'delete'], 'Entries'],
    [entryLinks, ['add', 'remove', 'listForEntry'], 'Entry Links'],
    [auditLog, ['record'], 'Audit Log'],
  ];

  if (typeof now !== 'function') {
    throw new TypeError('Entry relationships require a clock function.');
  }
  for (const [dependency, methods, label] of requiredMethods) {
    if (!dependency || methods.some((method) => typeof dependency[method] !== 'function')) {
      throw new TypeError(`${label} dependency does not implement the required methods.`);
    }
  }
}

/**
 * Composes Entry Link and deletion operations over local repositories.
 * Writes, optional pending changes, and audit events are sequential, not
 * transactional; dependency failures are propagated to the caller.
 *
 * @param dependencies - entries, entryLinks, auditLog, now, and optional
 *   pendingChanges repositories or factories.
 * @returns Operations for links and Entry deletion.
 * @throws {TypeError} If required dependencies are invalid.
 */
function createEntryRelationshipService(dependencies) {
  if (!dependencies || typeof dependencies !== 'object' || Array.isArray(dependencies)) {
    throw new TypeError('Entry relationship dependencies are required.');
  }
  const {
    entries, entryLinks, auditLog, now, pendingChanges,
  } = dependencies;
  validateDependencies(dependencies);

  async function enqueueChange(operation, resourceType, resourceId, payload) {
    if (pendingChanges) {
      await pendingChanges.enqueue({
        operation, resourceType, resourceId, payload,
      });
    }
  }

  function entryLinkResourceId(entryId, linkedEntryId) {
    const ids = [entryId, linkedEntryId].sort();
    return `entryLink:${JSON.stringify(ids)}`;
  }

  async function requireEntry(entryId) {
    if (!isNonblankString(entryId)) {
      throw new TypeError('Entry ID must be a nonblank string.');
    }
    return requireRecord(await entries.findById(entryId), 'Entry', entryId);
  }

  async function recordEvent(event, resourceId) {
    const timestamp = now();
    if (!(timestamp instanceof Date) || !Number.isFinite(timestamp.getTime())) {
      throw new TypeError('Clock must return a valid Date.');
    }
    await auditLog.record({
      event,
      resourceId,
      occurredAt: timestamp.toISOString(),
    });
  }

  async function changeEntryLink(entryId, linkedEntryId, operation, event) {
    if (!isNonblankString(linkedEntryId)) {
      throw new TypeError('Linked Entry ID must be a nonblank string.');
    }
    if (entryId === linkedEntryId) {
      throw new TypeError('An Entry cannot be linked to itself.');
    }
    await requireEntry(entryId);
    await requireEntry(linkedEntryId);
    await entryLinks[operation](entryId, linkedEntryId);
    const resourceId = entryLinkResourceId(entryId, linkedEntryId);
    await enqueueChange(
      operation === 'add' ? 'create' : 'delete',
      'entryLink',
      resourceId,
      operation === 'add' ? { entryIds: [entryId, linkedEntryId] } : undefined,
    );
    await recordEvent(event, entryId);
  }

  /**
   * Adds a symmetric link between two existing, distinct Entries.
   * @param entryId - First Entry ID.
   * @param linkedEntryId - Other Entry ID.
   * @returns A promise that resolves after the link and change are recorded.
   * @throws {TypeError} If IDs are invalid or identical.
   * @throws {Error} If either Entry does not exist.
   */
  async function addEntryLink(entryId, linkedEntryId) {
    await changeEntryLink(entryId, linkedEntryId, 'add', 'entry.link.add');
  }

  /**
   * Removes a symmetric link and optionally queues the deletion for sync.
   * @param entryId - First Entry ID.
   * @param linkedEntryId - Other Entry ID.
   * @returns A promise that resolves after the removal and audit event.
   * @throws {TypeError} If IDs are invalid or identical.
   * @throws {Error} If either Entry does not exist.
   */
  async function removeEntryLink(entryId, linkedEntryId) {
    await changeEntryLink(entryId, linkedEntryId, 'remove', 'entry.link.remove');
  }

  /**
   * Resolves the other endpoints of an Entry's links, omitting missing records.
   * @param entryId - Existing Entry ID.
   * @returns The resolved linked Entries.
   * @throws {Error} If the source Entry does not exist.
   */
  async function listLinkedEntries(entryId) {
    await requireEntry(entryId);
    const links = await entryLinks.listForEntry(entryId);
    const linkedEntries = await Promise.all(
      links.map((link) => entries.findById(link.entryId)),
    );
    return linkedEntries.filter(Boolean);
  }

  /**
   * Removes an Entry's links before deleting it and queues corresponding
   * changes when a pending-change repository is supplied.
   * @param entryId - Existing Entry ID.
   * @returns A promise that resolves after deletion and audit recording.
   * @throws {Error} If the Entry is missing or deletion fails.
   */
  async function deleteEntry(entryId) {
    const entry = await requireEntry(entryId);
    const links = await entryLinks.listForEntry(entryId);
    /* eslint-disable no-await-in-loop -- Preserve sequential operations and failure order. */
    for (const link of links) {
      await entryLinks.remove(entryId, link.entryId);
      await enqueueChange(
        'delete',
        'entryLink',
        entryLinkResourceId(entryId, link.entryId),
      );
    }
    /* eslint-enable no-await-in-loop */
    const deleted = await entries.delete(entryId);
    if (!deleted) {
      throw new Error(`Entry ${entryId} could not be deleted.`);
    }
    await enqueueChange('delete', 'entry', entryId, entry);
    await recordEvent('entry.delete', entryId);
  }

  return {
    addEntryLink,
    removeEntryLink,
    listLinkedEntries,
    deleteEntry,
  };
}

module.exports = {
  createEntryRelationshipService,
};
