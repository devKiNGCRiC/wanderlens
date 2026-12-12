# Play Console: Data safety answers

Answers for **App content → Data safety**, worked out from the code (October 2026). If a feature changes what data the app collects, update this file and the Play Console form together, and keep `docs/privacy.html` in step.

## Overview questions

| Question | Answer |
|---|---|
| Does your app collect or share any of the required user data types? | **Yes** |
| Is all of the user data collected by your app encrypted in transit? | **Yes** (HTTPS everywhere) |
| Do you provide a way for users to request that their data is deleted? | **Yes**, in the app and at the web link below |
| Account deletion URL | `https://<your-github-username>.github.io/wanderlens/delete-account.html` |
| Privacy policy URL (Policy → App content → Privacy policy) | `https://<your-github-username>.github.io/wanderlens/privacy.html` |

**"Shared" means something specific to Google.** Sending data to a *service provider* that processes it on your behalf, such as Supabase, Gemini, Groq or Sentry, is **not** sharing. So every type below is **Collected: Yes, Shared: No**.

**Optional vs required.** Required means the user can't use the app without it. Only the account basics are required.

## Data types

| Category → type | Collected | Shared | Ephemeral only? | Required or optional | Purposes |
|---|---|---|---|---|---|
| **Location** → Approximate location | Yes | No | No | Optional | App functionality |
| **Location** → Precise location | Yes | No | No | Optional | App functionality |
| **Personal info** → Name | Yes | No | No | Required | App functionality, Account management |
| **Personal info** → Email address | Yes | No | No | Required | Account management |
| **Personal info** → User IDs | Yes | No | No | Required | App functionality, Account management |
| **Personal info** → Other info (bio, home city, country, trip, interests) | Yes | No | No | Optional | App functionality, Personalization |
| **Photos and videos** → Photos | Yes | No | No | Optional | App functionality |
| **Photos and videos** → Videos (chat) | Yes | No | No | Optional | App functionality |
| **Audio** → Voice or sound recordings (voice notes) | Yes | No | No | Optional | App functionality |
| **Files and docs** → Files and docs (chat documents) | Yes | No | No | Optional | App functionality |
| **Messages** → Other in-app messages | Yes | No | No | Optional | App functionality |
| **App activity** → Other user-generated content (spots, comments, notes) | Yes | No | No | Optional | App functionality |
| **App activity** → Other actions (likes, saves, connections) | Yes | No | No | Optional | App functionality |
| **App info and performance** → Crash logs | Yes | No | No | Optional | Analytics |
| **App info and performance** → Diagnostics | Yes | No | No | Optional | Analytics |
| **Device or other IDs** | Yes | No | No | Optional | Analytics |

Notes on specific rows:
- **Location:** live location is used without being stored. It's saved only when the user posts a spot or shares a location in chat, so it isn't "ephemeral only".
- **Crash logs, diagnostics and device IDs:** Sentry, release builds only. `sendDefaultPii` is off, so no IP address or user identity is sent. Sentry still generates an anonymous installation ID, which is why "Device or other IDs" is declared. Users can't switch crash reporting off, but answering "Optional" is common for crash reporting. Choose "Required" if you'd rather be conservative.
- **Not collected, so answer No:** financial info, health and fitness, contacts, calendar, web browsing, installed apps, SMS or call logs, race, religion, sexual orientation, and political views.

## Related Play Console sections

- **Ads:** No ads.
- **App access:** reviewers must be able to sign in. Give them a **test account** (email and password) with onboarding already done and a few spots posted.
- **Content rating questionnaire:** user-generated content (yes), users can interact or exchange messages (yes), shares location with other users (yes, spot locations and shared locations in chat), no violence or gambling. Expect a teen or mature rating because of user interaction.
- **Target audience:** **18+**, matching the privacy policy.
- **Government apps, financial features, health:** No.
- **Generative AI:** declare it. Trail suggestions and caption suggestions are AI-generated. Google Play requires a way to report offensive AI output: both have a "Report this suggestion" button (`components/ReportSheet.tsx`). Spots, comments, messages, groups and people can be reported too.
