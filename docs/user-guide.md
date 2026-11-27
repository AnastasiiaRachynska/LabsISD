# User Guide

The Expo app currently provides local-storage status and a basic API account
and synchronization screen. It does not yet provide mobile screens for
capturing or organizing creative content.

This guide covers the mobile account/synchronization controls and the resource
workflows currently accessible through the REST API. Swagger UI is a
developer/testing interface, not a replacement for the missing writing
screens. For installation and server startup, see the [README](../README.md).

## Current availability

| Workflow | Available now |
| --- | --- |
| Create accounts and authenticate | Mobile account screen and REST API through Swagger UI |
| Configure the API endpoint and request synchronization | Mobile account/sync screen |
| Create, retrieve, update, and delete Entries, Books, Chapters, and Tags | REST API through Swagger UI; no mobile content screens |
| Create and remove Entry–Tag and Entry–Book Associations, Entry–Chapter Associations, and Entry Links | REST API through Swagger UI; no mobile content screens |
| Quick Capture, browse or edit content, and search | No mobile content interface; search is not an API operation |
| Export an Entry or Book Project | No user-facing interface or API operation |
| View the unresolved-conflict count | Mobile account/sync screen |
| Resolve a Sync Conflict by choosing a version | No user-facing interface |

## Mobile app: Account and synchronization

Start the API and Expo app as described in the [README](../README.md). In the
app's **API account and sync** section:

1. Enter the API root URL and select **Save server URL**. On the same computer,
   use `http://127.0.0.1:3000`. On a physical phone, use the computer's LAN
   address, such as `http://192.168.1.10:3000`; the phone and computer must be
   on the same trusted network.
2. Select **Create account** or **Sign in**, then enter an email and password.
   Passwords must contain at least eight characters. Successful registration
   is followed by sign-in, and the app stores the session credentials securely.
3. After signing in, select **Sync now** to push pending local changes and pull
   server changes. The screen reports uploaded/downloaded counts and the number
   of unresolved conflicts.
4. Select **Sign out** to clear the saved session from the app. Local data
   remains on the device.

The current app has no mobile screens for creating or browsing Entries, so
there may be no user-created content to synchronize. It displays the unresolved
conflict count but does not yet provide controls to choose a local or server
version. Use the REST API workflows below for resource testing.

## Open Swagger UI

Start the API as described in the [README](../README.md), then open
[`http://127.0.0.1:3000/docs`](http://127.0.0.1:3000/docs). The OpenAPI contract
is also available at `/openapi.yaml`.

Use the operation's **Try it out** action to send a request. Swagger UI is
intended here for API exploration and testing, not as the eventual writing
interface.

### Sign in to Swagger UI

1. Expand **Authentication** and use `POST /api/v1/auth/register` to register,
   or `POST /api/v1/auth/login` for an existing account. Passwords must contain
   at least eight characters.
2. Copy the `accessToken` from the login response.
3. Select **Authorize**, enter the access token, and confirm. Swagger UI adds
   the Bearer authorization header to protected requests.

Account data and resources are scoped to the signed-in user. You do not need
to provide a `userId`.

### Create and organize Entries

1. Use `POST /api/v1/entries` to create an Entry. `content` is required and
   cannot be blank. `title` is optional; when omitted or blank, the server
   derives the Display Title from Content. `entryType` may be one of:
   `Character`, `Scene`, `Plot Idea`, `World-building`, `Dialogue/Phrase`, or
   `General Note`. If omitted, it defaults to `General Note`.
2. Save the returned Entry `id`; use it in later operations.
3. To add structure, create a Book with `POST /api/v1/books`, then create a
   Chapter under it with `POST /api/v1/books/{bookId}/chapters`. The API uses
   `title` for Book and Chapter names.
4. Create a Tag with `POST /api/v1/tags`. Assign it to an Entry with
   `POST /api/v1/entry-tag-associations`.
5. Associate an Entry directly with a Book using
   `POST /api/v1/entry-book-associations`, or with a Chapter using
   `POST /api/v1/entry-chapter-associations`. A Chapter Association also
   implies an association with its parent Book; this is tracked separately
   from a direct Book Association.
6. Link two distinct Entries using `POST /api/v1/entry-links`. An Entry Link is
   unlabeled and symmetric: it is visible from both Entries.

Use the operation's **Try it out** action in Swagger UI. Its request schema
shows the required fields and accepted values. Collection endpoints are
paginated; follow `nextCursor` when it is returned.

### Update or delete API resources

For versioned Entry, Book, Chapter, or Tag operations:

1. Retrieve the resource and note its `ETag` response header.
2. Supply that exact value in the `If-Match` header when updating or deleting.
   The API requires this precondition to prevent overwriting a newer version.
3. If another update has occurred, retrieve the resource again and use its
   latest `ETag`.

Deleting an Entry also removes its Entry Links. Deleting a Book or Chapter
retains associated Entries and removes their association to the deleted
resource.

## Troubleshooting

- **Swagger UI cannot load the contract:** confirm the API is running, then
  reload `/docs` and check that `/openapi.yaml` opens.
- **Swagger UI shows 401:** sign in through the API and authorize Swagger UI
  with the returned access token.
- **An API request returns 401 or 403:** confirm that Swagger UI is authorized
  with a current access token for the account that owns the resource.
- **An update or delete returns 428 or 412:** provide the latest `If-Match`
  ETag from a resource retrieval before retrying.
