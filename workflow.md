# PPPM Flow Deck (Showcase Format)

## Slide 01 - End-to-End Product Journey
```mermaid
flowchart LR
    A[Open App] --> B{Auth Choice}
    B --> B1[Guest Login]
    B --> B2[Sign In / Sign Up]
    B --> B3[Google Sign-In]
    B1 --> C[Dashboard]
    B2 --> C
    B3 --> C
    C --> D[Create Memory Capsule]
    D --> E[Upload Voice/Text/Image/Video]
    E --> F[AI Processing]
    F --> G[Interleaved Output]
    G --> H[Save + Share + Revisit]
```

## Slide 02 - Auth and Recovery Flow
```mermaid
flowchart TD
    A[Sign In / Sign Up] --> B[Captcha Check]
    B --> C{Credentials Valid?}
    C -- Yes --> D[Issue Access + Refresh Tokens]
    D --> E{Remember Me?}
    E -- Yes --> F[30-Day Rotating Refresh Session]
    E -- No --> G[Standard Session]
    C -- No --> H[Forgot Password]
    H --> I[Enter Email]
    I --> J[Send OTP]
    J --> K[Verify OTP]
    K --> L[Temporary Recovery Session]
    L --> M[Force Password Change]
    M --> N[Revoke Old Sessions]
```

## Slide 03 - AI Orchestration Flow
```mermaid
flowchart LR
    A[User Request] --> B{Task Router}
    B -->|Quick chat/help/summary| C[GenAI SDK + Gemini]
    B -->|Visual memory generation| D[ADK Pipeline]
    D --> D1[Scene Plan]
    D1 --> D2[Narrative Build]
    D2 --> D3[Visual Assembly]
    C --> E[Response Composer]
    D3 --> E
    E --> F[Interleaved Story Output]
```

## Slide 04 - Reminder and Push Lifecycle
```mermaid
flowchart TD
    A[Reminder Engine] --> B{Manual or Smart}
    B -->|Manual| C[User sets time/day/message type]
    B -->|Smart| D[Score signals: last active, events, stress, inactivity]
    C --> E[Schedule]
    D --> E
    E --> F{Quiet hours / Daily cap OK?}
    F -- No --> G[Reschedule or Snooze]
    F -- Yes --> H{Push Permission?}
    H -- Yes --> I[Send Push]
    H -- No --> J[Fallback: In-app feed / Optional email]
    I --> K[Show Why this reminder]
    J --> K
    K --> L["Need Boost Now (60s capsule)"]
```

## Slide 05 - Data and Cloud Architecture
```mermaid
flowchart TB
    UI[Frontend App] --> API[Backend API on Cloud Run]
    API --> SQL[Cloud SQL: canonical users/sessions/capsules/reminders/security]
    API --> GCS[Cloud Storage: media in/out]
    API --> FS[Firestore: ephemeral transcripts/results state]
    API --> GEM[Gemini API]
    API --> ADK[ADK Agents]
    API --> Q[Cloud Tasks / PubSub workers]
    API --> SCH[Cloud Scheduler]
    API --> SUP[Support Ticketing]
```

## Slide 06 - DFD Level 0 (Context)
```mermaid
flowchart LR
    U[End User] <--> P[PPPM Platform]
    P <--> G[Gemini API / ADK]
    P <--> C[Google Cloud Services]
    P <--> S[Support Team]
    S --> U
```

## Slide 07 - DFD Level 1 (Core Processes)
```mermaid
flowchart TB
    U[End User]

    P1[1.0 Auth and Session Management]
    P2[2.0 Capsule Ingestion]
    P3[3.0 AI Orchestration and Generation]
    P4[4.0 Reminder and Notification Engine]
    P5[5.0 Support and Safety Escalation]

    D1[(Cloud SQL)]
    D2[(Cloud Storage)]
    D3[(Firestore State)]

    X1[Gemini API / ADK]
    X2[Push Delivery Provider]
    X3[Support Console]

    U -->|signup/signin/google/guest| P1
    P1 <--> D1

    U -->|voice/text/image/video inputs| P2
    P2 --> D2
    P2 --> D3
    P2 --> P3

    P3 <--> X1
    P3 --> D1
    P3 --> D2
    P3 --> D3
    P3 -->|interleaved output + boost capsule| U

    U -->|reminder preferences| P4
    P4 <--> D1
    P4 <--> D3
    P4 --> X2
    X2 -->|push notifications| U

    U -->|help request / contact us| P5
    P5 --> D1
    P5 --> X3
    P5 -->|human/AI support response| U
    P3 -->|high-risk AI event| P5
```

