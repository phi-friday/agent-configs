# Checklist A–I

Read the section of every letter the change touches, including letters that
have a script rule: the rules cover a part of each letter and can miss or
misfire. Paths and names below are examples; when one does not exist in the
repository, search for its role and follow what most current siblings do.
Language details are in `python.md` and `typescript.md`; framework details in
`frameworks/`.

## Running the commands

Run from the repository root. The audit scope is the branch diff plus
uncommitted and untracked files. Define this once per shell:

```bash
base=$(git merge-base HEAD origin/HEAD 2>/dev/null || git merge-base HEAD main)
changed_files() { { git diff --name-only --diff-filter=d "$base"; git ls-files --others --exclude-standard; } | sort -u; }
```

`rg` exits 1 when nothing matches; no output means no candidates. Every
candidate is a question for reading, not a verdict.

---

## A. Coupling and dependency direction

**Rule.** Imports flow from the entry layers down to models and constants,
never back up. A value that must match another file or system is derived or
imported from its owner, never copied by hand.

**Why.** An upward import makes the lower module untestable without the upper
one, and it is how cycles start. A copied value drifts silently: when the
source changes from 10 minutes to another value, the copy does not follow.
Loose coupling means both: no needless splitting, and no needless
entanglement.

**Script.** MNT201 (`[layers.*]`), MNT202, MNT203 (a string that a library the
Python file imports holds as a constant; read from the project's `.venv`).

**Check.**

```bash
# what the changed production modules import
changed_files | rg '\.(py|[cm]?[jt]sx?)$' | rg -v '(^|/)tests?/|test_|\.test\.' | xargs -r rg -n '^(from|import) |from "'
# what a layer imports today, to see the real direction (set dir)
dir=src/services; rg -o -N --no-filename '^from [\w.]+|from "[^"]+"' "$dir" | sort | uniq -c | sort -rn | head -20
```

**Judge.**
- A type that a lower layer needs moves down into the model; the upper layer
  imports it from there.
- A lightweight entry point (a worker subprocess, a CLI) imports a small public
  module, not a facade that pulls in the whole application. Measure when
  unsure (`python -X importtime`).
- A number that must match another system or file is deleted or derived.
- A temporary workaround sits behind one seam (one function, one injected
  callback), so removing it later is pure deletion.
- Side effects enter through the existing seams (injected clients, resolvers,
  I/O objects). New global or module-level mutable state is a coupling defect.
- Push contract obligations to the caller instead of adding negotiation or
  fallback logic.

## B. Modules and packages

**Rule.** One concept is one module, or one package when it has several roles.
Never a row of prefixed siblings, never a module named after its own folder,
never a module that holds one item.

**Why.** Prefixed siblings (`foo_*`) hide the boundary of a concept and grow
without limit; one-item modules make a reader open five files for one concept.
Over-concentration, one module doing several roles, is a defect too.

**Script.** MNT101, MNT102, MNT103, MNT104, MNT105.

**Check.**

```bash
# changed modules closest to the size limit
changed_files | rg '\.(py|[cm]?[jt]sx?)$' | xargs -r wc -l | sort -n | tail -6
# siblings of each changed module, to decide merge or package
changed_files | while IFS= read -r file; do dirname "$file"; done | sort -u \
  | while IFS= read -r dir; do echo "== $dir"; ls "$dir"; done
```

**Judge.**
- When a second prefixed sibling would appear, decide then. Merge into one
  module when the parts are small and share one consumer. Make a package when
  the parts are distinct roles or the merged module would be large; the
  package takes the shared words (`foo_bar_target.py` +
  `foo_bar_web_url.py` → `foo_bar/target.py`, `foo_bar/web_url.py`).
- A helper module that only one module imports, and that has no tests of its
  own, merges into that module. A module holding one constant, one enum or one
  type moves into the nearest owner.
- A module over the limit splits by responsibility, not by mechanism. Its
  tests follow it; when it cannot split, its tests split by behavior inside
  its own package.
- Tests mirror the source layout.
- Before a large split, show the proposed tree and get agreement.

## C. Placement by owner

**Rule.** Put each thing where its kind already lives, decided by what it
means and who consumes it, not by who wrote it first.

**Why.** A response model such as `FooResponse` belongs in the model module,
not in the router that first returned it. A shape declared next to its first
consumer is invisible to the second one, which then
declares its own copy.

**Script.** MNT302 (only the bases the config names), MNT303, MNT305 (only
the function names the config names).

**Check.** Find the home of each kind the change adds before writing it:

| Kind | Home |
| --- | --- |
| Exception | the modules that already declare exceptions |
| Shared constant, enum | the constants modules |
| Model, schema, inferred type | the model modules |
| Conversion | the target model (see Judge) |
| Runtime setting | the settings object |
| Operator-tunable limit | the repository's managed config, if any |
| Question about stored data | the data-access layer, as an operation that returns the answer |
| Generic helper | the existing utility modules; search the topic first |
| Test data used by two test files | the owning package's fixtures module (`fixtures.ts`, `conftest.py`) |

```bash
# modules that declare exceptions
rg -l 'class \w+(Error|Exception)\b' .
# constants modules
rg --files | rg '/constants?(/|\.)'
# model modules
rg --files | rg '/models?(/|\.)|-model\.'
# existing conversions
rg -n 'def from_\w+|static from[A-Z]\w*' .
# who reads the environment
rg -n 'environ|getenv|process\.env' .
```

**Judge.**
- A public request or response model is never defined in a router or command;
  private one-module shapes may stay local.
- Conversion lives on the target model (`from_dto`, `fromRequest`); a free
  factory is for unions or for building several models.
- An app-scoped object a router injects is a service class with its provider
  in the dependency layer.
- A runtime setting is read from the settings object at the call site; one
  environment variable per value.
- Shared test fixtures never import the test runner themselves.

## D. Declaration style and names

**Rule.** Module-level names follow the sibling convention. One concept has one
name, and two concepts never share one.

**Why.** When a name is wrong, rename it instead of adding another. A second
name for a concept, or one name for two, forces the reader to open the declaration to learn which
is meant.

**Script.** MNT402 (only the calls the config names). Naming conventions are
the repository's linter (ruff `N`, oxlint naming rules).

**Check.**

```bash
# existing names for a concept, to copy the nearest precedent (set term)
term=revision; rg -o -N --no-filename -i "^(export )?(const|let|function|type|interface|class|enum|def|async def) \w*${term}\w*" . | sort | uniq -c | sort -rn
# module-level declarations in the changed code files
changed_files | rg '\.(py|[cm]?[jt]sx?)$' | xargs -r rg -n '^(export )?(const|let|function|async function|type|interface|class|enum|def|async def) |^[A-Za-z_]\w* *[:=]'
```

**Judge.**
- Shared immutable values are `UPPER_SNAKE_CASE` (with `Final` in Python);
  values for one module are private (`_name`, or not exported).
- Values built once at module level (SQL statements, compiled patterns) are
  module-level names, not rebuilt inside functions
  (`frameworks/sqlalchemy.md`).
- Each name copies the nearest precedent. When two modules need the same name
  for different behavior, each name states its difference.
- After a rename the old name is gone from code, tests, specs and docs; no
  alias.

## E. Wrappers and abstraction

**Rule.** A function must do something its caller could not do as clearly
inline. Prefer what the framework, the library and the existing seams already
provide.

**Why.** A function that only reads one setting, or any helper whose reason to
exist cannot be stated, is a wrapper to remove. A reader has to open a thin
wrapper to learn it does nothing, and its name hides which value drives the
branch. When the library has no option for what you are about to hand-roll,
suspect the requirement first: a missing option usually means the approach is
wrong.

**Script.** MNT401, MNT702 (only with `--base`: an export the change left
with no production import; the command below finds the older ones).

**Check.**

```bash
# where an export is used besides its own module and tests (set name)
name=encode_basic_credential; rg -l "\b${name}\b" . | rg -v '(^|/)tests?/|test_|\.test\.'
```

**Judge.** Delete or inline a function that only:
- returns one property, or compares one value;
- forwards one call, or calls one constructor, passing on only its own
  parameters;
- opens or accepts a session for one use;
- repeats the body of another function (N functions with one body become one
  path).

Also delete a Protocol or interface with one implementation that nothing
references, a type or option nobody uses, and a hand-built parser or prompt
for input the framework accepts natively.

**Keep:** dependency-injection providers that inject what the caller cannot
declare itself; public operations wrapping their internal composable op;
`from_*` constructors; overload stubs; injection defaults that bind a global;
type predicates; a named listener that is added and later removed (both calls
need one reference); a function that names a contract several modules share;
a function that binds values to one call, as `partial` does
(`foo(BAR_ID, "user", extra)`), so its callers need not repeat them.
Being private to one module, having a docstring that names a policy, or being
"the only place for this rule" does not exempt a wrapper: write the
comparison at each call site (or `in` a constant set when the policy covers
several values) and put the reason in a comment there or on the constant.

## F. Single source of truth

**Rule.** Each policy value, helper, schema and type is defined once, in its
owning module, and imported everywhere else. Search before writing a utility.

**Why.** The function for a role usually exists already: find it instead of
writing another, and never copy one. Copies drift.

**Script.** MNT301, MNT303, MNT304, MNT306 and MNT308 (style sheets), MNT307 (HTTP requests).

**Check.**

```bash
# constants that share a value under different names
rg -n --no-heading -o '^(export )?(const )?[A-Z][A-Z0-9_]+(: [^=]+)? = [^;]*[^;\[{(\s];?$' --glob '!**/*.test.*' --glob '!**/test_*' . \
  | sed -E 's/^([^:]+):[0-9]+:(export )?(const )?([A-Z0-9_]+)(: [^=]+)? = (.*[^;]);?$/\6\t\1 \4/' \
  | sort | awk -F'\t' '{ c[$1]++; l[$1] = l[$1] "\n  " $2 } END { for (v in c) if (c[v] > 1) print v l[v] }'
# existing helpers for a topic before writing one (set term)
term=hash; rg -n -i "^(export )?(async )?(function|def) \w*${term}\w*" .
```

**Judge.**
- Two constants with the same value are one constant only when they state the
  same policy. Ask: if one changes, must the other? If yes, keep one and import
  it. If no, keep both and make each name state its policy.
- A name declared in two modules is one concept (move it to the owner) or two
  (rename both).
- A list of names kept in several places (a registry, a facade, help text, a
  spec) gets one registry or a test that compares them.
- Derive display or export data from the stored source, not by re-parsing
  output.

## G. Types

**Rule.** Let the type checker prove compatibility. Validate untrusted data
with a schema, narrow with control flow or type predicates, and branch on
typed signals (exception types, status fields, discriminants), never on
message text.

**Why.** Type safety is not traded for convenience, and message text is not a
contract. An assertion moves the type error to run time, where it shows up as
a wrong output.

**Script.** MNT501, MNT502 (inside `catch` and `except` blocks), MNT503
(oxlint and ESLint directives).

**Check.**

```bash
# suppressions without a reason
rg -n 'oxlint-disable|eslint-disable|# type: ignore|# pyrefly: ignore' . | rg -v ' -- '
# one-step assertions on parsed text in the change: JSON.parse, a response or request body
changed_files | rg '\.[cm]?tsx?$' | xargs -r rg -n '(JSON\.parse\(.*\)|\.json\(\)|postDataJSON\(\))\)?\s+as\s' \
  | rg -v ' as (const|unknown)\b'
# branching on error message text in production code: message methods, a set or
# regex over the message, comparisons, switch; Python str(e) and e.args[0].
# MNT502 covers catch and except blocks; this also finds .catch(error => ...)
# callbacks and errors handed to another function
rg -n --glob '!**/*.test.*' --glob '!**/test_*' \
  -e '\.message\??\.(includes|startsWith|endsWith|match)\(' \
  -e '\.(has|includes|get|test|match)\(\s*\w+\??\.message\b' \
  -e '\.message\s*[!=]==?|[!=]==?\s*\w+\??\.message\b|switch \(\w+\??\.message\)' \
  -e '\bin str\((e|err|error|exc|exception)\)|str\((e|err|error|exc|exception)\)(\.\w+\(| *[!=]=| in )|\.args\[0\] *([!=]=|in )' .
```

**Judge.**
- A suppression is for a self-evident exception only, with its reason. The
  accepted example: a test that feeds a function a value its type forbids, to
  check a runtime guard.
- Parsed text goes through the schema the repository already has for that
  data, in tests too; `body as Foo` skips it. MNT501 does not report one-step
  assertions; `typescript/no-unsafe-type-assertion` does where it is on.
- Framework inputs are typed parameters so they validate and show in the
  generated schema (`frameworks/fastapi.md`).
- No validator for a field a model does not declare.
- Structured data stays structured through export and import.

## H. Minimal surface

**Rule.** Every new table, column, option, job record, version bump,
compatibility path or guard script has a stated requirement behind it.

**Why.** Every addition has to justify its cost, and nothing is added on the
implementer's own initiative. What nobody asked for still has to be read,
tested and migrated.

**Script.** MNT601, MNT602, MNT603 when turned on.

**Check.** For each addition, find its reader and the existing mechanism it
might duplicate:

```bash
# readers of a new field or option (set name)
name=pending_since; rg -n "\.${name}\b|\[\"${name}\"\]|'${name}'" .
```

**Judge.**
- A value that is only written becomes a log attribute; a single-row pointer
  becomes managed config; near-identical tables become one table with a
  `kind` column.
- Choose the simplest mechanism that meets the need: a synchronous request and
  an existing lock instead of a job table with polling.
- No compatibility code for versions nobody runs, unless the user asks;
  versioned contracts with other systems are kept and extended additively.
- List every addition you chose on your own and ask.

## I. Removal and replacement

**Rule.** Removing or replacing a feature removes all of it in the same change.

**Why.** Leftovers mislead the next reader and the next agent, and a later
change copies them as precedent. After a rebase, audit the newly arrived code
for the violation you just fixed.

**Script.** MNT701 (only with `--base`: a test asserting that text the change
removed is absent, or that a Python route the change removed answers 404),
MNT702 (only with `--base`: an export whose last production import the change
removed).

**Check.**

```bash
# every remaining mention of a removed or renamed name (set name)
name=encode_basic_credential; rg -n "$name" .
```

**Judge.** A removed feature leaves no route, command, handler, client, model,
constant, error code, fixture, test (no test that only asserts the feature is
gone), frontend type, style, translation key, event, config leaf, help text,
doc or spec behind. Archived history (old changelogs, archived specs) stays.
