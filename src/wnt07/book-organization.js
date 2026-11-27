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

function validateNameInput(input, label) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError(`${label} details must be an object.`);
  }
  const keys = Object.keys(input);
  if (
    keys.length !== 1
    || keys[0] !== 'name'
    || typeof input.name !== 'string'
    || !isNonblankString(input.name)
  ) {
    throw new TypeError(`${label} must contain a valid name.`);
  }
}

function validateDependencies({
  books,
  chapters,
  entries,
  tags,
  entryTags,
  entryBooks,
  entryChapters,
  auditLog,
  createId,
  now,
}) {
  const requiredMethods = [
    [books, ['create', 'findById', 'update', 'delete', 'list'], 'Books'],
    [chapters, ['create', 'findById', 'update', 'delete', 'list', 'listByBookId'], 'Chapters'],
    [entries, ['findById'], 'Entries'],
    [tags, ['findById'], 'Tags'],
    [entryTags, ['add', 'remove', 'listForEntry'], 'Entry Tags'],
    [entryBooks, ['add', 'remove', 'listForEntry', 'listForBook', 'detachBook'], 'Entry Books'],
    [entryChapters, ['add', 'remove', 'listForEntry', 'detachChapter'], 'Entry Chapters'],
    [auditLog, ['record'], 'Audit Log'],
  ];

  if (typeof createId !== 'function' || typeof now !== 'function') {
    throw new TypeError('Book organization requires ID and clock functions.');
  }
  for (const [dependency, methods, label] of requiredMethods) {
    if (!dependency || methods.some((method) => typeof dependency[method] !== 'function')) {
      throw new TypeError(`${label} dependency does not implement the required methods.`);
    }
  }
}

/**
 * Coordinates local Book, Chapter, Tag, and Entry association operations.
 * Mutations record audit events and, when provided, pending changes. These
 * writes are sequential and are not wrapped in a service-level transaction.
 *
 * @param dependencies - books, chapters, entries, tags, entryTags, entryBooks,
 *   entryChapters and auditLog repositories; createId and now factories; and
 *   an optional pendingChanges repository.
 * @returns Operations for organization and association lookup.
 * @throws {TypeError} If required dependencies are missing or incomplete.
 */