## Slide 08 - Security Control Overlay
- Captcha on sign-in/sign-up with adaptive risk checks.
- OTP: 10-minute expiry, max attempts, cooldown, hash-only storage.
- Remember-me: HttpOnly Secure cookie + refresh rotation + token-family revoke.
- CSRF protection on cookie-auth routes.
- Linked devices: show active sessions, revoke single/all sessions.
- Enumeration protection: generic responses and no existence leaks.

## Slide 09 - ER Diagram (SQL Core Entities)
```mermaid
erDiagram
    USER ||--o{ AUTH_IDENTITY : has
    USER ||--o{ SESSION : has
    USER ||--o{ OTP_CHALLENGE : receives
    USER ||--o{ MEMORY_CAPSULE : creates
    USER ||--o{ REMINDER_PREFERENCE : sets
    USER ||--o{ REMINDER_SCHEDULE : creates
    USER ||--o{ NOTIFICATION_DELIVERY : receives
    USER ||--o{ NOTIFICATION_CONSENT_EVENT : changes
    USER ||--o{ PROCESSING_JOB : runs
    USER ||--o{ SUPPORT_TICKET : opens

    MEMORY_CAPSULE ||--o{ MEDIA_ASSET : contains
    MEMORY_CAPSULE ||--o{ PROCESSING_JOB : processed_by
    REMINDER_SCHEDULE ||--o{ NOTIFICATION_DELIVERY : emits

    USER {
      string id PK
      string email UK
      string username UK
      string locale
      string theme_mode
      bool two_fa_enabled
    }

    AUTH_IDENTITY {
      string id PK
      string user_id FK
      string provider
      string provider_user_id
    }

    SESSION {
      string id PK
      string user_id FK
      string refresh_token_hash
      string token_family_id
      string device_type
      datetime last_active_at
      datetime expires_at
      datetime revoked_at
    }

    OTP_CHALLENGE {
      string id PK
      string user_id FK "nullable"
      string email
      string purpose
      string otp_hash
      int attempts
      datetime expires_at
      datetime consumed_at
    }

    MEMORY_CAPSULE {
      string id PK
      string user_id FK
      string status
      string language
      datetime created_at
    }

    MEDIA_ASSET {
      string id PK
      string capsule_id FK
      string type
      string gcs_uri
    }

    REMINDER_PREFERENCE {
      string id PK
      string user_id FK
      string timezone
      int daily_cap
      bool opt_out_all
    }

    REMINDER_SCHEDULE {
      string id PK
      string user_id FK
      string kind
      string message_type
      datetime scheduled_at
      bool enabled
    }

    NOTIFICATION_DELIVERY {
      string id PK
      string user_id FK
      string schedule_id FK
      string channel
      string status
      datetime sent_at
    }

    NOTIFICATION_CONSENT_EVENT {
      string id PK
      string user_id FK
      string channel
      string action
      datetime created_at
    }

    PROCESSING_JOB {
      string id PK
      string user_id FK
      string capsule_id FK
      string idempotency_key UK
      string status
      string stage
      int eta_seconds
    }

    SUPPORT_TICKET {
      string id PK
      string user_id FK
      string priority
      string status
      datetime created_at
    }
```

## Slide 10 - Key Design Notes
- Primary key is immutable `user.id` (UUID/CUID/ULID).
- `username` is unique public handle, not primary key.
- `TRANSCRIPT` and generated `AI_RESULT` are Firestore state entities, not SQL Prisma tables.
- Delete flow is immediate account lock + 30-day recovery window before hard delete.
- Cost control: quick tasks use a single Gemini call; heavy generation runs asynchronously via queue-backed ADK pipeline.
