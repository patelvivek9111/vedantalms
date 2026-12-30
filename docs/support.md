# Help and support

Everything under `/help`: guides, support requests, the staff help desk and the
status page. The API is `/api/support`.

## Who answers what

1. A signed-in person sends a request from `/help/contact`. It goes to their
   school. School admins and registrars answer it in `/help/desk`.
2. School staff can answer, add an internal note that the person never sees, or
   pass the request to MySl8te support.
3. MySl8te support (`platform_admin`) answers what schools pass on. A request
   that a school leaves late for 2 of its open days (`passOnAt`) goes there by
   itself, with the school's internal notes.
4. A person who is not signed in can name their school, and the request goes
   there. Without a school it goes to MySl8te support. They get a private link,
   `/help/track#<key>`. The
   key is after the `#`, so it is not sent to the server in the address. The
   page sends it in the `X-Support-Token` header.

The Help menu shows people with a desk how many requests are waiting
(`WaitingCount.tsx`). Notifications are also saved for them, but only the student
and teacher dashboard has a bell, so other roles get an email instead. A desk's
emails go to the address in its settings. Requester
links open `/help/requests/<id>`. Staff links open `/help/desk/<id>`.

MySl8te's own admins land on `/admin/platform`. It lists requests that schools
passed on (`escalatedBy: 'school'`) or did not answer in time (`'late'`) first,
then their other late requests, new enquiries, and every school. Help desk is in
their menu, and its **Passed on** list holds the same requests.

## The desk

| | Registrar | School admin | MySl8te support |
| --- | --- | --- | --- |
| Answer, tag, join and write down requests | yes | yes | yes, once passed on |
| Requests from school admins | no | yes | yes |
| Saved replies | yes | yes | own list |
| Reports | yes | yes, with who answered | yes, with counts per school |
| Hours and rules | read | change | change own |

- **Reply times** (`workingTime.js`, `deskConfig.service.js`). Each priority has a
  target in working minutes. The clock starts when the person writes and stops
  when the desk answers. A request without a reply by `dueAt` is late.
- **Regular work** (`supportSweep.service.js`). Every five minutes, and when
  someone's Help menu asks for the count, it passes on requests that a school
  left late for too long, sends one reminder per late reply, closes answered
  requests nobody wrote back to, and tells admins once a month that the report
  is ready. If the server sleeps, as on a free Render plan, this happens when it
  wakes up. Late requests still show as late in the list.
- **Two people at once.** An open request asks the server every 20 seconds
  whether it changed and who else has it open (`supportPresence`, gone after two
  minutes).
- **Search** looks through one lowercase field, `search`, that is built on save.
  It holds the number, subject, name, email, tags and the start of the first
  message. It does not look through replies.

## Settings

All are optional.

| Variable | What it does |
| --- | --- |
| `SUPPORT_RECIPIENT` | Email address for messages to MySl8te support. Falls back to `CONTACT_INQUIRY_RECIPIENT`. |
| `SUPPORT_GUEST_MAX` | Requests from one network without signing in, in 15 minutes. Default 15. |
| `SUPPORT_PUBLIC_MAX` | Other calls without signing in from one network, in 15 minutes. Default 300. |
| `SUPPORT_USER_MAX` | Requests and replies from one person in an hour. Default 30. Staff who answer requests have no limit. |

Email uses the same mail settings as the rest of the app (see `.env.example`).
Without them, requests still work inside the app but nobody gets an email.

## Change a guide

Guides are in `frontend/src/pages/help/guides`, one file per audience. Copy an
existing entry. Text supports `**bold**` for the exact label on a button and
links to other guides.

- Use the label as it appears on screen. If you rename a button, search the
  guides for the old name.
- Pictures go in `frontend/public/help` as WebP. Use a sample school, never real
  student data.
- Run `npx vitest run tests/unit/utils/helpGuides.test.ts` in `frontend`. It
  checks links, pictures and search.

## Status notices

MySl8te support writes notices in the help desk. A current notice shows on the
help home page and on `/help/status`. The status page also checks the app and
the database when it opens.
