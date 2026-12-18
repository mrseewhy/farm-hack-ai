# Design system

## Design direction

Create a calm, text-first chat interface familiar to users of modern AI chat products. Use original branding and copy. Prioritize legibility, low visual noise, and touch-friendly controls for farmers using phones in varied lighting conditions.

The admin area uses the same tokens and component library, with a denser dashboard layout. Keep farmer and admin navigation separate so a farmer is never shown admin controls.

## FarmHack AI identity

The mark forms an F from a curved stem and a separate leaf. A tapered cut through the stem suggests a leaf vein. Keep that gap open when resizing the mark.

- Use the shared `Brand` component in the shared navigation on public, account and chat screens. The outlined lettering stays the same in every language.
- For print and slides, use [the primary SVG](public/brand/farmhack.svg) on pale backgrounds or [the reversed SVG](public/brand/farmhack-dark.svg) on dark ones. Leave at least half the symbol height clear around the logo.
- For small or square placements, use [the mark](public/brand/farmhack-mark.svg) or [the reversed mark](public/brand/farmhack-dark-mark.svg). The green tile in [profile.png](public/brand/profile.png) includes space for a circular WhatsApp crop. Use the 192px and 512px exports for app icons.
- The second leaf uses `#60AE54` on light surfaces and `#BBF47E` on dark surfaces. Reserve these accents for the symbol. Text and controls use the semantic palette below.

## Public pages and chat

- Lead with the crop question. Address growers across regions. Keep guest limits out of promotional copy and explain data handling in the privacy notice. Link to the live web chat and clearly labelled examples. Keep the language switch and sample crop choices independent of real chat usage.
- The homepage hero should fill **75–85% of the viewport height**, targeting **80vh** excluding navigation. Check phones, tablets and desktops. Allow room for enlarged text.
- Use the shared section spacing for public content. Allow 80px above and below each section on phones, 96px on tablets and 128px on large screens.
- Use the warm field background on the homepage, interior headers, accounts and new chats. Pair the farmer photograph with the yellow leaf example. Use the maize field visit for partner outreach.
- Reuse the small crop illustrations in sample questions and the crop picker. Keep the crop name visible alongside each illustration.
- Show the uncertainty level at the start of each assessment, the reason in the answer and local escalation advice in a distinct section. Keep professional consultations and field follow-up framed as pilot proposals.
- WhatsApp is a team contact link when configured. Web chat handles AI assessments.

## Foundation

- **Framework:** Next.js, Tailwind CSS, shadcn/ui.
- **Theme:** light, dark, and system preference using CSS variables. A visible theme toggle offers light/dark selection; persist the choice.
- **Typography:** Bricolage Grotesque for the wordmark and English page headings. Use the locally hosted [variable font](app/fonts/bricolage-grotesque.woff2) at 600 for headings. The [SIL Open Font License](app/fonts/bricolage-grotesque-OFL.txt) accompanies it. Keep the system sans-serif stack for body copy, controls, chat and translated headings to preserve Yoruba, Hausa and Igbo character coverage.
- **Spacing:** 4px base scale. Main chat column maximum width about 768px; content may narrow on phones.
- **Radii:** medium rounding for controls and cards, larger rounding for composer; avoid excessive pill shapes.
- **Icons:** Lucide icons with text labels or accessible names.
- **Motion:** subtle transitions only; respect `prefers-reduced-motion`.

## Semantic colour tokens

Use shadcn/ui CSS-variable tokens so components work in both themes. The active palette comes from `app/globals.css`.

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `background` | `#FFFFFF` | `#0B211A` | Chat canvas |
| `foreground` | `#122F24` | `#F1F5EF` | Primary text |
| `card` | `#FFFFFF` | `#112E23` | Sidebar and surfaces |
| `muted` | `#EEF2EB` | `#273229` | Hover and secondary surfaces |
| `muted-foreground` | `#506458` | `#B7CBBF` | Secondary text |
| `primary` | `#106445` | `#A3E3AD` | Send and active controls |
| `primary-foreground` | `#FFFFFF` | `#102016` | Text on primary |
| `border` | `#D9E4D9` | `#344237` | Dividers and inputs |
| `destructive` | `#B42318` | `#F97066` | Errors and deletion |

Meet WCAG AA contrast for actual text sizes; adjust token values if testing finds a failure. Use colour and text/icon together for states.

## Layout

### Authentication

- `/login` and `/signup` share the illustrated account layout with `/forgot-password` and `/reset-password`. Keep the form first on narrow screens.
- Form width around 400px on desktop, full-width with safe padding on mobile.
- Each screen includes page title, labelled inputs, primary submit button, error area, and a clear link to the other auth screen.
- Signup includes a preferred language selector for English, Yoruba, Hausa, and Igbo.
- Theme toggle appears in the top-right.

