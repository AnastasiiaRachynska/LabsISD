# LabsISD

LabsISD is a writing ideas application with an Expo/React Native mobile client,
a local SQLite store, and a Node.js HTTP API for accounts and synchronization.
The API contract is defined in [`spec/openapi.yaml`](spec/openapi.yaml) and is
available interactively through Swagger UI.

## Requirements

- A Node.js release supported by Expo SDK 58 and npm: `^22.13.0`, `^24.3.0`,
  `^26.0.0`, or `>=27.0.0`. Node.js 25 is not supported. The API uses the
  built-in `node:sqlite` module.
- Android Studio and an Android SDK to run the Android emulator (optional).
- macOS and Xcode to run the iOS simulator (optional).
- Expo Go on a physical device, or an installed emulator, to run the mobile app.

## Install

From PowerShell:

```powershell
git clone https://github.com/AnastasiiaRachynska/LabsISD.git
Set-Location LabsISD
npm ci
```

`npm ci` installs the locked application and development dependencies.

## Run the API and API documentation

The API requires `API_JWT_SECRET` to be at least 32 characters. For local
development, generate a random secret in PowerShell and start the API:

```powershell
$env:API_JWT_SECRET = ([guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N'))
npm run start:api
```

Keep this terminal open while using the API. By default, it listens on
`http://127.0.0.1:3000`.

- Swagger UI: <http://127.0.0.1:3000/docs>
- OpenAPI document: <http://127.0.0.1:3000/openapi.yaml>
- Liveness check: <http://127.0.0.1:3000/api/v1/health>

Swagger UI and its assets are served locally by the API. Protected operations
require an access token; use Swagger UI's **Authorize** control after signing
in through the documented authentication endpoints.

### API configuration

Set environment variables in the same terminal before starting the API:

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `API_JWT_SECRET` | Yes | None | JWT signing secret; at least 32 characters. Keep it private and stable across restarts. |
| `API_DATABASE_PATH` | No | `data/wnt11.sqlite` | SQLite database path. Use `:memory:` only for temporary data. |
| `HOST` | No | `127.0.0.1` | Address on which the API listens. |
| `PORT` | No | `3000` | Port from `0` to `65535`; `0` selects an available port. |

For example, to select an alternate port in PowerShell:

```powershell
$env:PORT = "3001"
npm run start:api
```

The API server does not load a `.env` file automatically.

### Connect the mobile app to the API

Start the API first. In the app's **API account and sync** section, enter the
API server URL and select **Save server URL**. On the same computer, use
`http://127.0.0.1:3000`. A physical phone cannot use the computer's loopback
address: set `HOST` to `0.0.0.0`, allow the port through the local firewall, and
enter the computer's LAN address, such as `http://192.168.1.10:3000`.

Only expose the server on a trusted local network during development. For a
production deployment, use a stable secret from a secret manager, persistent
database storage and backups, and a TLS-terminating reverse proxy. Do not expose
the development HTTP server directly to the public internet.

## Run the mobile app

In a second terminal, from the project directory:

```powershell
npm start
```

Use the Expo terminal prompt to launch an available emulator or scan the QR
code with Expo Go. Alternatively, use the platform scripts:

```powershell
npm run android
npm run ios
```

`npm run ios` requires macOS and Xcode. The Android command requires Android
Studio and an available Android emulator or device. These scripts start the
development app; this repository does not define a production mobile build
script.

## Run checks

Run the Jest test suite:

```powershell
npm test -- --runInBand
```

Run ESLint:

```powershell
npm run lint
```

Run the TypeScript check:

```powershell
npx tsc --noEmit
```

Generate a single-file Markdown API reference from source JSDoc comments:

```powershell
npm run docs:api
```

The generated file is `docs/generated-api.md`.

## Project references

- User guide: [`docs/user-guide.md`](docs/user-guide.md)
- JSDoc tag guide: [`docs/jsdoc-tags.md`](docs/jsdoc-tags.md)
- Generated source API reference: [`docs/generated-api.md`](docs/generated-api.md)
- API contract: [`spec/openapi.yaml`](spec/openapi.yaml)
- API server: [`src/wnt11/`](src/wnt11/)
- Application and local persistence setup: [`src/bootstrap/`](src/bootstrap/)
- Tests: [`tests/`](tests/)
