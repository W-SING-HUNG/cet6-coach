# Contributing to Summit Six

Use Node.js 24 and the package manager pinned in `package.json`. Install dependencies with `pnpm install --frozen-lockfile`, then run `pnpm dev`. Open [the account edition](http://127.0.0.1:3110). For the [personal edition](http://127.0.0.1:3100), run `pnpm dev:personal`. Run `pnpm e2e:accounts` after a production build for account, entitlement and study-isolation checks.

## Designing a change

- Describe the learner action, the result you expect and a small reproducible example.
- Keep scheduling and scoring in `src/domain/`. Pass dates as inputs so that the same learner state produces the same plan.
- Put database operations in `src/repositories/`. Use transactions for changes spanning several records. Test migrations with an earlier database and confirm that reopening it preserves results.
- Keep study records, personal files and credentials on the server. Return only the data needed by each screen.
- Separate practice results, learner reports and independent assessments. Preserve the original answer and the evidence behind each recommendation.

## Verification

Run `pnpm lint`, `pnpm typecheck` and `pnpm test:ci`. Add a focused regression test for each corrected behaviour. Use `pnpm build` and `pnpm e2e` for browser changes. Install the browser with `pnpm exec playwright install chromium`.

Use synthetic materials in tests. For content formats, see [past papers](docs/past-paper-package.md) and [course packages](docs/course-package.md). Run `pnpm release:check` and `pnpm release:docs` before distribution. The full verification command is `pnpm verify`.

## Content and licensing

**Inbound = outbound.** By opening a pull request you agree that your contributions may be distributed under the MIT License.

Include only code and examples you have the right to distribute. Keep study databases, personal answers, course materials, exam texts, answer keys and recordings out of commits and issue reports. Record dependency licences in [third-party notices](THIRD-PARTY-NOTICES.md).

## Pull requests

Use a concise title describing the change. Include testing results and list any configuration or migration steps. For interface changes, use screenshots with sample data. Report sensitive issues through [SECURITY.md](SECURITY.md).
