# WorkTimer 2.0

- Keep identifiers, filenames and source-code comments in English. Put user-facing strings in the English and Russian dictionaries.
- Keep calculation and statistics modules independent of React and storage. Use repositories through their contracts and record significant architectural changes in docs/DECISIONS.md.
- Preserve historical calculation snapshots and the source intervals. Consider compatibility before changing the IndexedDB schema.
- Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` before handing off changes. Run Playwright when modifying browser workflows.
- WorkTimer 1.0 is a separate project. Obtain approval before publishing a production build or configuring a paid service.
