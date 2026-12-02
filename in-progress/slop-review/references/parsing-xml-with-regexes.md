# Parsing XML with Regexes

Regex extraction and chained replacements assume one representation of a structured format without handling the format itself.

[Source case in Ohad Ravid’s *The Big List of Slop*](https://ohadravid.github.io/posts/2026-11-list-of-slop/#-parsing-xml-with-regexes)

## Recognize the Pattern

Despite the section title, the source examples are a regex searching a JSON string and a Terraform expression that combines manual escaping with URL encoding. Trace the format at each boundary; a check of an already parsed token is different from decoding or encoding the whole document.

## Decide What to Change

Avoid turning structured values into strings and then reparsing them when the producer can pass structured data. Otherwise use the format’s parser or encoder. In the Terraform example, first establish what inner format must be escaped and how the resulting text is used in the URL; one generic replacement cannot be assumed to match both contracts.

## Code Example

Code excerpts from the linked case, in the order they appear in the article.

### Extracting a field from a JSON string

```python
data = '{"name": "Bob"}'
name = re.search(r'"name"\s*:\s*"([^"]*)"', data).group(1)
```

### Chained replacements inside URL encoding

```terraform
replace(
    var.some_url,
    var.some_str_template,
    urlencode(
        replace(replace(replace(var.some_value, "\\", "\\\\"), "\"", "\\\""), "\n", "\\n")
    )
)
```

## Verify the Change

Try valid input with escaped quotes, backslashes, and other variation allowed by the format. Check malformed input and compare the output as read by its actual consumer.