### Profile and settings

- Use the illustrated account layout with the site navigation and compact copyright footer. Place the page title, description and signed-in identity beside the settings panel on desktop and above it on mobile.
- Group language, password and data export in one panel. Use the same password controls as sign-in and show feedback beside the relevant action.
- Return to the active conversation when opened from a saved chat. Administrators return to the dashboard.

### Chat, desktop

- Keep the site navigation and compact copyright footer. Inside the same 80rem frame, use a rounded 240–272px history panel for new chats, saved conversations, profile and sign-out. Keep the brand and theme control in the site navigation.
- Account area includes a Profile & settings link above the sign-in/sign-out action.
- Main panel fills remaining width. The conversation content has a centred maximum width and ample side padding.
- The signed-in welcome screen shares the green background and farmland illustration with the account pages. Centre the prompt and composer above the fields. Keep the artwork off the reading surface in saved conversations.
- Keep the reply composer visible while messages scroll. Show the start of the latest answer so the first action is visible. Use the same full-width response cards for guest and signed-in guidance.
- User and assistant messages are visually distinct without relying only on colour. Assistant replies can have structured sections for signs, possible causes, questions, and actions.

### Chat, mobile

- Sidebar becomes a drawer opened from the header. Use shadcn/ui `Sheet` with focus management.
- Put Chats beside the site menu in the main header. Keep theme selection in the menu. Show the active conversation heading with a shortcut for a new chat.
- Composer stays visible above mobile safe-area inset and adapts when the keyboard opens.
- Upload previews and action buttons remain touch-friendly (at least 44px targets where practical).

### Admin dashboard

- Use the site navigation, green illustrated page header and compact footer across the dashboard, crop guidance and conversation review. Keep the navigation and content in the same 80rem frame as chat.
- At desktop sizes, use a 256px sidebar with dashboard, review queue, crop guidance and AI health links. Keep the signed-in profile and sign-out action together. Below 1024px, move these controls into the Admin drawer.
- Show activity totals first. The photo report total counts conversations with farmer photos. Separate pending and follow-up reports from completed decisions, five reports per page. Link each row to the exact assessment.
- Show failed data requests separately from empty states. Place the last 24 hours of AI health below the queue, with costs, latency and issue details available on demand.
- Use a restrained warning colour for flagged assessments; show status text alongside colour. Do not use charts without enough data to justify them.
- Guidance management follows a clear `Draft → In review → Published` status flow, with reviewer and last-updated information visible.

## Components

Use shadcn/ui components as the base, then style with project tokens:

| Component | Purpose |
| --- | --- |
| `Button` | Send, new chat, auth actions, theme control |
| `Input`, `Label`, `Form` | Auth fields and validation |
| `Textarea` | Growing chat composer |
| `Sheet` | Mobile history drawer |
| `ScrollArea` | Sidebar history and conversation scrolling where appropriate |
| `DropdownMenu` | Account actions and theme choices |
| `Select` | Language choice |
| `Avatar` | Optional sender identity |
| `Skeleton` | Loading history/messages |
| `Alert`, `Toast` | Errors, retries, and upload feedback |
| `Dialog` | Confirm destructive history/image actions |
| `Card`, `Table`, `Badge` | Admin metrics, review queue, and guidance status |

## States and copy

- **Empty chat:** short prompt such as “What’s happening to your crops?” plus concise photo guidance.
- **Uploading:** visible progress or pending state; prevent duplicate submission.
- **Thinking:** non-jarring loading indicator and status text.
- **Uncertain result:** say what is visible, what is only a possibility, and what extra information would help.
- **Error:** explain what failed and offer retry without erasing the draft.
- **No history:** simple empty message and `New chat` action. Do not populate a new account with invented conversations.

## Accessibility and localization

- Keyboard-operable controls, visible focus rings, form labels, descriptive upload controls, and announcement of new messages where appropriate.
- Do not force all-caps text; allow longer translated phrases to wrap.
- Verify Yoruba diacritics, Hausa spelling, Igbo characters, and line wrapping in each theme.
- Use clear plain-language labels. Avoid unexplained agronomy terms in farmer-facing copy.

## UI acceptance checklist

- Root, login, signup, empty chat, active chat, history selection, admin dashboard, and mobile drawers look coherent in both themes.
- Composer starts centred in an empty chat and appears at the bottom after the conversation begins.
- History remains accessible on mobile and desktop.
- Theme preference persists and no flash of the wrong theme appears on load.
- UI can be demonstrated with mock data before backend integration.
