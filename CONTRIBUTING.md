# Contributing to Summit Six

## Local development

Use Node.js 24 and the version of `pnpm` pinned in `package.json`. Install dependencies with `pnpm install --frozen-lockfile`. Run one entry point at a time from the repository root.

- [Local accounts](http://127.0.0.1:3110) · Run `pnpm dev` during development or `pnpm start` after a build.
- [Personal study](http://127.0.0.1:3100) · Run `pnpm dev:personal` during development or `pnpm start:personal` after a build.

Both use the same application. Local accounts have separate study databases. Personal study uses the original single-user database. See the [configuration template](.env.example) for data paths and local origins.

## Code map

- [Pages and server actions](src/app/) use [shared components](src/components/) for navigation, timers and forms.
- [Domain rules](src/domain/) govern scheduling, scoring, review intervals and mock exams.
- [Services](src/services/) coordinate study sessions, submissions and changes across study cycles.
- [Repositories](src/repositories/) and [database modules](src/db/) handle persistence, transactions and migrations.
- [Study content](src/content/) includes short lessons, package parsers and validation rules.

## Designing a change

- Describe the learner action, the result you expect and a small reproducible example.
- Keep scheduling and scoring in `src/domain/`. Pass dates as inputs so that the same learner state produces the same plan.
- Put database operations in `src/repositories/`. Use transactions for changes spanning several records. Test migrations with an earlier database and confirm that reopening it preserves results.
- Keep study records, personal files and credentials on the server. Return only the data needed by each screen.
- Separate practice results, learner reports and independent assessments. Preserve the original answer and the evidence behind each recommendation.

## Verification

Run `pnpm lint`, `pnpm typecheck` and `pnpm test:ci`. Add a focused regression test for each corrected behaviour.

For browser changes, install Chromium with `pnpm exec playwright install chromium`. Then build the application and test both entry points.

```bash
pnpm build
pnpm e2e
pnpm e2e:accounts
```

Use synthetic materials in tests. For content formats, see [past papers](docs/past-paper-package.md) and [course packages](docs/course-package.md). The account suite checks sign-in, entitlements and isolation between learners.

Run `pnpm release:check` and `pnpm release:docs` before distribution. The `pnpm verify` command combines lint, type checks, tests, a production build and release checks. Run the browser suites separately.

## Content and licensing

**Inbound = outbound.** By opening a pull request you agree that your contributions may be distributed under the MIT License.

Include only code and examples you have the right to distribute. Keep study databases, personal answers, course materials, exam texts, answer keys and recordings out of commits and issue reports. Record dependency licences in [third-party notices](THIRD-PARTY-NOTICES.md).

## Pull requests

Use a concise title describing the change. Include testing results and list any configuration or migration steps. For interface changes, use screenshots with sample data. Report sensitive issues through [SECURITY.md](SECURITY.md).
