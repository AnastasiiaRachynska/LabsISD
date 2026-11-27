'use strict';

const { createEntryCaptureService } = require('../wnt06/entry-capture');
const { createBookOrganizationService } = require('../wnt07/book-organization');
const { createEntryRelationshipService } = require('../wnt08/entry-relationships');
const { createEntrySearchService } = require('../wnt09/entry-search');
const { createExportService } = require('../wnt10/export');
const { createSynchronizationService } = require('../wnt12/synchronization');
const { createExpoFileStorage } = require('./expo-file-storage');
const { initializeLocalDatabase } = require('./local-database');
const { createSqliteRepositories } = require('./sqlite-repositories');
const { createSqliteSyncStore } = require('./sqlite-sync-store');

/**
 * Opens and initializes local storage, then wires the repositories and
 * domain services. Synchronization is available only when syncApi is supplied.
 * The caller owns the returned database connection and its lifecycle.
 *
 * @param {object} options - Dependencies; fileStorage may override Expo storage.
 * @param {Function} options.openDatabase - Opens and returns the SQLite database.
 * @param {Function} options.createId - Creates a unique ID.
 * @param {Function} [options.now] - Supplies the current time.
 * @param {object} [options.syncApi] - Optional synchronization transport.
 * @param {Function} [options.syncApi.pushChanges] - Pushes a payload with an
 *   idempotency key and resolves to a response containing status and body.
 * @param {Function} [options.syncApi.pullChanges] - Pulls changes using an
 *   optional cursor and resolves to a response containing status and body.
 * @returns The initialized database, repositories, services, and optional
 *   synchronization service (null when no sync API is supplied).
 * @throws {Error} If dependencies, database initialization, or service setup fail.
 */
async function createApplication({
  openDatabase,
  createId,
  now = () => new Date(),
  fileStorage,
  syncApi,
} = {}) {
  if (typeof openDatabase !== 'function' || typeof createId !== 'function') {
    throw new TypeError('Application startup requires database and ID factories.');
  }
  if (typeof now !== 'function') {
    throw new TypeError('Application startup requires a clock function.');
  }

  const database = await openDatabase();
  await initializeLocalDatabase(database);
  const repositories = createSqliteRepositories(database, { now });
  const tagRepository = repositories.tags;
  repositories.tags = {
    ...tagRepository,
    async create(tag) {
      const savedTag = await tagRepository.create(tag);
      await repositories.pendingChanges.enqueue({
        operation: 'create',
        resourceType: 'tag',
        resourceId: savedTag.id,
        payload: savedTag,
      });
      await repositories.auditLog.record({
        event: 'tag.create',
        resourceId: savedTag.id,
        occurredAt: now().toISOString(),
      });
      return savedTag;
    },
    async update(id, changes) {
      const updatedTag = await tagRepository.update(id, changes);
      if (updatedTag) {
        await repositories.pendingChanges.enqueue({
          operation: 'update',
          resourceType: 'tag',
          resourceId: id,
          payload: updatedTag,
        });
        await repositories.auditLog.record({
          event: 'tag.update',
          resourceId: id,
          occurredAt: now().toISOString(),
        });
      }
      return updatedTag;
    },
    async delete(id) {
      const existingTag = await tagRepository.findById(id);
      const deleted = await tagRepository.delete(id);
      if (deleted && existingTag) {
        await repositories.pendingChanges.enqueue({
          operation: 'delete',
          resourceType: 'tag',
          resourceId: id,
          payload: existingTag,
        });
        await repositories.auditLog.record({
          event: 'tag.delete',
          resourceId: id,
          occurredAt: now().toISOString(),
        });
      }
      return deleted;
    },
  };
  if (
    syncApi !== undefined
    && (!syncApi || typeof syncApi.pushChanges !== 'function'
      || typeof syncApi.pullChanges !== 'function')
  ) {
    throw new TypeError('Application sync API must implement pushChanges and pullChanges.');
  }
  const synchronization = syncApi
    ? createSynchronizationService({
      pendingChanges: repositories.pendingChanges,
      syncMetadata: repositories.syncMetadata,
      syncApi,
      localStore: createSqliteSyncStore(database),
      conflicts: repositories.conflicts,
      createId,
      auditLog: repositories.auditLog,
      now,
    })
    : null;
  const exportFileStorage = fileStorage || createExpoFileStorage({ createId });
  const serviceDependencies = {
    ...repositories,
    pendingChanges: repositories.pendingChanges,
    auditLog: repositories.auditLog,
    createId,
    now,
  };

  return {
    database,
    repositories,
    synchronization,
    entryCapture: createEntryCaptureService({
      entries: repositories.entries,
      pendingChanges: repositories.pendingChanges,
      auditLog: repositories.auditLog,
      createId,
      now,
    }),
    bookOrganization: createBookOrganizationService(serviceDependencies),
    entryRelationships: createEntryRelationshipService({
      entries: repositories.entries,
      entryLinks: repositories.entryLinks,
      pendingChanges: repositories.pendingChanges,
      auditLog: repositories.auditLog,
      now,
    }),
    entrySearch: createEntrySearchService({
      entries: repositories.entries,
    }),
    exportService: createExportService({
      entries: repositories.entries,
      books: repositories.books,
      chapters: repositories.chapters,
      entryBooks: repositories.entryBooks,
      entryChapters: repositories.entryChapters,
      fileStorage: exportFileStorage,
      auditLog: repositories.auditLog,
      now,
    }),
  };
}

module.exports = {
  createApplication,
};
