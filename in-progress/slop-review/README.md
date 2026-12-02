# slop-review

[English](README.md) | [한국어](README.kr.md)

An in-progress skill for reviewing code that adds complexity without a demonstrated benefit. It helps reviewers decide when a pattern warrants a fix, serves a real purpose, or needs more evidence. The case coverage checklist records which of the ten patterns were assessed; it is not a list of fixes.

## Try It

Ask the agent to read [SKILL.md](SKILL.md) and name a file, directory, module, repository, or change to review. An audit works without a diff.

> Audit the current code in `src/importer/` for slop, including unchanged files. Show what to fix, what to keep, and where you need more evidence. Include the case coverage. Do not edit.

If you want to review only a change, say so explicitly:

> Review this diff for slop. Read callers and tests for context, and report problems caused or exposed by the change. Do not edit.

Ask for improvements explicitly to let the agent apply confirmed changes. For example, a test that asserts an exact log message may be brittle; if an alert depends on that wording, the test protects a real contract.

## Files

- [SKILL.md](SKILL.md) and [SKILL.kr.md](SKILL.kr.md) describe the same workflow and contain the case coverage checklist.
- `references/` has one guide per source case, including the nested **Insanity-Driven Tests** case. Each guide quotes the article’s code blocks for that case and separately explains what to change and how to verify it. Start with the [weak assertion example](references/paranoia-driven-tests.md#code-example) or the [XML parsing example](references/parsing-xml-with-regexes.md#code-example).

## Source

Inspired by Ohad Ravid’s [The Big List of Slop](https://ohadravid.github.io/posts/2026-11-list-of-slop/). The case names and code examples come from the article. The code blocks are quoted in source order, with only trailing whitespace and surrounding blank lines removed. A missing before or after is not filled in. The detection, improvement, and verification guidance is this skill’s own commentary. The repository’s MIT license does not relicense the excerpts. Judge severity from the effect on the code under review, not the post’s ratings.
