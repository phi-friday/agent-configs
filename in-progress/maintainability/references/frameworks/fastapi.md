# FastAPI

Read this when the repository depends on `fastapi`. It adds to
`../checklist.md` letters A, C, E and G.

## Routers sit on top (A)

**Rule.** Imports flow routers → dependencies → services → data access,
models, constants and exceptions. Nothing below a router imports one.

**Why.** A dependency or service that imports a router cannot be tested or
reused without it, and that is how import cycles start.

**Script support.** `[layers.*]` (MNT201). The smallest layout that keeps
routers on top makes them one layer and forbids every other module to import
it:

```toml
[layers.routers]
files = ["backend/app/routers/**"]

[layer-boundary]
unlayered-can-import = []
composition-roots = ["backend/app/main.py"]
```

A layer without `can-import` may import anything; `unlayered-can-import = []`
means modules outside every layer may import only other modules outside every
layer. The app factory that wires every router is a composition root.

To check the layers below the routers too, give each its own table. A layer
imports itself only when its `can-import` lists its own name, and
`unlayered-can-import` then names the layers that modules outside every layer
may use:

```toml
[layers.routers]
files = ["backend/app/routers/**"]

[layers.services]
files = ["backend/app/services/**"]
can-import = ["services", "data"]

[layers.data]
files = ["backend/app/database/**"]
can-import = ["data"]

[layer-boundary]
unlayered-can-import = ["services", "data"]
composition-roots = ["backend/app/main.py"]
```

Modules outside every layer (models, constants, exceptions in this example)
are always allowed as import targets.

## Models do not live in routers (C)

**Rule.** A public request or response model lives with the other models, not
in the router that first used it.

**Why.** A response model such as `FooResponse` belongs in the model module,
not in the router that first returned it. A shape declared next to its first
consumer is invisible to the second one, which then
declares its own copy.

**Script support.** `[[class-location]]` (MNT302):

```toml
[[class-location]]
extends = ["pydantic.BaseModel"]
deny = ["backend/app/routers/**"]
```

Private shapes used by one router (`_Name`) are not checked.

## Providers that inject something (E)

**Keep** a `Depends` provider when it injects what the endpoint cannot declare
itself: app state, the authenticated user, a row loaded and permission-checked.
Shape it like the siblings (for example a private getter, `GetX =
Depends(...)`, `XType = Annotated[...]`).

**Delete** a provider that only returns its own `Query` or `Path` parameter: it
injects nothing. Declare that parameter on the endpoint. Delete a Protocol with
one implementation that nothing references.

## One prefix, one router (C)

- One URL prefix is one router module, declared with `APIRouter` and
  decorators and wired with `include_router`; no imperative `mount_*` helper.
- A heavy integration gets its own router package. Do not create a package for
  one nested resource.

## Typed inputs (G)

- Endpoint inputs are typed parameters (`Annotated[Model, Form()]`,
  `UploadFile`, `Query`, `Path`) so they validate and appear in OpenAPI. Do not
  parse the raw request by hand.
- When custom parsing is unavoidable, publish the schema from the same model
  through `openapi_extra`.
- Map failures by exception type or status, never by message text.
