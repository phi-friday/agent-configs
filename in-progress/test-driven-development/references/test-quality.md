# Test Quality

Good TDD tests describe observable behavior through public interfaces.

## Good Tests

A good test:

- exercises real code paths
- uses public APIs, commands, UI, or caller-facing interfaces
- names behavior the user/caller cares about
- names one plausible production break it is meant to catch
- survives internal refactors
- fails when behavior breaks
- has one clear reason to fail

Example:

```ts
test('createUser makes the user retrievable', async () => {
  const user = await createUser({ name: 'Alice' });

  const retrieved = await getUser(user.id);

  expect(retrieved.name).toBe('Alice');
});
```

This tests behavior through the interface: after creation, the user can be retrieved.

## Bad Tests

A bad test couples to implementation:

- tests private methods
- asserts internal function calls
- asserts call order unless call order is the behavior
- queries storage directly when a public read interface exists
- breaks when code is refactored but behavior is unchanged
- name describes how the code works instead of what callers observe

Example:

```ts
test('createUser inserts a row', async () => {
  await createUser({ name: 'Alice' });

  const row = await db.query('select * from users where name = ?', ['Alice']);

  expect(row).toBeDefined();
});
```

This verifies storage shape, not caller behavior. Prefer reading through the interface unless persistence itself is the public contract.

## One Behavior Per Test

Split tests when the name needs “and.”

Bad:

```ts
test('validates email and trims whitespace and saves user', async () => {});
```

Better:

```ts
test('rejects invalid email', async () => {});
test('trims whitespace before saving user name', async () => {});
test('saves valid user', async () => {});
```

## Red Failure Quality

A RED failure is useful only when it proves the behavior is missing.

Good RED failure:

```text
Expected: "Email required"
Received: undefined
```

Bad RED failure:

```text
Cannot find module '../submit-form'
```

Fix setup/import/type errors until the test fails for the behavior reason.

## Test Protection Gate

Before writing each test body, answer two questions:

1. What specific, plausible production break should make this test fail?
   Name a wrong branch, missing side effect, wrong argument, boundary-case
   failure, or broken public contract—not an intentional design decision.
2. What is the smallest realistic mutation that triggers that break while
   fixture, mock, and setup stay unchanged?

If no behavior-level break can be named, redesign around an observable public
interface before writing the test. A test that still passes under its mutation
is not ready for RED.

### Independent Expectations

Derive expected values independently from the production implementation and
test setup: use literals, hand-checked fixtures, or table-driven `want` values.
Fixtures and mocks provide inputs, never the oracle; do not copy calculations
from fixture builders, setup, or mock responses. Never call the code under test
(or a helper that repeats its logic) to calculate expected. Comparing
production output with a value produced by the same logic is a tautology: it
can pass while the implementation is wrong.

### No Change-Detector Tests

Do not test a decision in isolation—such as a constant's value, exact message
wording, private structure, internal name, or source-text line. These tests
fail on intentional redesign and can miss behavioral bugs. Execute the public
interface with controlled inputs and assert caller-visible return values,
outputs, state changes, side effects, or exit/error results. For scripts,
skills, and configuration, run the artifact or its consumer; do not grep source
text or assert implementation shape.

### Mocks and Mutation Check

Mocks must not hide the behavior the caller can observe. Mock only a system
boundary, keep behavior-dependent local side effects real, and mirror the
complete response shape that production consumers receive. Assert the real
component's public result—not mock existence, mock return values, or calls
unless that call itself is the public contract. If mock setup obscures the
behavior under test, lower the mock to the slow/external operation or use real
components.

Before finishing, mentally apply realistic mutations such as a wrong
constant/argument or branch, a missing state change/side effect, an empty or
default return, or missing validation for zero, empty, unauthorized, or
malformed input. At least one test must fail for each mutation relevant to
the behavior; keep fixture, mock, and setup fixed during this check.

### Tautology Example

Red flags for tautologies:

- The assertion only compares values derived from test setup, fixtures, or mock output.
- The expected value is produced by the same logic as production.
- The assertion only proves the test fixture or mock data exists.

These tests can pass while a plausible bug slips through.

Bad (likely tautology):

```ts
test('normalizes display name', async () => {
  const input = '  alice  ';
  const expected = normalize(input); // same logic as production

  const actual = normalize(input);

  expect(actual).toBe(expected);
});
```

Good:

```ts
test('trims user name before saving user', async () => {
  const created = await createUser({ name: '  alice  ' });

  const fetched = await getUser(created.id);

  expect(fetched.name).toBe('alice');
});
```

The good test fails if persistence, save, or normalization behavior changes
incorrectly.

## Public Interface Rule

If a test can only be written by reaching into internals, treat that as design feedback:

```text
hard to test = hard to use or too coupled
```

First try to improve the public interface rather than testing internals.
