# Help and support

Everything under `/help`: guides, support requests, the staff help desk and the
status page. The API is `/api/support`.

## Who answers what

1. A signed-in person sends a request from `/help/contact`. It goes to their
   school. School admins and registrars answer it in `/help/desk`.
2. School staff can answer, add an internal note that the person never sees, or
   pass the request to MySl8te support.
3. MySl8te support (`platform_admin`) answers what schools pass on.
4. A person who is not signed in can name their school, and the request goes
   there. Without a school it goes to MySl8te support. They get a private link,
   `/help/track#<key>`. The
   key is after the `#`, so it is not sent to the server in the address. The
   page sends it in the `X-Support-Token` header.

Both sides get a notification or an email when there is a new reply. Requester
links open `/help/requests/<id>`. Staff links open `/help/desk/<id>`.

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
