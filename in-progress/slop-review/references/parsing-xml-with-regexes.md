# Parsing XML with Regexes

Regex extraction or chained replacements can implement part of a structured format by assuming one particular spelling or layout.

[Source case](https://ohadravid.github.io/posts/2026-11-list-of-slop/#-parsing-xml-with-regexes)

## Recognize the Pattern

Trace the value back to its producer and identify the variation the contract permits. A regex that extracts text from a `<name>` element may return the literal `&amp;` instead of an ampersand or take a nested element with the same name. A regex that checks a bounded token after parsing is a separate responsibility. Establish the intended error behavior for malformed input before replacing the existing code.

## Decide What to Change

Keep data structured across the producer and consumer if that removes an unnecessary round trip. Otherwise use a maintained parser, serializer, or encoder for the exact format and context. For the XML example, decode with the XML parser and select the name at its expected path; keep a token check only when it does not have to understand the enclosing syntax.

## Code Example

The application expects the text of a direct child `<name>`, or `None` if there is no such child. Malformed XML should be rejected.

### Before

```python
import re


def read_name(document: str) -> str | None:
    match = re.search(r"<name>(.*?)</name>", document)
    return match.group(1) if match else None
```

### After

```python
import xml.etree.ElementTree as ET


def read_name(document: str) -> str | None:
    root = ET.fromstring(document)
    return root.findtext("name")
```

For `<person><name>A &amp; B</name></person>`, the original returns `"A &amp; B"`; the parser returns `"A & B"`. The parser also ignores names nested below another child and rejects malformed XML. Keep regex for bounded tokens when it does not have to understand the document structure.

## Verify the Change

Compare representative valid variants, including escapes, nesting, or optional elements as applicable. Exercise malformed input against the intended error contract and confirm that any generated output is still compatible with downstream readers.
