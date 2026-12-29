# RFC-0036: `@strutvane/mail-templates` 0.1, editable per-tenant transactional mail templates

- **Status:** Accepted (2026-12-29, delegated by the project lead), decision #172. Written with the 0.1 implementation (vishwajit-vm/strutvane-mail-templates branch `feat/mail-templates-0.1`, strutvane-mail-templates#1). The architecture review's amendments are folded into §2–§14; the package changes they need are §17. Built ahead of phase 6 as part of the lead's delegated batch of add-ons (RFC-0032 to RFC-0041).
- **Created:** 2026-12-28
- **Affects:** new add-on `@strutvane/mail-templates` only. No framework change; the framework gaps it found are listed in §10 (framework#106, plus #76, #95 and #99). The integration map (docs/17) rows listed in §15 are added with this RFC's acceptance.
- **Blueprint:** hub package checklist item 39 ("editable, per-tenant transactional mail templates", phase 6), `docs/research/2026-11-14-package-catalogue-v2.md` row 39 (and F9 `MailTemplateResolver`, F20 one hardened sanitiser, U9), `docs/18-v2-blueprint.md`.
- **Related:** the framework's `/mail` module (docs/06 §1: `Mailable`, `renderMailable`, `{{ placeholder }}` templates with the `@{{` escape, `escapeHtml`, the `html` tag and `trustedHtml()`, the header rules; read from framework 0.5.8), RFC-0006 (the mailable registry `queue()` needs, gap 6), RFC-0029 (framework extension points), ADR-0007 (tenancy and RLS), ADR-0008 (policy semantics), RFC-0003 (problem codes and catalogs), RFC-0016 (admin screens from the manifest), RFC-0022 (tags: the add-on this one follows in shape), integration map §2–6.

## 1. Summary

spatie/laravel-database-mail-templates for Strutvane: the developer writes each transactional mail once in code, with the variables it offers; each team (tenant) may then reword it, per language, in the admin, with drafts, a preview, a test send, publish and rollback. When a team has not changed a mail, the code default is sent.

```ts
// app/mail/welcome.ts
import { defineMailTemplate, TemplatedMailable } from '@strutvane/mail-templates'

export const welcome = defineMailTemplate({
  key: 'account.welcome',
  description: 'Sent once, right after sign-up',
  variables: {
    name: { kind: 'text', sample: 'Ada' },
    startUrl: { kind: 'url', sample: 'https://app.example.com/start' },
    trial: { kind: 'boolean', sample: true },
    steps: { kind: 'list', fields: { title: { kind: 'text', sample: 'Invite your team' } } },
  },
  defaults: {
    en: {
      subject: 'Welcome, {{ name }}',
      html: '<p>Hi {{ name }},</p>{{#trial}}<p>Your trial has started.</p>{{/trial}}<ul>{{#steps}}<li>{{ title }}</li>{{/steps}}</ul><p><a href="{{ startUrl }}">Get started</a></p>',
      text: 'Hi {{ name }}, get started: {{ startUrl }}',
    },
    de: { subject: 'Willkommen, {{ name }}', html: '…', text: '…' },
  },
})

export class WelcomeMail extends TemplatedMailable<typeof welcome> {
  constructor(user: { name: string; locale: string }) {
    super(welcome, { name: user.name, startUrl: 'https://app.example.com/start', trial: true, steps: [] }, { locale: user.locale })
  }
}
```

```ts
// app/providers/app-service-provider.ts, boot(): list the templates teams may edit
mailTemplates().register(welcome)
// anywhere: sent with the current team's published wording, in the user's language
await Mail.to(user).send(new WelcomeMail(user))
```

```text
GET  /api/_mail-templates                                  → the templates, with each locale's state
POST /api/_mail-templates/account.welcome/de/versions      → save a new version (a draft)
POST /api/_mail-templates/account.welcome/de/preview       → render a draft with the sample data
POST /api/_mail-templates/account.welcome/de/publish       → publish version 3 (or roll back to 1)
POST /api/_mail-templates/account.welcome/de/test          → send the rendered draft to one address
```

Defaults that keep it safe:

- **The template language can't run code.** Placeholders name declared variables only; there are no expressions, helpers, partials, delimiter changes or lambdas, and nothing is ever `eval`ed or compiled to a function (§4).
- **HTML is escaped by default and sanitised always.** Every value is HTML-escaped; the template's own markup passes an allowlist sanitiser when it is saved (refused if anything would be removed) and again on every render (§5).
- **No header injection.** A subject never contains a line break, from the template or from a value (§4.4).
- **Deny by default.** Nobody may list, edit, publish or test-send until the app's policy says so (§7).
- **Per team.** Overrides are stored with the tenant column, scoped by the ORM and PostgreSQL row-level security; a team never sees or changes another team's wording (§3).

## 2. Scope of 0.1

| In | How |
|---|---|
| templates declared in code: key, description, typed variables with samples, a default per locale | `defineMailTemplate()` (§4.1), registered with `mailTemplates().register()` |
| sending with the team's published wording | `TemplatedMailable` (a framework `Mailable`), resolution order in §6 |
| per-tenant overrides, per locale | the `mail_templates` table (§3), tenant column in tenancy apps |
| versions: save, list, read, publish, roll back, back to the default | `mail_template_versions` (§3); publishing an older version is the rollback |
| a logic-less template language | `{{ name }}`, `{{#section}}`, `{{^inverted}}`, `{{! comment }}`, `@{{` (§4) |
| subject + HTML + text parts | one version holds all three; the text part is optional |
| HTML safety | escaping by default; an allowlist sanitiser on save and on render (§5) |
| preview with sample data | `POST …/preview` (§7) |
| send-test | `POST …/test`: one address the policy allows, sample data only, `[Test]` subject, rate-limited (§7) |
| locale variants and a fallback chain | `de-AT` → `de` → `fallbackLocale` (§6) |
| admin screens through the manifest | a read-only `table-timeline` history screen ui draws today (§8); no editor screen until ui has a type for it (gap 4) |
| installer | `node strut install:mail-templates` (§9) |

**Not in 0.1:** a WYSIWYG or block editor in ui (no form or editor screen type exists yet, §10 gap 4); layouts shared by several templates; attachments in templates; per-user (rather than per-team) wording; app-wide overrides in a tenancy app (the code default is the app-wide wording); queueing (the framework's `queue()` for mailables is not bound yet, §10 gap 6); markdown mail; template import/export between environments; scheduled publishing; approvals (two-person publish).

## 3. Storage

Two tables, both `{ internal: true }` (never served by the generated CRUD API, never in the resource manifest: every write goes through this package's validation).

**`mail_templates`** (migration `create_mail_templates_tables`, written by the installer): one row per overridden (key, locale) of a team.

| Column | |
|---|---|
| `id` | `t.id()` |
| `tenant_id` | `t.tenant('<column>')` when the app has tenancy |
| `key` | string(150), the template's key (`account.welcome`) |
| `locale` | string(35), a BCP 47 tag in the §6 shape |
| `published_version` | integer, nullable: the version that is sent; `NULL` sends the code default |
| `latest_version` | integer, default 0: the highest version number given out (version numbers are never reused) |
| `created_at`, `updated_at` | `t.timestamps()` |
| unique | `(tenant, key, locale)` (the tenant prefix is added by the schema builder) |

**`mail_template_versions`**: one immutable row per saved version.

| Column | |
|---|---|
| `id` | `t.id()` |
| `tenant_id` | the tenant column, when the app has tenancy |
| `template_id` | `foreignId` → `mail_templates`, cascade on delete. Between tenant tables the schema builder makes it composite `(tenant, template_id)`, so a version can't point at another team's template even in raw SQL |
| `version` | integer, 1, 2, 3… per template |
| `subject` | string(255) (template source) |
| `html` | text (template source, at most `maxTemplateBytes`) |
| `text` | text, nullable |
| `author_id` | string(64), nullable: the actor's id (never an email address) |
| `created_at`, `updated_at` | `t.timestamps()` (rows are never updated; the pair keeps the ORM's defaults) |
| unique | `(template_id, version)` |

**Why versions are immutable:** a published wording must never change under a team's feet, and "what did we send on 12 May" must have an answer. Saving always creates a new version; publishing moves the `published_version` pointer; rolling back is publishing an older number; "back to default" sets it to `NULL` and keeps the history.

**History cap:** at most `maxVersions` (default 50, at most 500) versions per (team, key, locale). Saving past the cap deletes the oldest version that is not the published one, in the same transaction.

**Concurrency:** a save may send `baseVersion` (the latest version the editor loaded). If the template has moved on, the save answers `409 mail_templates_conflict` and keeps nothing. Two saves racing for the same number are settled by the unique `(template_id, version)` index: the loser answers `409` too. The first save of a (key, locale) creates the `mail_templates` row; two racing creators settle on the unique `(tenant, key, locale)` index (the loser re-reads the row and continues).

## 4. The template language

### 4.1 Definitions in code

```ts
defineMailTemplate({
  key: 'billing.invoice-paid',           // ^[a-z][a-z0-9_-]{0,63}(\.[a-z][a-z0-9_-]{0,63}){0,4}$, ≤ 150
  description: 'After a payment succeeds', // ≤ 200 code points, shown in the admin
  variables: { … },                       // ≤ 50 names: ^[a-zA-Z][a-zA-Z0-9_]{0,63}$
  defaults: { en: { subject, html, text? }, … },  // at least the fallback locale
})
```

| Variable kind | Value at send time | In a template |
|---|---|---|
| `text` | string | `{{ name }}` |
| `number` | finite number or bigint | `{{ total }}` (format money and dates in code, then pass `text`) |
| `boolean` | boolean | sections only: `{{#trial}}…{{/trial}}`, `{{^trial}}…{{/trial}}` |
| `url` | an absolute `https:` URL or a `mailto:` address (`http:` only with `allowHttp`, §9) | `{{ startUrl }}`, and the only kind allowed to start an `href` or `src` |
| `html` | `SafeHtml` from the framework's `html` tag or `trustedHtml()` (code only) | `{{ table }}`: inserted unescaped, then sanitised like the rest (§5) |
| `list` | an array (≤ `maxListItems`, default 200) of records of `text`/`number`/`boolean`/`url` fields | `{{#steps}}{{ title }}{{/steps}}`; `{{^steps}}none{{/steps}}` |

Each variable has a `sample` (lists: `fields` with samples, and an optional `sample` array); preview and send-test use only samples, never real data. `TemplatedMailable<typeof welcome>` types its data from the definition, so a missing or mistyped value fails to compile (type-level tests).

Definitions are checked when they are defined: key, names, kinds and every default is parsed, checked against its variables and sanitised (§5); a default that would lose markup to the sanitiser throws at boot, naming the template, the locale and the part. Registering two different definitions under one key is a boot error.

### 4.2 Grammar (complete)

| Tag | Meaning |
|---|---|
| `{{ name }}` | the value of a declared `text`, `number`, `url` or `html` variable (or list field, inside its section). Whitespace inside the braces is optional |
| `{{#name}} … {{/name}}` | a `boolean`: the block when true; a `list`: the block once per item, with the item's fields in scope |
| `{{^name}} … {{/name}}` | the block when the `boolean` is false or the `list` is empty |
| `{{! anything }}` | a comment, never rendered |
| `@{{` | a literal `{{` (the framework's escape) |

Anything else between `{{` and `}}` is a parse error with its line and column: triple braces `{{{ }}}`, `{{& }}`, partials `{{> }}`, delimiter changes `{{= =}}`, dotted paths, expressions, filters, calls. Names resolve against the innermost list item's fields first, then the top-level variables; a name declared nowhere in scope is an error **when the template is saved** (`unknown_variable`), so a typo never reaches a recipient. Sections must close in order (`unclosed_section`, `mismatched_section`); nesting depth ≤ 8; ≤ 2,000 tags per part. A list section may not open inside another list section (`nested_list`): list fields are plain values, so a nested list could only repeat a top-level list once per item, multiplying each send's work by the list length per level. The subject may not repeat a list (`list_in_subject`; `{{^items}}` is allowed): a subject is one short line, and a long enough list would make it too long to send.

**Why not Mustache, Handlebars or Liquid as a library?** All three are bigger than this grammar, and the parts we would turn off (lambdas, partials, helpers, dynamic lookups, `constructor` walks) are where server-side template injection lives. The renderer here is a tree walk over parsed nodes with values looked up in `Map`s built from the declared names: there is no code path from template text to code. Prototype names (`__proto__`, `constructor`, `prototype`) can't be declared.

### 4.3 Rendering

- **HTML part:** values are HTML-escaped (`& < > " '`); inside an `href` or `src` every value except a `url` variable that starts the link is percent-encoded first (a URL component: it can't add `?`, `&`, `#` or `/`; `@` stays readable for `mailto:`); `html` values are sanitised on their own as they are inserted (so one can't close or reopen the template's elements); `url` values are checked (absolute, allowed scheme) and escaped; invisible characters (§4.4) are removed from every value; then the whole output passes the sanitiser (§5).
- **Text part:** values as they are (a text body needs no escaping); `html` values are refused in the text part (`html_in_text`).
- **Subject:** like the text part, then §4.4.
- **Missing text part:** the framework sends HTML only; apps that want a text part for every mail keep it in the default.
- **Bounds:** rendered output ≤ `maxRenderedBytes` (default 1 MB) per part, and one budget of 250,000 steps (every node visited, every list item iterated, and one step per 64 characters of the template's own text written; values are bounded by bytes, not charged) shared by the parts of a mail; past either the render stops with `render_too_large`. At save time the worst case (every list at `maxListItems`) is estimated with the same count, and a template over the budget is refused (`too_much_work`); the template's own text with every list full must also fit: 256,000 bytes of markup for the HTML part (the per-send sanitiser pass costs in proportion to markup; escaped values add none) and `maxRenderedBytes` for the text part (`too_large_with_lists`). Definitions are checked with the largest limits when made and again with the app's settings when registered, so a default that can't be sent fails at boot.
- **A team version that fails with real data** (larger than `maxRenderedBytes` with a long list or long values, or a subject over 255 characters) never stops a mail: the mail is rendered from the code default and a warning names the key, locale, version and reason (never a value). Data of the wrong kind is not retried (the default would fail the same way).
- **One rendering per send, per tenant:** `envelope()` and `content()` share one rendering, kept for the current tenant only, so one mailable object sent under two teams renders each team's wording. Compiled published versions are cached for sends (not previews or test mails), bounded by count and by size, keyed by row and verified against the stored parts, so a send doesn't repeat the save-time checks.
- **A value of the wrong type at send time** (code passing a number for a `url`, a missing name) is a developer error: `mail_templates_render_failed` (500) naming the template, the variable and the expected kind, never the value.

### 4.4 Headers

- A subject template may not contain a line break or any other control character (save-time issue `invalid_characters`). Every part's source also refuses invisible characters that spoof text: the bidi controls (U+061C, U+202A–U+202E, U+2066–U+2069), zero-width space, word joiner and invisible operators (U+2060–U+2064), fillers (U+115F, U+1160, U+3164, U+FFA0), U+180E, U+FEFF, U+FFF9–U+FFFB and the tag characters (U+E0000–U+E007F); U+200C–U+200F stay allowed (right-to-left and Indic scripts, emoji).
- A **value** rendered into a subject that contains CR, LF, NEL, U+2028/U+2029 or another control character fails the send with `mail_templates_render_failed` (reason `header`), never stripped: the framework refuses such headers too, and refusing here names the template and the variable. (Open question 3.) Invisible characters a value brings in are removed instead (from every part, not only the subject): they are common in pasted and right-to-left names, and refusing them would let anyone with such a name stop a mail.
- The rendered subject is at most 255 code points (`subject_too_long`). From, To, Reply-To and other headers are never templated: they come from the mailable's code.

## 5. HTML: escape by default, sanitise always

The template's own markup is written by team admins, so it is untrusted input shown to recipients (phishing, tracking pixels, scripts in web-mail previews) and to other admins (the preview screen). Values are escaped, but the markup around them is passed through **one allowlist sanitiser that rebuilds the document**: it tokenises the input, keeps only allowed elements and attributes, and writes a new, canonical document (every attribute double-quoted and re-escaped, every `<` in text escaped, unclosed elements closed). Nothing from the input is copied through unparsed.

| | Allowed |
|---|---|
| Elements | `a abbr b blockquote br caption code col colgroup dd del div dl dt em h1–h6 hr i img ins li ol p pre s small span strong sub sup table tbody td tfoot th thead tr u ul` |
| Removed with their content | raw-text elements (`script style iframe noscript textarea title xmp plaintext noembed noframes`) and `template object applet svg math select head frameset audio video canvas` (so an `option` goes with its `select`) |
| Other elements | the tag is removed, its text is kept (escaped); void elements (`embed`, `frame`, `input`, `link`, …) have no content to keep |
| Attributes (all elements) | `style` (CSS allowlist below), `class` (names of letters, digits, `_` and `-`, at most 20, each prefixed `mt-`: the mail has no style sheet, so a class could only match the mail client's own styles), `title`, `dir` (`ltr`/`rtl`/`auto`), `lang`, `align`, `valign`, `width`, `height`, `bgcolor`, `border`, `cellpadding`, `cellspacing`, `colspan`, `rowspan` |
| `a` | `href` (`https:`, `mailto:`, or `#fragment`; `http:` only with `allowHttp`, §9), `target` (`_blank` only; the sanitiser then adds `rel="noopener noreferrer"`) |
| `img` | `src` (`https:` or `cid:`; `http:` only with `allowHttp`), `alt` |
| URLs | entities are decoded and ASCII whitespace/control characters removed before the scheme is read (`java&#x09;script:` is `javascript:`); relative URLs, `data:`, `javascript:`, `vbscript:` and unknown schemes are removed; a named entity the sanitiser doesn't know inside an attribute removes the attribute (it could hide a `:`); an attribute whose decoded value has an invisible character (§4.4) is removed |
| CSS (`style`) | known properties only (colour, background colour, font, text, spacing, border, size, display and table layout); values from a small character set; no negative lengths (they pull text over other text or off the edge; for margins, indent and spacing a `-` may only join letters, so not through `calc()` either); `url(`, `expression(`, `@import`, `\`, `/*`, `<`, `>`, `{`, `}` and unbalanced quotes remove the declaration |
| Comments, `<!doctype>`, `<?…>`, CDATA, conditional comments | removed |
| Invisible characters in text | removed, also when written as references (`&#x202E;`, `&ZeroWidthSpace;`), in the same single pass that escapes the text (so a removal can't join a `&` with what follows into a new reference); the save is refused, like any removal |

**On save:** the HTML part is rendered with the sample data and sanitised; if the sanitiser would remove anything, the save is refused with the issue `unsafe_html` and one entry per removed element or attribute (`script`, `img@onerror`, `a@href`, elements nested deeper than 256; a closing tag that closes nothing is dropped), so the editor sees what would be lost instead of having it silently disappear. The sanitiser is linear in its input: open elements are counted per name, nesting is capped at 256, comments are found in one scan and URL values are length-checked before they are trimmed. **Placeholders** may only stand in text or in a quoted attribute value (`placeholder_position`), never in a tag or attribute name, an unquoted value, `style` or right after `<`; an `html` variable never in an attribute (`html_in_attribute`); an `href`/`src` with a placeholder must start with a `url` variable or with a literal that fixes where it points: `https://host[:port]` followed by `/`, `?` or `#` (host of letters, digits, dots and hyphens), `mailto:`, `cid:` or `#` (`url_placeholder`). The check reads the value as the sanitiser does (references decoded, tabs and newlines removed), so `&#64;` or `&#47;` can't hide an `@` or `/`, and a placeholder's kind is resolved in its list scope like the renderer resolves it. A bare `https:` is not enough: the value after it (`//evil.example/`) would choose the host.

**On every render:** the output is sanitised again (defence in depth: a value of kind `html` from code, or a row written around this package, still can't add a script). Its cost is bounded by the markup bound of §4.3.

**Why not `sanitize-html` (F20's candidate)?** It would be this add-on's first runtime dependency tree (htmlparser2, postcss, and their own dependencies), for a fixed allowlist that is a few hundred lines. The framework's planned shared sanitiser (F20) is the right home; until it exists the add-on carries its own, fuzzed against a spec-compliant parser (parse5, dev dependency only) to prove that the output never contains an element or attribute outside the allowlist (§12). When F20 lands, the add-on switches to it (gap 3).

## 6. Resolution: which wording is sent

`TemplatedMailable` resolves its wording when the framework renders it (once per send; `envelope()` and `content()` share one lookup):

1. The locale chain: the mailable's `locale` option (else `defaultLocale`), then its language without region (`de-AT` → `de`), then `fallbackLocale` (default `en`). Locales are BCP 47 tags of the shape `^[a-z]{2,3}(-[A-Z][a-z]{3})?(-[A-Z]{2}|-[0-9]{3})?$` (`en`, `pt-BR`, `zh-Hant-TW`); `locales` in the config may limit which ones teams may edit.
2. For each locale in the chain, in order: **the current team's published version** for (key, locale), then **the code default** for that locale. The first found is used. (So a German user gets the team's German wording, else the code's German default, before any English text; open question 1.)
3. The team is the ORM's current tenant (the request's, or `runWithTenant` in a job). Outside a tenant in a tenancy app, only code defaults are used.

**Failure scenarios, named:**

- **The tables are missing or the database fails:** the code default is sent and one warning is logged (module `mail-templates`, error name only). A password-reset mail must not fail because an override couldn't be read.
- **A stored version no longer fits the code** (a variable was removed or renamed in a release): it fails its check at render, the next source in the chain is used, and a warning names the key, locale and version. The admin list marks it `stale` so the team can fix it.
- **A stored version is too large or breaks the subject rules with the real data:** the code default is rendered instead, with a warning (§4.3).
- **The definition is not registered:** the mailable still renders its code default; overrides are only looked up for registered keys.
- **A value has the wrong type:** `mail_templates_render_failed` (a bug in the calling code; the default would fail the same way).

## 7. HTTP API, authorization and tenancy (deny by default)

Routes are added with `app.addRoutes(…, { prefix: '/api/_mail-templates', group: 'api' })` (the app's API middleware: CSRF on unsafe methods, rate limiting). The last segment starts with `_` (catalogue F12); `path` in the config moves it.

| Route | Needs |
|---|---|
| `GET /` | signed in (401); `viewAny` on `MailTemplate` (403); each row also passes `view`. No query parameters in 0.1 (the list is bounded by the registered keys and `locales`) |
| `GET /{key}` | `view` (else the same 404 as an unknown key): definition, variables with samples, per-locale state and defaults |
| `GET /{key}/{locale}/versions?cursor=&limit=` | `view`: the versions, newest first, without bodies |
| `GET /{key}/{locale}/versions/{version}` | `view`: one version with its parts |
| `POST /{key}/{locale}/versions` `{ subject, html, text?, baseVersion?, publish? }` | `view` (404) and `update` (403); with `publish: true` also `publish` (403) |
| `POST /{key}/{locale}/publish` `{ version }` | `view` (404) and `publish` (403); publishing an older version is the rollback |
| `POST /{key}/{locale}/unpublish` | `view` (404) and `publish` (403): back to the code default, history kept |
| `POST /{key}/{locale}/preview` `{ version }` or `{ subject, html, text? }` or `{}` | `view` (404); a body with parts also needs `update` (403). Renders with the samples; answers `{ subject, html, text, source }` |
| `POST /{key}/{locale}/test` `{ to, version? }` | `view` (404) and `sendTest` for `{ key, locale, to }` (403); rate-limited per user and per recipient mailbox across users and teams (case and `+suffix` variants count as one) (`429 mail_templates_rate_limited`) |
| `GET /history?cursor=&limit=&key=&locale=&published=` | `viewAny` (403): every saved version of the team the caller may `view` (per key and locale), newest first (the history screen's list). One page scans at most 2,000 rows; the next-page cursor is always the id of a returned row, never of a hidden one, so after that many hidden rows in a row a page is short or the list ends |
| `GET /history/{id}` | `view` on its key (404): the history screen's detail |

- **Policies:** the target is `{ name: 'MailTemplate' }` (`app/policies/mail-template.policy.ts`, written by the installer, denying everything until edited). `view`, `update` and `publish` receive `{ key, locale }` (locale absent for `view` of a whole template); `sendTest` also receives `to`, with its domain lower-cased and in punycode (the form the mailer sends to), so a policy comparing strings can't be passed by case or Unicode. Only a literal `true` allows; a policy that throws denies.
- **Same 404, no enumeration:** an unknown key, a key the caller may not `view`, a locale outside `locales`, a missing version and another team's version all answer `404 mail_templates_not_found`.
- **Publishing is its own ability**, so an app can let writers draft and only owners publish (`publish: true` in a save needs both).
- **Send-test can't become a mail relay or a data leak:** one recipient, validated by the framework's strict address rules; the policy sees the address (the installer's stub denies; its comment suggests allowing only the signed-in user's own address, from the app's user model, or the app's own domain; the contracts' actor has no email address; open question 4); the mail is rendered with sample data only, the subject gets a test prefix (a `mail-templates.*` catalog key, `[Test] ` in English, in the template's locale), and each user, and each recipient address across users and teams, may get at most `testMailsPerMinute` (default 5) in any minute (with the app's API rate limit on top). The counters live in the framework's `RateLimitStoreToken` store (shared when the app's cache is) under keys derived with `KeyringToken.derive('mail-templates.rate-limit')`, an HMAC of the normalised address, so no raw address is kept; a per-process store gets one boot warning. The response echoes the recipient, the subject and the version, never the transport's answer.
- **Tenancy:** both tables carry the tenant column in tenancy apps: the ORM scopes every read and write, PostgreSQL enables the ADR-0007 RLS policies (MySQL, MariaDB and SQLite rely on the ORM scope and the composite key, as ADR-0007 states), and the composite key refuses a version of another team's template. A request without a team gets `403 mail_templates_tenant_required` before anything else. Tenancy is read the runtime's way (the app's `tenancy` config, RFC-0029's tenancy reads once they ship); a current team while tenancy reads as off is refused, never served from app-wide rows.
- **Mass assignment:** bodies are checked against exact key lists (`unknown_key`, including `__proto__`, `tenant_id`, `author_id`, `version`); inserts are built from validated fields; the author is the request's actor.
- **Strict parsing:** unknown or repeated query parameters, `limit` outside 1–100, malformed cursors, keys, locales and version numbers are `400 mail_templates_invalid_query`.
- **Bounds:** subject source ≤ 255 code points, HTML and text sources ≤ `maxTemplateBytes` (default 100,000 bytes, at most 1,000,000), ≤ 2,000 tags and nesting ≤ 8 per part, rendered parts ≤ `maxRenderedBytes`, the framework's body limit.
- **Problems** are RFC 9457 with lowercase `snake_case` codes fixed in `src/errors.ts`; titles, hints and issue messages are `mail-templates.*` catalog keys registered with `app.addMessages` (D22, RFC-0003), never hard-coded text; `422 mail_templates_validation_failed` carries every issue (`path`, `field`, `code`, `message`, and for template errors `params.line`/`params.column` as message arguments); messages never echo input.
- **Responses** carry `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`, previews included.
- **Logs:** one info line per save, publish, unpublish and test send through the framework logger (module `mail-templates`, ADR-0022): key, locale, version and actor id, never a subject, body, value or recipient.

| Code | Status | When |
|---|---|---|
| `mail_templates_invalid_config` | 500 | `config/mail-templates.ts` is invalid (boot) |
| `mail_templates_not_installed` | 500 | `mailTemplates()` without the provider |
| `mail_templates_invalid_definition` | 500 | a code definition or default breaks §4 or §5 (boot) |
| `mail_templates_invalid_query` | 400 | a query parameter or path segment is malformed |
| `mail_templates_validation_failed` | 422 | a body breaks a rule; every issue listed |
| `mail_templates_unauthenticated` | 401 | no signed-in user |
| `mail_templates_forbidden` | 403 | the policy said no |
| `mail_templates_tenant_required` | 403 | tenancy on, no current team |
| `mail_templates_not_found` | 404 | §7 "same 404" |
| `mail_templates_conflict` | 409 | `baseVersion` is stale, or a racing save took the number |
| `mail_templates_rate_limited` | 429 | too many test mails |
| `mail_templates_render_failed` | 500 | code passed a value of the wrong kind; a subject value had a line break; the code default itself is too large for the data |
| `mail_templates_unavailable` | 503 | tables missing (`node strut migrate`) or the database failed |

## 8. Admin screens (through the manifest only)

The add-on ships no UI code. In its provider's `boot()` it registers one screen through the framework's `ScreenRegistryToken` (RFC-0016) with `for('@strutvane/mail-templates')`, when the token exists:

1. **`mail-templates.history`**, a read-only `table-timeline` screen (type version 1) that ui draws today: every saved version of the team, newest first, with filters `key` and `locale`, a "Published" tab, and a detail panel with the subject, the text part and the HTML source (format `code`, so the HTML is shown as text, never rendered). Permission `mail_templates.view` (configurable: `permissions: { view }`) plus a `visible` check that the `MailTemplate` policy allows `viewAny`; audience `tenant` in a tenancy app (the API refuses requests without a team), `any` without tenancy; its path is under `uiPath` (default `/mail-templates`), because RFC-0016 §3.4 stops the boot when a screen path meets a resource's UI path.

The screen permission only decides what the sidebar shows; every API call is still checked against the `MailTemplate` policy. With auth present nothing is written to `config/auth.ts` (decision #149); the app grants `mail_templates.view` in its role map. Labels are `mail-templates.*` catalog keys registered with `app.addMessages`.

**No editor screen in 0.1** (decided at acceptance). An editor writes (save, publish, test send), and RFC-0016 as amended by decision #164 keeps every screen type other than `resource-board` and `resource-calendar` read-only; screen actions need their own RFC (#148 Q8). Editing goes through the JSON API (§7) until an editor or generic form screen type is accepted as an RFC-0016 amendment (gap 4). **The preview contract stays:** the package exports `PREVIEW_SANDBOX` (`{ frame: 'iframe', sandbox: '', csp }`): an app's own page, or a later UI, shows a rendered preview only in an `<iframe sandbox="" srcdoc="…">` with that CSP (no scripts, no forms, only https and `cid:` images, inline styles), never in the admin's own page, where sanitised markup could still pose as admin controls; a page that can't, shows the HTML as code.

## 9. Config and installer

`config/mail-templates.ts` (plain data, so `config:cache` works; every value has a safe default):

| Key | Default | |
|---|---|---|
| `defaultLocale` | `'en'` | the locale of a mailable without `locale` |
| `fallbackLocale` | `'en'` | the last locale tried; every definition needs a default in it |
| `locales` | `null` | locales teams may edit; `null` allows the locales each template has a code default in (an open set would let one editor store without bound by inventing locales, each with `maxVersions` versions) |
| `maxVersions` | `50` | versions kept per (team, key, locale), 1–500 |
| `maxTemplateBytes` | `100000` | per HTML or text source, 1,000–1,000,000 |
| `maxRenderedBytes` | `1000000` | per rendered part, 10,000–10,000,000 |
| `maxListItems` | `200` | items of one list variable at send time, 1–10,000 |
| `testMailsPerMinute` | `5` | per user, and per recipient address, 1–60, counted in the framework's rate-limit store (§7) |
| `testMailer` | `null` | the mailer test mails use; `null` is the default mailer |
| `allowHttp` | `false` | accept `http:` links and images in team markup and `http:` values in `url` variables; `true` outside `APP_ENV=local` logs a boot warning, and code defaults are checked against the same rule at boot (Q6) |
| `path` | `'/api/_mail-templates'` | where the API is served (last segment starts with `_`) |
| `routes` | `true` | serve the API |
| `uiPath` | `'/mail-templates'` | where the screen is placed in the admin (§8) |
| `permissions` | `{ view: 'mail_templates.view' }` | the screen permission (§8) |

**No `.env` keys:** nothing here differs between environments; the mail transport's keys (`MAIL_*`) stay the framework's.

`node strut install:mail-templates [--tenancy | --no-tenancy]`:

1. writes `config/mail-templates.ts` and `app/policies/mail-template.policy.ts` (deny-all, with what each ability guards), never overwriting the app's;
2. writes the migration `create_mail_templates_tables` (fixed name: installing twice never makes a second copy), with the tenant column when `config/tenancy.ts` says `enabled: true` (or `--tenancy`); it refuses when an app table already uses `mail_templates` or `mail_template_versions`, and refuses a computed `enabled` in `config/tenancy.ts` without `--tenancy` / `--no-tenancy` (RFC-0029), so a tenancy app never gets tables without the tenant column by accident;
3. lists `MailTemplatesServiceProvider` in `bootstrap/providers.ts` and `mailTemplates` (config keys there are identifiers) in `config/index.ts` through the devkit's `AppPatcher`.

Idempotent and order-independent. Uninstall removes the provider and the config entry and keeps the files and tables (dropping data is a migration's decision).

## 10. Framework gaps found (0.5.8)

Filed at acceptance: gaps 1, 2, 3 and 6 → framework#106; gaps 5 and 7 → RFC-0029 / framework#76; gap 8 → framework#95; gaps 4 and 9 → framework#99 (items 3 and 2). **Time-boxed exceptions** to the no-duplication rule (ECOSYSTEM §5, the decision #165 pattern): the add-on's own template parser (gap 2) and sanitiser (gap 3) are deleted when the framework's shared modules ship, and the add-on switches to them in its next minor.

| # | Gap | Effect on 0.1 | Proposed seam |
|---|---|---|---|
| 1 | No `MailTemplateResolver` capability token (catalogue F9) | only mailables that extend `TemplatedMailable` can be edited; the framework's own mails (notifications' `mail` channel, auth's mails) can't be | a `MailTemplateResolverToken` the framework's `renderMailable` asks for `(mailable, locale)` when bound |
| 2 | `renderTemplate` (the `{{ placeholder }}` renderer) is not exported, and has no sections | this add-on has its own parser; the framework's renderer and this one share the escaping (`escapeHtml` is exported and used) | one logic-less template module in `/core` with sections and declared variables |
| 3 | No shared HTML sanitiser (catalogue F20) | the add-on carries an allowlist sanitiser (§5) that comments, cms and form-builder will need too | one hardened sanitiser in the framework, with this allowlist as its "email" profile |
| 4 | ui has no form or editor screen type (RFC-0016 has `table-timeline` and `widget-grid` only) | editing happens through the JSON API; no editor screen is registered in 0.1 (§8) | an editor (or generic `form`) screen type in ui, through an RFC-0016 amendment |
| 5 | The tenant helpers and `TenantRequiredError` are internal or duplicated (RFC-0029 items 1–2) | the tenancy check and the tenant-error match are copied from tags | RFC-0029's `tenantColumn()`, one error class |
| 6 | The mail queue binding is still missing (`MailQueueToken` unbound) | `queue()` of a `TemplatedMailable` fails like any mailable's | RFC-0006 §14's mailable registry; a templated mailable is plain data (key, locale, values), so it fits that registry well |
| 7 | No `packageModel(table)` (RFC-0029 item 8) | the one audited `Model` cast of tags (`src/orm.ts`) is reused | RFC-0029's `packageModel` |
| 8 | No row lock in the query builder | the version cap is applied after the insert in one transaction; two racing saves may leave one version over the cap until the next save. A prune re-reads the published version and a publish re-checks its version after its update: correct on PostgreSQL (READ COMMITTED) and SQLite; on MySQL/MariaDB (REPEATABLE READ) the re-reads see the transaction's snapshot, so a publish racing a prune can still point at a deleted version, and sends then fall back to the code default with a warning (§11; MySQL coverage is follow-up 7) | `Builder.lockForUpdate()` |
| 9 | No per-request locale on `HttpContext` | the API takes the locale in the path; a mailable takes it as an option | a request locale (Accept-Language / user preference) in the context |

## 11. Threat model

| Threat | Mitigation | Tested by |
|---|---|---|
| **Template injection / SSTI** (`{{constructor.constructor('…')()}}`, `{{__proto__}}`, Handlebars helpers, Liquid filters) | §4.2: a fixed grammar, identifiers only, declared names only, prototype names can't be declared, no `eval`/`new Function` anywhere (a code-rules test greps the source), lookups through `Map`s | `test/template.test.ts` (fuzzed parser), `test/code-rules.test.ts` |
| **XSS and link tampering through values** (`<script>` in a user's name, `?bcc=` in a `mailto:` value) | every value HTML-escaped in the HTML part and percent-encoded inside links; `url` values checked for scheme; `html` values sanitised on insertion; output sanitised | `test/render.test.ts` |
| **XSS through template markup** (an admin writes `<img onerror>`, `javascript:` links, `<svg>`, `<style>`, entity-encoded schemes, mutation-XSS markup) | §5: rebuild-not-filter sanitiser on save (refuse) and on render; fuzzed with a differential check against parse5 | `test/sanitize.test.ts` (fuzzed, differential) |
| **Header injection** (CR/LF in a subject template or value) | §4.4: refused at save and at render; framework refuses too | `test/render.test.ts`, `test/http.test.ts` |
| **Cross-tenant read or write** | tenant column + ORM scope; RLS on PostgreSQL; composite foreign key on versions; same 404 | `test/http.test.ts` (tenancy), `test/rls.test.ts` (PGlite, non-owner role) |
| **Unauthorised editing or publishing** | `MailTemplate` policy per ability, deny by default, publish separate from update | `test/http.test.ts` |
| **Send-test as relay, spam or data leak** | one recipient, policy sees it, sample data only, `[Test]` subject, rate limits per user and per recipient, strict address | `test/http.test.ts` ("send-test") |
| **Enumeration** (which keys exist, which versions) | same 404 for unknown, hidden and foreign | `test/http.test.ts` |
| **Mass assignment / prototype pollution** | exact key lists; the framework's safe JSON parser; outputs built fresh | `test/http.test.ts`, `test/units.test.ts` |
| **Resource exhaustion** (huge templates, deep nesting, list-in-list blow-up, regex backtracking, dense markup repeated per list item) | source, tag, depth, list and rendered-size bounds; a render budget counting nodes, items and output; save-time worst-case bounds on steps and on markup (§4.3); linear-time tokenisers (no backtracking regular expressions on input) | `test/template.test.ts`, `test/render.test.ts`, `test/sanitize.test.ts` (timing bound) |
| **Stale or tampered stored versions** (a row edited in SQL, a variable removed in code) | re-checked and re-sanitised on every render; falls back down the chain and warns | `test/mailable.test.ts` |
| **Sending fails because the add-on fails** | database errors fall back to the code default (logged) | `test/mailable.test.ts` |
| **Secrets or personal data in logs** | logs carry keys, locales, versions and error names only; never values, recipients or bodies | `test/mailable.test.ts`, `test/http.test.ts` |
| **Spoofing the mail client's or the admin's UI** (invisible bidi characters, classes matching a web mail's styles, negative margins, a preview drawn in the admin page) | invisible characters refused also as references; class names prefixed; no negative lengths; previews only in a sandboxed frame (§8) | `test/send-safety.test.ts` |
| **Phishing by a team admin** (a link to another site in the team's own mail) | not preventable by the add-on: a team admin may write any `https:` link into its own team's mails. Publishing is a separate ability, and every version records its author | — (documented) |

**Residual risks (documented, accepted for 0.1):** remote `https:` images in team markup let the image host see when a mail is opened (an image-host allowlist is for later); the CSS allowlist includes `display`, so a team can hide text in its own mail; `cid:` images show only when the mailable's code attaches the file; RLS applies on PostgreSQL only (ADR-0007), other engines rely on the ORM scope and the composite key.

## 12. Test plan

- **Unit:** settings (every key, every bound, unknown keys), names (keys, locales, variable names), definitions (every refusal), the parser (every tag, every error with line/column, depth and tag limits), the static checker, the renderer (every kind, escaping, lists, bounds), the subject rules, the sanitiser (every element and attribute rule, URL schemes with entity and whitespace tricks, CSS rules, comments, raw-text elements, unclosed tags).
- **Fuzz (fast-check):** the parser never throws anything but its own error and never takes super-linear time; render(parse(t)) is deterministic; the sanitiser is idempotent (`s(s(x)) = s(x)`), and parse5's reading of its output contains only allowlisted elements, attributes and URL schemes (differential check), for random markup built from a hostile alphabet (`<`, `>`, quotes, `&#`, `/`, `=`, backticks, NUL, `javascript:`).
- **Real engines:** the service on SQLite, PGlite and MySQL 8.4 (or MySQL marked unsupported in the 0.1 README, follow-up 7) (save, version numbers, cap, publish, rollback, unpublish, races, conflicts), RLS as a non-owner role, composite tenant keys refusing a cross-team version in raw SQL.
- **HTTP through a real booted `Application`:** deny by default, every ability, the same 404, tenancy, validation, preview, send-test with `Mail.fake()`, rate limit, attack-style bodies.
- **Mailable:** resolution order, locale chain, stale versions, database failure fallback, `Mail.fake()` sees the rendered subject and parts.
- **Screens:** registration through a real app's screen registry; the history list answers `ListResult`.
- **Installer and provider:** files written once, tenancy detection, idempotence, uninstall keeps data; boot warnings when tables are missing.
- **Type-level:** `TemplatedMailable<typeof def>` rejects missing, extra and mistyped values; `defineMailTemplate` rejects unknown kinds.
- **Coverage:** 90/90/85/90.

## 13. Open questions (decided at acceptance, 2026-12-29)

1. **Locale before source, or source before locale?** Recommended: locale first (team `de`, code `de`, then team `en`, code `en`): a recipient should get their language before a team's custom wording in another language.
   - **Decision:** locale first, as recommended. **Why:** a recipient never gets a foreign language because a team edited only `en`; the code defaults per locale are reviewed text.
2. **App-wide overrides in a tenancy app** (a platform admin rewording a mail for every team without touching code). Recommended: not in 0.1; the code default is the app-wide wording. A later `scope: 'app'` row outside any tenant needs a global table next to the tenant one.
   - **Decision:** not in 0.1. **Why:** the code default is already the app-wide wording; a global table must be writable only from a platform request, which needs its own design (the RFC-0039 pattern) rather than a flag.
3. **A line break in a subject value: refuse or replace with a space?** Recommended: refuse (the framework's rule for every header), so a broken name is visible instead of silently changed.
   - **Decision:** refuse, as recommended. **Why:** it matches the framework's rule for every header and never changes a value silently; the README tells apps to validate names when they are stored, so one user's value can't stop another user's mail.
4. **Should send-test default to "the signed-in user's own address only"?** The actor has no email address in the contracts. Recommended: the policy decides; its stub's example allows only the app's own domain, and its comment shows how to allow only the user's own address from the app's user model.
   - **Decision:** the policy decides, and the stub denies everything. **Why:** deny by default (ADR-0008); the package can't know the user's address without importing auth. The stub's comment shows the signed-in user's own address first and the app's own domain as the alternative; sample data only, the test prefix and the shared, keyed rate limits (§7) bound the rest.
5. **Cache resolved templates?** Done in 0.1 for the expensive part: compiled published versions are cached in memory per process (bounded by count and size, keyed by row and checked against the stored parts, never filled by previews or test mails), so a send skips the save-time checks; the two indexed reads per send remain. Open: once the framework has a tagged, tenant-prefixed cache (F16), cache the resolution until the next publish.
   - **Decision:** keep only the bounded in-memory cache of compiled versions in 0.1; no cache of the resolution until F16. **Why:** a cross-process resolution cache without tenant-prefixed invalidation could send a stale or another team's wording; two indexed reads per send are cheap.
6. **Keep `http:` links and images?** Recommended: yes for 0.1 (some apps still have them); an `httpsOnly` switch later.
   - **Decision:** refused by default; `allowHttp: true` opts in, with a boot warning outside `APP_ENV=local` (overrides the recommendation, as webhooks decision #167 Q6). **Why:** secure by default, and loosening later is compatible while tightening after 0.1.0 would break saved templates.

## 14. Later

ui's editor (gap 4); shared layouts (header and footer per team); the resolver token so framework and auth mails become editable (gap 1); queueing once the mailable registry exists (gap 6); app-wide overrides in tenancy apps; scheduled publishing and two-person publish; import/export between environments; a UTS #39 confusable check on link text versus link target (phishing hints).

## 15. Connections (integration map)

No new connection type. Every connection is one of the six mechanisms of docs/17 §2:

| # | Mechanism | What mail-templates uses |
|---|---|---|
| 1 | Contracts | `Actor`, `Problem`, `ValidationIssue`, `ListResult`, `Logger`, the screen registration types (types from `@strutvane/framework`) |
| 2 | Container tokens consumed | `ScreenRegistryToken` (through `for('@strutvane/mail-templates')`, only when present), `PolicyRegistryToken` (the app's `MailTemplate` policy), `MailManagerToken` (the mailer, or `testMailer`, for test sends only; nothing queued in 0.1), `RateLimitStoreToken` and `KeyringToken` (test-mail limits, §7), `LoggerToken`, `ClockToken` |
| 2 | Container token provided | `MailTemplateServiceToken`: **app code only** (`mailTemplates()`, `TemplatedMailable`). No add-on may consume it, and framework, auth and notification mails can't use it until a mail template resolver capability exists in the framework (gap 1, framework#106). If the provider is missing, `mailTemplates()` throws `mail_templates_not_installed` and a `TemplatedMailable` still sends its code default |
| 3 | Hooks | `errors.register` (docs/17 §4, "every package"): its problem codes and `mail-templates.*` messages (RFC-0003; follow-up 1) |
| 4 | Domain events | none in 0.1 (a `mail_templates.published` event waits for the RFC-0006 outbox) |
| 5 | Installer | `strutvane.installer` in package.json (`node strut install:mail-templates`, §9); the migration is written by the installer |
| 6 | HTTP + manifest | `app.addRoutes` at `/api/_mail-templates` (the app's `api` group), and the history screen in the manifest's `screens` member |

**Not used:** `ModelCatalogToken` (no records of the app's models are read), `StorageManager` (no files) and the tenant directory (no cross-tenant command). Imports such as `escapeHtml`, `SafeHtml`, `Mailable`, `defineMessages` and `token` are framework imports through its subpaths (ECOSYSTEM §4.1), not connections.

docs/17 edits in this RFC's PR: a `MailTemplateServiceToken` row (app code only); mail-templates in the `ScreenRegistry`, `PolicyRegistry`, `PermissionProvider`, `Queue, Cache, Mailer`, `Keyring` and `RateLimitStore` rows; §6 rows `mail-templates | framework`, `mail-templates | auth`, `mail-templates | ui` and `mail-templates | notification-channels, form-builder, translations`; a §7 scenario.

## 16. Scope

Package checklist item 39 is phase 6. It is built now as part of the lead's delegated batch of add-ons (RFC-0032 to RFC-0041, decisions #163 onward) and never takes core-train gate capacity.

## 17. Follow-ups

**Package (strutvane-mail-templates#1, before 0.1.0 is released).** The acceptance amended this RFC; the implementation adopts each amendment with its tests:

1. Messages (§7): problem titles, hints and every issue message become `mail-templates.*` catalog keys registered with `app.addMessages`, and the codes through `errors.register`; the test-mail prefix too, rendered in the template's locale (D22; no exception).
2. Editor screen (§8): stop registering `mail-templates.editor`; keep `PREVIEW_SANDBOX` exported and documented.
3. History screen (§8): permission `mail_templates.view` (configurable), a `visible` check of `viewAny`, audience `tenant` with tenancy, paths under `uiPath`.
4. Test-mail limits (§7): count in `RateLimitStoreToken` under keys from `KeyringToken.derive('mail-templates.rate-limit')`; boot warning for a per-process store.
5. `allowHttp` (§4.1, §5, §9, Q6): `http:` refused by default in markup, placeholder checks and `url` values; code defaults checked at boot.
6. Installer and tenancy (§7, §9): refuse table-name clashes and a computed tenancy `enabled` without a flag; a current team while tenancy reads as off is refused.
7. MySQL 8.4 in CI, or the 0.1 README marks MySQL unsupported (§10 gap 8, §12).
8. One info log line per save, publish and unpublish (§7).
9. Raise the `@strutvane/framework` peer floor to `^0.5.8` (only 0.5.8 is tested), or add a CI leg at the lowest supported version.

**Framework:** framework#106 (gaps 1, 2, 3, 6), RFC-0029 / framework#76 (gaps 5, 7), framework#95 (gap 8), framework#99 (gaps 4, 9).