function createBookOrganizationService(dependencies) {
  if (!dependencies || typeof dependencies !== 'object') {
    throw new TypeError('Book organization dependencies are required.');
  }
  const {
    books,
    chapters,
    entries,
    tags,
    entryTags,
    entryBooks,
    entryChapters,
    auditLog,
    createId,
    now,
    pendingChanges,
  } = dependencies;
  validateDependencies(dependencies);

  async function recordEvent(event, resourceId) {
    await auditLog.record({
      event,
      resourceId,
      occurredAt: now().toISOString(),
    });
  }

  async function recordLocalChange(operation, resourceType, resourceId, payload) {
    if (!pendingChanges) {
      return;
    }
    await pendingChanges.enqueue({
      operation,
      resourceType,
      resourceId,
      payload,
    });
  }

  function associationResourceId(resourceType, ...ids) {
    return `${resourceType}:${JSON.stringify(ids)}`;
  }

  async function requireEntry(entryId) {
    return requireRecord(await entries.findById(entryId), 'Entry', entryId);
  }

  async function requireBook(bookId) {
    return requireRecord(await books.findById(bookId), 'Book', bookId);
  }

  async function requireChapter(chapterId) {
    return requireRecord(await chapters.findById(chapterId), 'Chapter', chapterId);
  }

  async function createNamedRecord(repository, kind, input, additionalFields = {}) {
    validateNameInput(input, kind);
    const record = await repository.create({
      id: createId(),
      ...input,
      ...additionalFields,
    });
    const resourceType = kind.toLowerCase();
    await recordLocalChange('create', resourceType, record.id, record);
    await recordEvent(`${kind.toLowerCase()}.create`, record.id);
    return record;
  }

  async function updateNamedRecord(repository, kind, id, changes) {
    await requireRecord(await repository.findById(id), kind, id);
    validateNameInput(changes, kind);
    const record = await repository.update(id, changes);
    requireRecord(record, kind, id);
    await recordLocalChange('update', kind.toLowerCase(), id, record);
    await recordEvent(`${kind.toLowerCase()}.update`, id);
    return record;
  }

  /**
   * Creates a Book using the local repository's name-based representation.
   * @param input - Object containing only a nonblank name.
   * @returns The saved Book.
   * @throws {TypeError} If the input is invalid.
   */
  async function createBook(input) {
    return createNamedRecord(books, 'Book', input);
  }

  /**
   * Replaces the name of an existing local Book.
   * @param bookId - Existing Book ID.
   * @param changes - Object containing only a nonblank name.
   * @returns The updated Book.
   * @throws {Error} If the Book does not exist or cannot be updated.
   */
  async function updateBook(bookId, changes) {
    return updateNamedRecord(books, 'Book', bookId, changes);
  }

  /**
   * Deletes a Book and its Chapters, detaching their Entries rather than
   * deleting those Entries. Chapter deletions are queued before Book deletion.
   * @param bookId - Existing Book ID.
   * @returns A promise that resolves after deletion and audit recording.
   * @throws {Error} If the Book or a dependent Chapter cannot be deleted.
   */
  async function deleteBook(bookId) {
    const book = await requireBook(bookId);
    const bookChapters = await chapters.listByBookId(bookId);
    /* eslint-disable no-await-in-loop -- Preserve sequential operations and failure order. */
    for (const chapter of bookChapters) {
      await deleteChapter(chapter.id);
    }
    /* eslint-enable no-await-in-loop */
    await entryBooks.detachBook(bookId);
    await recordLocalChange('delete', 'book', bookId, book);
    const deleted = await books.delete(bookId);
    if (!deleted) {
      throw new Error(`Book ${bookId} could not be deleted.`);
    }
    await recordEvent('book.delete', bookId);
  }

  /**
   * Creates a Chapter under an existing Book.
   * @param bookId - Parent Book ID.
   * @param input - Object containing only a nonblank name.
   * @returns The saved Chapter including its parent Book ID.
   * @throws {Error} If the Book is missing or the input is invalid.
   */
  async function createChapter(bookId, input) {
    await requireBook(bookId);
    return createNamedRecord(chapters, 'Chapter', input, { bookId });
  }

  /**
   * Replaces the name of an existing local Chapter.
   * @param chapterId - Existing Chapter ID.
   * @param changes - Object containing only a nonblank name.
   * @returns The updated Chapter.
   * @throws {Error} If the Chapter is missing or cannot be updated.
   */
  async function updateChapter(chapterId, changes) {
    return updateNamedRecord(chapters, 'Chapter', chapterId, changes);
  }

  /**
   * Deletes a Chapter after detaching its Entry associations; Entries remain.
   * @param chapterId - Existing Chapter ID.
   * @returns A promise that resolves after deletion and audit recording.
   * @throws {Error} If the Chapter is missing or cannot be deleted.
   */
  async function deleteChapter(chapterId) {
    const chapter = await requireChapter(chapterId);
    await entryChapters.detachChapter(chapterId);
    await recordLocalChange('delete', 'chapter', chapterId, chapter);
    const deleted = await chapters.delete(chapterId);
    if (!deleted) {
      throw new Error(`Chapter ${chapterId} could not be deleted.`);
    }
    await recordEvent('chapter.delete', chapterId);
  }

  /**
   * Adds a Tag to an existing Entry and records the association change.
   * @param entryId - Existing Entry ID.
   * @param tagId - Existing Tag ID.
   * @returns A promise that resolves after the association and audit write.
   */
  async function addTagToEntry(entryId, tagId) {
    await requireEntry(entryId);
    requireRecord(await tags.findById(tagId), 'Tag', tagId);
    await entryTags.add(entryId, tagId);
    const resourceId = associationResourceId('entryTagAssociation', entryId, tagId);
    await recordLocalChange('create', 'entryTagAssociation', resourceId, { entryId, tagId });
    await recordEvent('entry.tag.add', entryId);
  }

  /**
   * Removes a Tag association without deleting the Tag or Entry.
   * @param entryId - Existing Entry ID.
   * @param tagId - Existing Tag ID.
   * @returns A promise that resolves after the change and audit write.
   */
  async function removeTagFromEntry(entryId, tagId) {
    await requireEntry(entryId);
    requireRecord(await tags.findById(tagId), 'Tag', tagId);
    await entryTags.remove(entryId, tagId);
    const resourceId = associationResourceId('entryTagAssociation', entryId, tagId);
    await recordLocalChange('delete', 'entryTagAssociation', resourceId);
    await recordEvent('entry.tag.remove', entryId);
  }

  /**
   * Adds a direct Book association, independent of Chapter-derived links.
   * @param entryId - Existing Entry ID.
   * @param bookId - Existing Book ID.
   * @returns A promise that resolves after the change and audit write.
   */
  async function addBookAssociation(entryId, bookId) {
    await requireEntry(entryId);
    await requireBook(bookId);
    await entryBooks.add(entryId, bookId, 'direct');
    const resourceId = associationResourceId('entryBookAssociation', entryId, bookId);
    await recordLocalChange('create', 'entryBookAssociation', resourceId, { entryId, bookId });
    await recordEvent('entry.book-association.add', entryId);
  }

  /**
   * Removes only the direct Book association; Chapter-derived links remain.
   * @param entryId - Existing Entry ID.
   * @param bookId - Existing Book ID.
   * @returns A promise that resolves after the change and audit write.
   */
  async function removeBookAssociation(entryId, bookId) {
    await requireEntry(entryId);
    await requireBook(bookId);
    await entryBooks.remove(entryId, bookId, 'direct');
    const resourceId = associationResourceId('entryBookAssociation', entryId, bookId);
    await recordLocalChange('delete', 'entryBookAssociation', resourceId);
    await recordEvent('entry.book-association.remove', entryId);
  }

  /**
   * Associates an Entry with a Chapter and records its derived parent-Book
   * association separately from any direct Book association.
   * @param entryId - Existing Entry ID.
   * @param chapterId - Existing Chapter ID.
   * @returns A promise that resolves after the change and audit write.
   */
  async function addChapterAssociation(entryId, chapterId) {
    await requireEntry(entryId);
    const chapter = await requireChapter(chapterId);
    await requireBook(chapter.bookId);
    await entryChapters.add(entryId, chapterId);
    await entryBooks.add(entryId, chapter.bookId, 'chapter-derived');
    const resourceId = associationResourceId('entryChapterAssociation', entryId, chapterId);
    await recordLocalChange('create', 'entryChapterAssociation', resourceId, {
      entryId,
      chapterId,
    });
    await recordEvent('entry.chapter-association.add', entryId);
  }

  /**
   * Removes a Chapter association and removes the derived parent-Book link
   * only if no other associated Chapter belongs to that Book.
   * @param entryId - Existing Entry ID.
   * @param chapterId - Existing Chapter ID.
   * @returns A promise that resolves after the change and audit write.
   */
  async function removeChapterAssociation(entryId, chapterId) {
    await requireEntry(entryId);
    const chapter = await requireChapter(chapterId);
    await entryChapters.remove(entryId, chapterId);

    const hasOtherChapterInBook = await hasChapterAssociationForBook(
      entryId,
      chapter.bookId,
      chapterId,
    );
    if (!hasOtherChapterInBook) {
      await entryBooks.remove(entryId, chapter.bookId, 'chapter-derived');
    }
    const resourceId = associationResourceId('entryChapterAssociation', entryId, chapterId);
    await recordLocalChange('delete', 'entryChapterAssociation', resourceId);
    await recordEvent('entry.chapter-association.remove', entryId);
  }

  async function hasChapterAssociationForBook(entryId, bookId, excludedChapterId) {
    const associations = await entryChapters.listForEntry(entryId);
    /* eslint-disable no-await-in-loop -- Preserve sequential operations and failure order. */
    for (const association of associations) {
      const associatedChapterId = association.chapterId || association.id;
      if (associatedChapterId !== excludedChapterId) {
        const associatedChapter = await chapters.findById(associatedChapterId);
        if (associatedChapter && associatedChapter.bookId === bookId) {
          return true;
        }
      }
    }
    /* eslint-enable no-await-in-loop */
    return false;
  }

  /**
   * Resolves Entries associated with a Book, omitting missing Entry records.
   * @param bookId - Existing Book ID.
   * @returns The Entries resolved from the Book association repository.
   * @throws {Error} If the Book is missing.
   */
  async function listEntriesForBook(bookId) {
    await requireBook(bookId);
    const associations = await entryBooks.listForBook(bookId);
    const linkedEntries = await Promise.all(
      associations.map((association) => entries.findById(association.entryId)),
    );
    return linkedEntries.filter(Boolean);
  }

  return {
    addTagToEntry,
    removeTagFromEntry,
    listTagsForEntry(entryId) {
      return entryTags.listForEntry(entryId);
    },
    createBook,
    listBooks() {
      return books.list();
    },
    getBook(bookId) {
      return books.findById(bookId);
    },
    updateBook,
    deleteBook,
    createChapter,
    listChapters(bookId) {
      return chapters.listByBookId(bookId);
    },
    getChapter(chapterId) {
      return chapters.findById(chapterId);
    },
    updateChapter,
    deleteChapter,
    addBookAssociation,
    removeBookAssociation,
    addChapterAssociation,
    removeChapterAssociation,
    listChaptersForEntry(entryId) {
      return entryChapters.listForEntry(entryId);
    },
    listEntriesForBook,
  };
}

module.exports = {
  createBookOrganizationService,
};
