## Project language and runtime (strict)

- **pnpm 12 only, without exception.** Use pnpm and its own toolchain for all package-management operations, locally, in CI, scripts, workflows, releases, and deployment: installation, dependency management, execution, auditing, packing and publishing.
- **Never use npm or its associated tooling**, including `npm`, `npx`, `npm exec`, `npm ci`, `npm install`, `npm run`, or `npm publish`, even for bootstrapping pnpm or as a temporary fallback. Do not use alternative package managers either. Bootstrap pnpm using a pnpm-native standalone distribution or the official pnpm setup action, without invoking npm. Use `pnpm exec`, `pnpm dlx` (subject to dependency security rules), `pnpm run`, `pnpm audit`, `pnpm pack` and `pnpm publish` as appropriate.
- Commit only pnpm lockfiles; reject npm lockfiles and npm/npx command usage in project scripts and workflows. Pin the pnpm version and enforce this rule in CI and the workspace rules.
- The npm-compatible package format, registry protocol, `.npmrc` configuration and external packages hosted on npmjs are not npm tooling and remain permitted. Native Node.js execution and built-in APIs remain permitted under the runtime rules.

- **Node.js 26 only**, everywhere: packages, scripts and every GitHub Actions job (`node-version: 26`). No other Node version.
- **Native TypeScript only:** code runs through Node 26's built-in type stripping. **Never add `typescript`** or any other compiler/transpiler (`tsc`, `tsx`, `ts-node`, Babel, etc.) as a dependency.
- Erasable syntax only: no `enum`, runtime `namespace`, parameter properties, `import =` aliases, decorators or `.tsx`. Use `import type` for types and `.ts` extensions in relative imports. ESM (`"type": "module"`).
- Node does no type checking, so contracts are enforced with runtime validators and tests.

## Coding rules(strict)

- **ES6 classes with methods.** All logic lives in class methods; there are no free
  functions, exported or not.
- **One class per file.** A file exports exactly one class or one interface, nothing
  else. Files live in `src/` and are named after their class in kebab-case.
- **No `static`.** No static methods, fields or blocks. Constants and settings are
  constructor parameters or instance fields.
- **Dependency injection through constructors.** A class receives its collaborators and
  settings in its constructor and stores them in `#private` fields. It does not create
  its own collaborators.
- **Private state uses `#fields`**, not the TypeScript `private` keyword.

### Exceptions and clarifications

- **`pnpmfile.ts` and `release.ts` are the only exceptions to the class rules.** pnpm requires
  `pnpmfile.ts` at the package root, exporting `hooks`; `release.ts` starts the build. They only
  create the classes and connect them; all logic belongs in `src/`.
- **Interfaces for remote projects live in `src/contract/`**, one per file. They are written
  to `config/` in the remote project.
- **`src/testing/` is for testing only.** It is not part of the contract. The names of its files start with `test-` and
  those of its classes with `Test`, their comments start with "For testing only.", and their messages with
  `cf-infra-app test root`. Of the rest of the package, only `pnpmfile.ts` uses it.
- **No exported type aliases.** Write the type where it is used, or make it an interface.
- **Callbacks are allowed** in test files, where `node:test` needs them, and as small inline
  callbacks inside methods, such as `.map(...)`.
