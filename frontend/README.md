# Vajihi Scout Mumbra

**A digital platform for scout and band organisation management.**

![Version](https://img.shields.io/badge/version-4.0.0-5B4FCE)
![Expo](https://img.shields.io/badge/Expo-SDK%2054-000020?logo=expo)
![React Native](https://img.shields.io/badge/React%20Native-0.81-61DAFB?logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-Python-009688?logo=fastapi&logoColor=white)
![MongoDB](https://img.shields.io/badge/Database-MongoDB-47A248?logo=mongodb&logoColor=white)
![Status](https://img.shields.io/badge/status-Pre--release%20validation-orange)

## Overview

Vajihi Scout Mumbra is a full-stack organisational management application designed for the day-to-day operations of Vajihi Scout & Band, Mumbra. It brings attendance, membership, fees, uniforms, inventory and organisational communication into a single platform.

The project aims to reduce manual record keeping, improve accountability, simplify administrative workflows and give members convenient access to their own records. It supports administrators, members with delegated permissions and regular members through role-aware interfaces and backend authorization.

## Features

| Module | Capabilities |
| --- | --- |
| Dashboard | Role-aware attendance and fee summaries, quick actions and notifications |
| Authentication | Login, registration, session management and email OTP password recovery |
| Attendance | Practice, Khidmat and Duties; session marking, editing, history, statistics and Excel exports |
| Fees | Monthly and annual records, payment verification, outstanding balances, reminders, administrative corrections and Excel reporting |
| Uniforms | Catalogue, component-level stock, assignments, returns and personal assignment records |
| Inventory | Instruments and other organisational items, stock management, assignment history and returns |
| Members | Searchable member directory, profiles, delegated permissions and administrative operations |
| Positions and badges | Position assignment, role indicators and appreciation badges |
| Notifications | In-app notifications and native push notification integration |
| About | Organisation history, instruments, uniforms, positions, rules and penalties |
| Settings | Profile and password management, theme preferences, notification and privacy preferences, support and logout |

Native push delivery and full enforcement of all preferences remain subject to final production verification.

## Technology stack

| Layer | Technology |
| --- | --- |
| Mobile and web frontend | React Native, Expo SDK 54, React 19, TypeScript |
| Navigation | Expo Router, React Navigation |
| UI | Expo Linear Gradient, vector icons, responsive utilities, light/dark themes |
| State and session management | React Context, AsyncStorage |
| API communication | Axios and Fetch, REST APIs |
| Backend | Python, FastAPI, Uvicorn |
| Database | MongoDB Atlas, Motor / PyMongo |
| Authentication | Session tokens, bcrypt password hashing, email OTP recovery |
| Email | SMTP with STARTTLS |
| Reporting | Excel workbook exports |
| Notifications | Expo Notifications |
| Build tooling | EAS Build, Metro, TypeScript, ESLint |

## Architecture

```mermaid
flowchart TD
    U[Admin / Delegated Member / Member] --> F[Expo React Native Application]
    F --> N[Expo Router and Route Guards]
    N --> C[Auth and Theme Contexts]
    N --> S[Feature Screens and API Services]
    C --> S
    S -->|REST API / Session Token| B[FastAPI Backend]
    B --> A[Authentication and Authorization]
    A --> L[Business Logic]
    L --> D[(MongoDB Atlas)]
    L --> E[SMTP Email Service]
    L --> P[Expo Push Service]
    L --> X[Excel Export Modules]
```

The frontend handles presentation, navigation and client-side validation. The backend is responsible for authorization, business rules and persistent data. MongoDB transactions are used in critical attendance, fees and inventory workflows to help maintain consistency across related records.

## Access control

The application supports five independent delegated permissions: `attendance`, `fees`, `inventory`, `uniforms` and `members`.

| Capability | Administrator | Relevant delegated permission | Regular member |
| --- | :---: | :---: | :---: |
| View permitted personal records and catalogues | Yes | Yes | Yes |
| Mark or edit attendance | Yes | Yes | No |
| Manage fee collection | Yes | Yes | No |
| Manage inventory | Yes | Yes | No |
| Manage uniforms | Yes | Yes | No |
| Access member management | Yes | Yes | No |
| Grant permissions | Yes | No | No |
| Assign positions | Yes | No | No |
| Administrative deletion and financial corrections | Yes | No | No |

Delegated access is scoped to the corresponding module. Record ownership and operation-specific restrictions also apply. Frontend route guards improve navigation safety but do not replace server-side authorization. The full permission matrix is part of the remaining integration and security review.

## Project structure

```text
scout-app/
├── frontend/
│   ├── app/
│   │   ├── (tabs)/             # Home, attendance, fees, inventory, profile
│   │   ├── admin/              # Administrative screens
│   │   ├── abouts/             # Organisation information
│   │   ├── inventory/          # Catalogue and item workflows
│   │   ├── _layout.tsx         # Root navigation and route protection
│   │   └── ...                 # Authentication and feature screens
│   ├── assets/                 # Branding, fonts and uniform images
│   ├── components/             # Shared UI components
│   ├── contexts/               # Authentication and theme state
│   ├── services/               # API, fees, admin and notifications
│   ├── utils/                  # Responsive sizing and typography
│   ├── app.json
│   ├── eas.json
│   ├── package.json
│   └── package-lock.json
├── backend/
│   ├── exports/
│   │   ├── attendance_export.py
│   │   └── fees_export.py
│   ├── server.py
│   └── requirements.txt
└── README.md
```

## Getting started

### Prerequisites

- Node.js 20.19 or later supported by Expo SDK 54 (use a supported LTS release)
- npm and Git
- Python and a virtual environment compatible with `backend/requirements.txt`
- MongoDB replica set or Atlas cluster with transaction support
- Expo Go compatible with SDK 54, or an appropriate native development build
- SMTP account for password recovery email

### Backend setup

From the repository root, using Windows PowerShell:

```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
```

Create `backend/.env` using your own values:

```dotenv
MONGO_URL=mongodb+srv://<username>:<password>@<cluster-host>/
DB_NAME=vajihi_scout
SMTP_EMAIL=your-email@example.com
SMTP_PASSWORD=your-smtp-app-password
OTP_SECRET=replace-with-a-generated-secret
```

These are the known core configuration keys, not an exhaustive production environment template. Review `server.py` for additional deployment and administrator-bootstrap settings before starting a new database. Never use the example values as real credentials.

Generate an OTP secret locally:

```powershell
python -c "import secrets; print(secrets.token_hex(32))"
```

Start the API:

```powershell
python -m uvicorn server:app --host 0.0.0.0 --port 8001 --reload
```

Local API documentation: `http://localhost:8001/docs` (when enabled).

### Frontend setup

Open a separate terminal at the repository root:

```powershell
cd frontend
npm ci
```

Create `frontend/.env`:

```dotenv
EXPO_PUBLIC_BACKEND_URL=http://YOUR_COMPUTER_LAN_IP:8001
```

For physical-device testing, use the computer's reachable LAN IP rather than `localhost`. Keep the device and development computer on the same network and allow the development port through the firewall only as needed. Use an HTTPS API URL for production. Do not put secrets in `EXPO_PUBLIC_` variables because they are bundled into the client.

```powershell
npx expo start --clear
```

Scan the QR code using a compatible Expo Go installation or use the configured development build. Native-only capabilities require an appropriate native build.

## API overview

Representative API routes (not an exhaustive contract):

| Method | Endpoint | Purpose |
| --- | --- | --- |
| POST | `/api/auth/login` | Authenticate a user |
| GET | `/api/auth/me` | Retrieve current session profile |
| POST | `/api/auth/logout` | Revoke session |
| POST | `/api/auth/send-reset-otp` | Request password recovery OTP |
| POST | `/api/auth/verify-reset-otp` | Verify recovery OTP |
| POST | `/api/auth/reset-password` | Reset password |
| GET | `/api/attendance/my-stats/{type}` | Personal attendance statistics |
| GET | `/api/fees/my/annual` | Personal annual fee records |
| GET | `/api/uniforms/catalog` | Uniform catalogue |
| GET | `/api/notifications/my` | User notifications |

Use the backend OpenAPI documentation for request schemas, response formats and the complete endpoint list.

## Reliability and security

- Session-based authentication and password hashing.
- Email-based password recovery with OTP security improvements under verification.
- Backend role and permission checks, with additional frontend protected routes.
- Transaction-based updates in critical record and stock workflows.
- Attendance submission safeguards and audit records for important operations.
- Fee payment verification, correction history and administrative restrictions.
- Request timeouts, duplicate-submission guards and error states in reviewed workflows.
- Environment-based configuration and separation of frontend and backend responsibilities.

Security is an ongoing engineering responsibility. Secure session storage, permission refresh, complete authorization regression tests, production configuration and independent security assessment remain release-readiness tasks.

## Quality checks

Run from `frontend/`:

```powershell
npx tsc --noEmit
npm run lint
npx expo install --check
npx expo-doctor
```

Run from `backend/`:

```powershell
python -m py_compile server.py
```

Latest reported frontend checks: TypeScript and ESLint passed, Expo dependencies up to date, Expo Doctor 18/18 passed. These checks do not replace runtime, integration or security testing.

### Web and Android builds

```powershell
# From frontend/
npx expo export --platform web
npx eas-cli build --platform android --profile production
```

Before a production build, configure the hosted API, EAS project access, signing credentials, native notification credentials and release environment. Validate the installed APK, native splash and launcher icon, push delivery and upgrade behavior on real devices. The web export and final production build are release validation tasks, not claims of completed deployment.

## Data protection and backups

The application handles organisational records and personal information. Restrict database access, use HTTPS, keep credentials outside version control and limit administrative privileges. Do not publish real member records, OTPs, database dumps, fee reports or screenshots containing personal information.

A manual MongoDB backup and dry-run restore validation have been performed during development. Automated backups, an isolated full restore test and a documented recovery procedure remain recommended before production release.

## Development roadmap

- [x] Core application modules and role-aware dashboard
- [x] Attendance, fees and inventory workflows
- [x] Member management and organisation information
- [x] Shared theme and API foundations
- [x] Branding configuration and central navigation guards
- [ ] Complete frontend consistency and legacy-code review
- [ ] Backend security and database integrity review
- [ ] Automated and manual integration tests across all roles
- [ ] Production hosting, CI/CD and monitoring
- [ ] Native notification, Android release and web validation

## Contributors

**Mustafa Balasinorwala** & **Mansoor Kholkha**

Developed for Vajihi Scout Mumbra.

## Usage and ownership

© 2026 Vajihi Scout Mumbra. All rights reserved, as displayed in the application.

This README does not grant an open-source license. Confirm the organisation's authorization and repository licensing terms before distributing, modifying or reusing the project outside its intended scope.
