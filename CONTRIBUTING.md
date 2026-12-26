# Development

Use Node 24 or 26 and run commands from the repository root. The package and the
Vite example share the root lockfile.

```sh
npm ci
npm run check
npm audit
```

Follow the [demo setup](example/README.md) before starting the development
servers. Run `npm run build:codegen` after changing the component API and
include regenerated bindings with the change. Keep credentials out of source
control. The tests use dummy values and mocked RoomService requests.
