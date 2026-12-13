# Pinching Keystrokes

A short name saves characters at the cost of making readers reconstruct its meaning.

[Source case in Ohad Ravid’s *The Big List of Slop*](https://ohadravid.github.io/posts/2026-11-list-of-slop/#-pinching-keystrokes)

## Recognize the Pattern

The source contrasts terse pointer names and `json as j` with the familiar `numpy as np`. Read the name at its use site and check scope and convention. A recognized alias or a short loop index can be clearer than a forced expansion.

## Decide What to Change

Expand opaque private names or aliases to the ordinary term or the value’s role. Do not change stable public names or established conventions just because they are short.

## Code Example

Code excerpts from the linked case, in the order they appear in the article.

### Terse pointer names

```c
// Ahh, the good old days (?).
int *x, *p, *q, **dd;
```

### A conventional alias versus an opaque alias

```python
import numpy as np  # good, honorable, classy

import json as j  # evil, lazy, rowdy
```

## Verify the Change

Check that updated references still resolve to the same symbols. Confirm that external names, serialized fields, and configuration keys have not changed.
