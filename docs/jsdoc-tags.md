# JSDoc Tags Used in the Source Code

The JavaScript source uses JSDoc comment blocks (`/** ... */`) to describe
service and module contracts. The tags currently used are `@param`, `@returns`,
and `@throws`. This file describes their usage in this repository; it is not
generated API documentation.

## `@param`

Documents a function parameter. Include the parameter name and describe its
expected value, constraints, or purpose. Add a type when it clarifies the
contract. The source contains both descriptive and typed forms:

```js
/**
 * @param options - An entries repository with an asynchronous list method.
 * @returns A service exposing searchEntries.
 * @throws {TypeError} If the repository is unavailable.
 */
```

For an options object, document important properties with dotted names. Mark
optional properties using square brackets:

```js
/**
 * @param {object} options - Dependencies used to initialize the application.
 * @param {Function} options.openDatabase - Opens the SQLite database.
 * @param {Function} [options.now] - Supplies the current time.
 */
```

## `@returns`

Describes the function's returned value. For asynchronous functions, describe
what the returned promise resolves to. Include relevant result details, such
as whether the result can represent a missing record.

## `@throws`

Documents an error type and the condition that causes it. For an asynchronous
function, this also describes a rejection from its returned promise. Document
the expected validation and operational failures rather than promising that a
function never fails.

## Writing and reviewing comments

- Place the JSDoc block immediately before the function or service it
  documents.
- Keep parameter names, types, return descriptions, and failure conditions
  consistent with the implementation.
- Describe important usage constraints and side effects where relevant.
- Do not add tags such as `@example` as though they were an established
  project convention; they are not currently used in the source.

The documented service contracts are illustrated in
`src/wnt06/entry-capture.js`, `src/wnt09/entry-search.js`,
`src/wnt11/api-server.js`, and `src/wnt12/synchronization.js`.

## Generate the single-file API reference

Run `npm run docs:api` from the repository root. The command uses JSDoc to
parse the source comments and writes one Markdown file to
`docs/generated-api.md`.
